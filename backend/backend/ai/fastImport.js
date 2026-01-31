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
 * Main entry: Multi-mode PDF import
 * @param {Buffer} paperBuffer - Exam paper PDF
 * @param {Buffer} markingBuffer - Marking guide PDF (optional)
 * @param {Object} options - { title, subject, mode: "regex" | "gpt5" | "finetuned" }
 */
export async function fastImportPdf(paperBuffer, markingBuffer, options = {}) {
    const { title = "Imported Exam", subject = "", mode = "gpt5" } = options;
    const startTime = Date.now();

    console.log(`[FastImport] Mode: ${mode.toUpperCase()}`);
    console.log("[FastImport] Extracting text from PDFs...");

    const paperText = await extractPdfText(paperBuffer);
    const markingText = markingBuffer ? await extractPdfText(markingBuffer) : "";

    console.log(`[FastImport] Paper: ${paperText.length} chars, Marking: ${markingText.length} chars`);

    if (isScannedPdf(paperText)) {
        console.log("[FastImport] Scanned PDF, falling back to vision...");
        const { buildAssessmentFromImages } = await import("./pdfVision.js");
        return buildAssessmentFromImages(paperBuffer, markingBuffer, options);
    }

    let questions;

    switch (mode) {
        case "regex":
            console.log("[FastImport] Parsing with REGEX (fast, basic)...");
            questions = parseWithRegex(paperText, markingText);
            break;
        case "finetuned":
            console.log("[FastImport] Parsing with FINE-TUNED model...");
            questions = await parseWithFineTuned(paperText, markingText);
            break;
        case "gpt5":
        default:
            console.log("[FastImport] Working that magic to grade with GPT5...");
            questions = await parseWithGpt5(paperText, markingText);
            break;
    }

    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    console.log(`[FastImport] Done in ${elapsed}s. Extracted ${questions.length} questions.`);

    return { title, subject, questions };
}

/**
 * Parse with GPT-5 - accurate matching, no strict schema for speed
 */
