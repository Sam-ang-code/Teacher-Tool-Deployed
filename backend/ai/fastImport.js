// backend/ai/fastImport.js
// Fast, cost-effective PDF import using text extraction + GPT-5 text tokens
// Designed for Cloud Run deployment

import OpenAI from "openai";
import pdfParse from "pdf-parse";

// Lazy-initialized OpenAI client
let client = null;
function getClient() {
    if (!client) {
        client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    }
    return client;
}

// Minimum text threshold to consider PDF as text-based (not scanned)
const MIN_TEXT_THRESHOLD = 200;

/**
 * Extract text from PDF buffer
 */
async function extractPdfText(pdfBuffer) {
    try {
        const data = await pdfParse(pdfBuffer);
        return data.text || "";
    } catch (err) {
        console.error("[FastImport] Text extraction failed:", err.message);
        return "";
    }
}

/**
 * Check if PDF is likely scanned (image-only)
 */
function isScannedPdf(text) {
    const cleaned = text.replace(/\s+/g, " ").trim();
    return cleaned.length < MIN_TEXT_THRESHOLD;
}

/**
 * Main entry point: Fast PDF import using text-first approach
 * 
 * @param {Buffer} paperBuffer - Exam paper PDF
 * @param {Buffer|null} markingBuffer - Marking guide PDF (optional)
 * @param {Object} options - { title, subject }
 * @returns {Promise<{title, subject, questions}>}
 */
export async function fastImportPdf(paperBuffer, markingBuffer, options = {}) {
    const { title = "Imported Exam", subject = "" } = options;
    
    console.log("[FastImport] Extracting text from PDFs...");
    const startTime = Date.now();
    
    // 1. Extract text (FREE, instant)
    const paperText = await extractPdfText(paperBuffer);
    const markingText = markingBuffer ? await extractPdfText(markingBuffer) : "";
    
    console.log(`[FastImport] Paper: ${paperText.length} chars, Marking: ${markingText.length} chars`);
    
    // 2. Check if scanned PDF
    if (isScannedPdf(paperText)) {
        console.log("[FastImport] Scanned PDF detected, falling back to vision...");
        const { buildAssessmentFromImages } = await import("./pdfVision.js");
        return buildAssessmentFromImages(paperBuffer, markingBuffer, options);
    }
    
    // 3. Parse with GPT-5 (single call, text tokens only)
    console.log("[FastImport] Parsing with GPT-5 (text mode)...");
    const questions = await parseWithGpt5(paperText, markingText);
    
    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    console.log(`[FastImport] Done in ${elapsed}s. Extracted ${questions.length} questions.`);
    
    return { title, subject, questions };
}

/**
 * Parse exam and marking guide text using GPT-5 (text tokens only)
 */
