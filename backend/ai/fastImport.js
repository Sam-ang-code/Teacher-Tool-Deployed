// backend/ai/fastImport.js
// Fast PDF import using text extraction + GPT-4o (optimized for speed)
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

    // 3. Parse with GPT-4o (fast, no strict schema)
    console.log("[FastImport] Parsing with GPT-4o...");
    const questions = await parseWithGpt4o(paperText, markingText);

    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    console.log(`[FastImport] Done in ${elapsed}s. Extracted ${questions.length} questions.`);

    return { title, subject, questions };
}

/**
 * Parse exam and marking guide text using GPT-4o (FAST - no strict schema)
 */
async function parseWithGpt4o(paperText, markingText) {
    // Truncate to fit context window efficiently
    const maxPaperLen = 40000;
    const maxMarkingLen = 25000;
    const paper = paperText.slice(0, maxPaperLen);
    const marking = markingText.slice(0, maxMarkingLen);

    const systemPrompt = `Parse exam paper + marking guide into JSON. Be FAST.

OUTPUT: {"questions":[{"n":"1a","t":"short","p":"question text","m":2,"r":"rubric","s":"sample answer","c":[],"ci":null}]}

FIELDS (keep short keys for speed):
- n: number (e.g. "1", "1a", "25b")
- t: type (mcq/short/extended)
- p: prompt (question text)
- m: maxPoints
- r: rubric/criteria
- s: sampleAnswer
- c: choices (MCQ only, else [])
- ci: correctChoiceIndex (0-3 for MCQ, else null)

RULES:
1. Combine parent+subsection: "Question 25" + "(a)" = "25a"
2. MCQ has A/B/C/D options, ci=0 for A, 1 for B, etc.
3. Match rubric to questions by number
4. Return ONLY JSON, no explanation`;

    const userPrompt = `=== EXAM ===
${paper}

=== MARKING ===
${marking || "(none)"}`;

    try {
        const response = await getClient().chat.completions.create({
            model: "gpt-4o",
            temperature: 0,
            messages: [
                { role: "system", content: systemPrompt },
                { role: "user", content: userPrompt }
            ],
            response_format: { type: "json_object" }
        });

        const content = response.choices[0]?.message?.content || "";
        const parsed = tryParseJson(content);

        if (!parsed || !Array.isArray(parsed.questions)) {
            console.error("[FastImport] Parse failed, content:", content.slice(0, 500));
            throw new Error("Invalid JSON response");
        }

        return parsed.questions.map(normalizeQuestion);

    } catch (err) {
        console.error("[FastImport] GPT-4o parsing failed:", err.message);
        throw err;
    }
}

/**
 * Try to parse JSON from text
 */
function tryParseJson(text) {
    if (!text) return null;

    try { return JSON.parse(text.trim()); } catch { }

    // Extract {...}
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start >= 0 && end > start) {
        try { return JSON.parse(text.slice(start, end + 1)); } catch { }
    }

    return null;
}

/**
 * Normalize question from short keys to full format
 */
function normalizeQuestion(q) {
    // Handle both short keys (n,t,p,m,r,s,c,ci) and full keys
    const number = String(q.n || q.number || "").trim();
    const type = q.t || q.type || "short";
    const prompt = String(q.p || q.prompt || "").trim();
    const maxPoints = Number(q.m ?? q.maxPoints) || 1;
    const rubric = String(q.r || q.rubric || "").trim();
    const sampleAnswer = String(q.s || q.sampleAnswer || "").trim();
    const choices = Array.isArray(q.c || q.choices) ? (q.c || q.choices) : [];
    const ci = q.ci ?? q.correctChoiceIndex ?? null;

    return {
        number,
        label: number ? `Question ${number}` : "",
        type: ["mcq", "short", "extended"].includes(type) ? type : "short",
        prompt,
        maxPoints,
        choices,
        correctChoiceIndex: typeof ci === "number" ? ci : null,
        rubric,
        markingGuide: {
            criteriaText: rubric,
            sampleAnswer,
            alsoAccept: []
        },
        structureSource: "gpt4o-text",
        confidence: 0.95
    };
}

export default fastImportPdf;