async function parseWithGpt5(paperText, markingText) {
    // Use more text to avoid truncation - GPT-5 can handle 128K context
    const paper = paperText.slice(0, 80000);
    const marking = markingText.slice(0, 50000);

    const systemPrompt = `You are parsing an exam paper and its marking guide into structured JSON.

YOUR TASK:
1. Extract ALL questions AND subsections from the exam paper
2. Match EACH question/subsection with its corresponding rubric from the marking guide
3. Output as JSON

CRITICAL - SUBSECTION HANDLING:
- EACH SUBSECTION MUST BE A SEPARATE QUESTION ENTRY
- If "Question 11" has parts (a), (b), (c), (d) → output 4 separate questions: "11a", "11b", "11c", "11d"
- If "Question 25" has only (a), (b) → output 2 questions: "25a", "25b"  
- If "Question 30" has no subsections → output 1 question: "30"
- Nested subsections like (a)(i), (a)(ii) → output as "25a(i)", "25a(ii)"
- NEVER merge subsections into one question
- Count: 10 MCQs + questions with subsections should total ~50 questions

QUESTION NUMBERING:
- MCQs are typically numbered 1-10 with no subsections
- Short/extended answers start at 11 and often have (a), (b), (c), (d) subsections
- Format: "1", "2", ... "10", "11a", "11b", "12", "13a", "13b", "13c", etc.

QUESTION TYPES:
- "mcq": Has options A, B, C, D. Extract choices and correctChoiceIndex (0=A, 1=B, 2=C, 3=D)
- "short": 1-3 marks, brief answer
- "extended": 4+ marks, detailed response

MARKING GUIDE MATCHING:
- Match each question/subsection with its rubric by number
- Extract marking criteria and sample answer
- For MCQ: extract correct answer letter and convert to index (A=0, B=1, C=2, D=3)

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
      "rubric": "C",
      "sampleAnswer": "C"
    },
    {
      "number": "11a",
      "label": "Question 11(a)",
      "type": "short", 
      "prompt": "Calculate...",
      "maxPoints": 2,
      "choices": [],
      "correctChoiceIndex": null,
      "rubric": "1 mark for method, 1 mark for answer",
      "sampleAnswer": "42"
    },
    {
      "number": "11b",
      "label": "Question 11(b)",
      "type": "short", 
      "prompt": "Hence find...",
      "maxPoints": 3,
      "choices": [],
      "correctChoiceIndex": null,
      "rubric": "...",
      "sampleAnswer": "..."
    }
  ]
}

IMPORTANT - VERIFICATION:
- This exam has exactly 10 MCQs (Questions 1-10) plus Questions 11-31 with subsections
- Extract EVERY subsection: if Q11 has (a), (b), (c) → that's 3 separate entries
- BEFORE returning, count your questions - you should have approximately 50 entries
- If you have fewer than 45 entries, you are missing subsections - go back and recount
- Common mistakes: merging (a)(b)(c) into one entry, or stopping before Q31
- If rubric not found, set rubric to "" but still include the question
- Return ONLY valid JSON`;

    const userPrompt = `Parse this exam paper and marking guide. Extract ALL questions and match with rubrics.

=== EXAM PAPER ===
${paper}

=== MARKING GUIDE ===
${marking || "(No marking guide provided)"}

Return ONLY the JSON object with questions array.`;

    try {
        const response = await getClient().chat.completions.create({
            model: "gpt-5",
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

/**
 * REGEX-based parsing - Fast but basic accuracy
 * Extracts questions using pattern matching, no AI
 */
function parseWithRegex(paperText, markingText) {
    const questions = [];

    // Pattern to match question numbers like "Question 1", "1.", "11(a)", etc.
    const questionPattern = /(?:Question\s*)?(\d+)(?:\s*[.(])?\s*([a-z])?(?:[).])?/gi;

    // Split text into lines for processing
    const lines = paperText.split(/\n/);
    let currentQuestion = null;
    let currentPrompt = [];

    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;

        // Check if this line starts a new question
        const match = trimmed.match(/^(?:Question\s+)?(\d+)(?:\s*[.)]?\s*|\s*\(([a-z])\))/i);

        if (match) {
            // Save previous question
            if (currentQuestion && currentPrompt.length > 0) {
                currentQuestion.prompt = currentPrompt.join(" ").trim();
                questions.push(normalizeQuestion(currentQuestion, "regex"));
            }

            const mainNum = match[1];
            const subPart = match[2] || "";
            const number = subPart ? `${mainNum}${subPart}` : mainNum;

            currentQuestion = {
                number,
                label: subPart ? `Question ${mainNum}(${subPart})` : `Question ${mainNum}`,
                type: parseInt(mainNum) <= 10 ? "mcq" : "short",
                maxPoints: 1,
                rubric: "",
                sampleAnswer: ""
            };
            currentPrompt = [trimmed.replace(match[0], "").trim()];
        } else if (currentQuestion) {
            // Continue building current question's prompt
            currentPrompt.push(trimmed);
        }
    }

    // Don't forget the last question
    if (currentQuestion && currentPrompt.length > 0) {
        currentQuestion.prompt = currentPrompt.join(" ").trim();
        questions.push(normalizeQuestion(currentQuestion, "regex"));
    }

    // If regex found very few questions, return empty with warning
    if (questions.length < 5) {
        console.warn("[FastImport] Regex found only " + questions.length + " questions - may be inaccurate");
    }

    return questions;
}

/**
 * Fine-tuned model parsing - Fast + Accurate (after training)
 * Uses custom fine-tuned GPT-4o-mini model
 */
async function parseWithFineTuned(paperText, markingText) {
    const paper = paperText.slice(0, 80000);
    const marking = markingText.slice(0, 50000);

    // Check for fine-tuned model ID in environment
    const modelId = process.env.FINETUNED_MODEL_ID || "ft:gpt-4o-mini-2024-07-18:personal:exam-parser:placeholder";

    if (modelId.includes("placeholder")) {
        console.warn("[FastImport] No FINETUNED_MODEL_ID set in .env - using base gpt-4o-mini");
    }

    const systemPrompt = `Parse this exam into JSON with questions array. Each subsection is a separate entry.`;

    const userPrompt = `=== EXAM PAPER ===
${paper}

=== MARKING GUIDE ===
${marking || "(No marking guide)"}`;

    try {
        const response = await getClient().chat.completions.create({
            model: modelId.includes("placeholder") ? "gpt-4o-mini" : modelId,
            messages: [
                { role: "system", content: systemPrompt },
                { role: "user", content: userPrompt }
            ],
            response_format: { type: "json_object" },
            max_tokens: 16000
        });

        const content = response.choices[0]?.message?.content || "";
        const parsed = tryParseJson(content);

        if (!parsed || !Array.isArray(parsed.questions)) {
            console.error("[FastImport] Fine-tuned parse failed, content preview:", content.slice(0, 500));
            throw new Error("Invalid JSON response from fine-tuned model");
        }

        return parsed.questions.map(q => normalizeQuestion(q, "finetuned"));

    } catch (err) {
        console.error("[FastImport] Fine-tuned parsing failed:", err.message);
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

function normalizeQuestion(q, source = "gpt5-text") {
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
        structureSource: source,
        confidence: source === "gpt5-text" ? 0.95 : (source === "finetuned" ? 0.90 : 0.60)
    };
}

export default fastImportPdf;

