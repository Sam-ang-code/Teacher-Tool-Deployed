// backend/ai/fastImport.js
// GPT-5 text-based import - optimized for accuracy + speed
// Key: No strict JSON schema (that's what caused 240s delay)

import OpenAI from "openai";
import pdfParse from "pdf-parse";

let client = null;
function getClient() {
    if (!client) {
        client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    }
    return client;
}

const MIN_TEXT_THRESHOLD = 200;

async function extractPdfText(pdfBuffer) {
    try {
        const data = await pdfParse(pdfBuffer);
        return data.text || "";
    } catch (err) {
        console.error("[FastImport] Text extraction failed:", err.message);
        return "";
    }
}

function isScannedPdf(text) {
    return text.replace(/\s+/g, " ").trim().length < MIN_TEXT_THRESHOLD;
}

/**
 * Main entry: GPT-5 import with accurate matching
 */
export async function fastImportPdf(paperBuffer, markingBuffer, options = {}) {
    const { title = "Imported Exam", subject = "" } = options;
    const startTime = Date.now();

    console.log("[FastImport] Extracting text from PDFs...");
    const paperText = await extractPdfText(paperBuffer);
    const markingText = markingBuffer ? await extractPdfText(markingBuffer) : "";

    console.log(`[FastImport] Paper: ${paperText.length} chars, Marking: ${markingText.length} chars`);

    if (isScannedPdf(paperText)) {
        console.log("[FastImport] Scanned PDF, falling back to vision...");
        const { buildAssessmentFromImages } = await import("./pdfVision.js");
        return buildAssessmentFromImages(paperBuffer, markingBuffer, options);
    }

    console.log("[FastImport] Parsing with GPT-5 (no strict schema)...");
    const questions = await parseWithGpt5(paperText, markingText);

    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    console.log(`[FastImport] Done in ${elapsed}s. Extracted ${questions.length} questions.`);

    return { title, subject, questions };
}

/**
 * Parse with GPT-5 - accurate matching, no strict schema for speed
 */
async function parseWithGpt5(paperText, markingText) {
    // Limit text to fit context
    const paper = paperText.slice(0, 50000);
    const marking = markingText.slice(0, 35000);

    const systemPrompt = `You are parsing an exam paper and its marking guide into structured JSON.

YOUR TASK:
1. Extract ALL questions from the exam paper
2. Match EACH question with its corresponding rubric/marking criteria from the marking guide
3. Output as JSON

QUESTION NUMBERING - CRITICAL:
- "Question 1" followed by "(a)", "(b)" = output as "1a", "1b"
- "Question 25" with subsection "(a)(i)" = output as "25a(i)" 
- Never output standalone letters like "a" or "b"
- Always combine parent question number with subsection

QUESTION TYPES:
- "mcq": Has options A, B, C, D. Extract choices and correctChoiceIndex (0=A, 1=B, 2=C, 3=D)
- "short": 1-3 marks, brief answer expected
- "extended": 4+ marks, detailed response/essay

MARKING GUIDE MATCHING:
- Find the rubric for each question by matching question numbers
- Extract marking criteria text
- Extract sample answer if provided
- For MCQ: extract correct answer letter and convert to index

OUTPUT FORMAT:
{
  "questions": [
    {
      "number": "1",
      "label": "Question 1", 
      "type": "mcq",
      "prompt": "Which of the following...",
      "maxPoints": 1,
      "choices": ["Option A text", "Option B text", "Option C text", "Option D text"],
      "correctChoiceIndex": 2,
      "rubric": "Award 1 mark for selecting C",
      "sampleAnswer": "C"
    },
    {
      "number": "25a",
      "label": "Question 25(a)",
      "type": "short", 
      "prompt": "Calculate the derivative...",
      "maxPoints": 3,
      "choices": [],
      "correctChoiceIndex": null,
      "rubric": "1 mark for correct method, 2 marks for correct answer",
      "sampleAnswer": "f'(x) = 2x + 3"
    }
  ]
}

IMPORTANT:
- Extract EVERY question, do not skip any
- Match EVERY question with its rubric from the marking guide
- If rubric not found for a question, set rubric to "" but still include the question
- Return ONLY valid JSON, no other text`;

    const userPrompt = `Parse this exam paper and marking guide. Extract ALL questions and match with rubrics.

=== EXAM PAPER ===
${paper}

=== MARKING GUIDE ===
${marking || "(No marking guide provided)"}

Return ONLY the JSON object with questions array.`;

    try {
        const response = await getClient().chat.completions.create({
            model: "gpt-5",
            temperature: 0,
            messages: [
                { role: "system", content: systemPrompt },
                { role: "user", content: userPrompt }
            ],
            response_format: { type: "json_object" },
            max_completion_tokens: 16000
        });

        const content = response.choices[0]?.message?.content || "";
        const parsed = tryParseJson(content);

        if (!parsed || !Array.isArray(parsed.questions)) {
            console.error("[FastImport] Failed to parse, content preview:", content.slice(0, 500));
            throw new Error("Invalid JSON response from GPT-5");
        }

        return parsed.questions.map(normalizeQuestion);

    } catch (err) {
        console.error("[FastImport] GPT-5 parsing failed:", err.message);
        throw err;
    }
}

function tryParseJson(text) {
    if (!text) return null;
    try { return JSON.parse(text.trim()); } catch { }
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start >= 0 && end > start) {
        try { return JSON.parse(text.slice(start, end + 1)); } catch { }
    }
    return null;
}

function normalizeQuestion(q) {
    const number = String(q.number || "").trim();
    const type = ["mcq", "short", "extended"].includes(q.type) ? q.type : "short";
    const rubric = String(q.rubric || "").trim();
    const sampleAnswer = String(q.sampleAnswer || "").trim();

    return {
        number,
        label: String(q.label || `Question ${number}`).trim(),
        type,
        prompt: String(q.prompt || "").trim(),
        maxPoints: Number(q.maxPoints) || 1,
        choices: Array.isArray(q.choices) ? q.choices : [],
        correctChoiceIndex: typeof q.correctChoiceIndex === "number" ? q.correctChoiceIndex : null,
        rubric,
        markingGuide: {
            criteriaText: rubric,
            sampleAnswer: sampleAnswer,
            alsoAccept: []
        },
        structureSource: "gpt5-text",
        confidence: 0.95
    };
}

export default fastImportPdf;