async function parseWithGpt5(paperText, markingText) {
    const systemPrompt = `You are parsing an exam paper and marking guide into structured JSON.

OUTPUT FORMAT (JSON):
{
  "questions": [
    {
      "number": "1",
      "label": "Question 1",
      "type": "mcq|short|extended",
      "prompt": "Full question text",
      "maxPoints": 2,
      "choices": ["A option", "B option", "C option", "D option"],
      "correctChoiceIndex": 0,
      "rubric": "Marking criteria text",
      "sampleAnswer": "Model answer if available"
    }
  ]
}

RULES:
1. QUESTION NUMBERING:
   - "Question 1" with "(a)" below = output as "1a" 
   - Subsections combine with parent: "25" + "(b)" = "25b"
   - Never output standalone letters like "a", "b"

2. QUESTION TYPES:
   - "mcq": Has A/B/C/D options. Set correctChoiceIndex (0=A, 1=B, 2=C, 3=D)
   - "short": 1-3 marks, brief answer
   - "extended": 4+ marks, essay/proof/multi-step

3. MARKING GUIDE:
   - Match rubric to question by number
   - If marking guide has "Question 5" criteria, attach to question "5"
   - Extract sample answers when present

4. CHOICES (MCQ only):
   - Extract all options A, B, C, D as array
   - Other types: empty array []

IMPORTANT: Extract ALL questions. Include partial information if complete data unavailable.`;

    const userPrompt = `Parse this exam paper and marking guide.

=== EXAM PAPER ===
${paperText.slice(0, 50000)}

=== MARKING GUIDE ===
${markingText.slice(0, 30000) || "(No marking guide provided)"}

Return ONLY valid JSON with the questions array.`;

    try {
        const response = await getClient().responses.create({
            model: "gpt-5",
            instructions: systemPrompt,
            input: [{ role: "user", content: userPrompt }],
            max_output_tokens: 16000,
            text: {
                format: {
                    type: "json_schema",
                    name: "exam_questions",
                    schema: {
                        type: "object",
                        additionalProperties: false,
                        properties: {
                            questions: {
                                type: "array",
                                items: {
                                    type: "object",
                                    additionalProperties: false,
                                    properties: {
                                        number: { type: "string" },
                                        label: { type: "string" },
                                        type: { type: "string", enum: ["mcq", "short", "extended"] },
                                        prompt: { type: "string" },
                                        maxPoints: { type: "number" },
                                        choices: { type: "array", items: { type: "string" } },
                                        correctChoiceIndex: { type: ["number", "null"] },
                                        rubric: { type: "string" },
                                        sampleAnswer: { type: "string" }
                                    },
                                    required: ["number", "label", "type", "prompt", "maxPoints", "choices", "correctChoiceIndex", "rubric", "sampleAnswer"]
                                }
                            }
                        },
                        required: ["questions"]
                    }
                }
            }
        });

        // Extract JSON from response
        const blocks = response.output?.flatMap(o => o.content || []) || [];
        let parsed = blocks.find(b => b.type === "json")?.json;
        
        if (!parsed) {
            // Try parsing text output
            const textContent = blocks
                .filter(b => b.type === "output_text")
                .map(b => b.text)
                .join("");
            parsed = tryParseJson(textContent);
        }

        if (!parsed || !Array.isArray(parsed.questions)) {
            console.error("[FastImport] Failed to parse response:", blocks);
            throw new Error("Invalid response from GPT-5");
        }

        return parsed.questions.map(normalizeQuestion);
        
    } catch (err) {
        console.error("[FastImport] GPT-5 parsing failed:", err.message);
        throw err;
    }
}

/**
 * Try to parse JSON from text (handles markdown code blocks)
 */
function tryParseJson(text) {
    if (!text) return null;
    
    // Direct parse
    try { return JSON.parse(text.trim()); } catch {}
    
    // Extract from code block
    const match = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
    if (match) {
        try { return JSON.parse(match[1]); } catch {}
    }
    
    // Extract {...}
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start >= 0 && end > start) {
        try { return JSON.parse(text.slice(start, end + 1)); } catch {}
    }
    
    return null;
}

/**
 * Normalize question to consistent format
 */
function normalizeQuestion(q) {
    return {
        number: String(q.number || "").trim(),
        label: String(q.label || q.number || "").trim(),
        type: ["mcq", "short", "extended"].includes(q.type) ? q.type : "short",
        prompt: String(q.prompt || "").trim(),
        maxPoints: Number.isFinite(Number(q.maxPoints)) ? Number(q.maxPoints) : 1,
        choices: Array.isArray(q.choices) ? q.choices : [],
        correctChoiceIndex: typeof q.correctChoiceIndex === "number" ? q.correctChoiceIndex : null,
        rubric: String(q.rubric || "").trim(),
        markingGuide: {
            criteriaText: String(q.rubric || "").trim(),
            sampleAnswer: String(q.sampleAnswer || "").trim(),
            alsoAccept: []
        },
        structureSource: "gpt5-text",
        confidence: 0.95
    };
}

export default fastImportPdf;
