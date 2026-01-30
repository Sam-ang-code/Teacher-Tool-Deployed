// backend/ai/fastImport.js
// 2-Pass PDF Import: GPT-4o for exam, GPT-5 for rubric
// Optimized for speed + accuracy on Cloud Run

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
 * Main entry: 2-pass import for speed + accuracy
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

    // PASS 1: Extract questions from exam (GPT-4o - fast)
    console.log("[FastImport] Pass 1: Parsing exam with GPT-4o...");
    const t1 = Date.now();
    const questions = await parseExam(paperText);
    console.log(`[FastImport] Pass 1 done in ${((Date.now() - t1) / 1000).toFixed(1)}s, found ${questions.length} questions`);

    // PASS 2: Extract rubrics from marking guide (GPT-5 - accurate)
    let rubrics = {};
    if (markingText) {
        console.log("[FastImport] Pass 2: Parsing rubric with GPT-5...");
        const t2 = Date.now();
        rubrics = await parseRubric(markingText);
        console.log(`[FastImport] Pass 2 done in ${((Date.now() - t2) / 1000).toFixed(1)}s, found ${Object.keys(rubrics).length} rubrics`);
    }

    // MATCH: Join questions with rubrics locally
    const matched = matchQuestionsWithRubrics(questions, rubrics);

    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    console.log(`[FastImport] Total: ${elapsed}s. Final: ${matched.length} questions.`);

    return { title, subject, questions: matched };
}

/**
 * PASS 1: Parse exam with GPT-4o (fast)
 */
async function parseExam(paperText) {
    const text = paperText.slice(0, 45000);

    const response = await getClient().chat.completions.create({
        model: "gpt-4o",
        temperature: 0,
        messages: [
            {
                role: "system",
                content: `Extract all questions from this exam paper as JSON.

Output format:
{"questions":[{"n":"1a","t":"short","p":"question text","m":2,"c":[]}]}

Fields:
- n: question number (combine parent+sub: "Question 25" + "(a)" = "25a")
- t: type (mcq/short/extended)
- p: full prompt/question text
- m: marks/points
- c: choices array (MCQ only, else [])

Return ONLY valid JSON.`
            },
            { role: "user", content: text }
        ],
        response_format: { type: "json_object" }
    });

    const parsed = tryParseJson(response.choices[0]?.message?.content);
    if (!parsed?.questions) throw new Error("Failed to parse exam");

    return parsed.questions.map(q => ({
        number: String(q.n || "").trim(),
        type: ["mcq", "short", "extended"].includes(q.t) ? q.t : "short",
        prompt: String(q.p || "").trim(),
        maxPoints: Number(q.m) || 1,
        choices: Array.isArray(q.c) ? q.c : []
    }));
}

/**
 * PASS 2: Parse rubric with GPT-5 (accurate)
 */
async function parseRubric(markingText) {
    const text = markingText.slice(0, 40000);

    const response = await getClient().responses.create({
        model: "gpt-5",
        instructions: `Extract marking criteria from this marking guide as JSON.

Output format:
{"rubrics":{"1a":{"r":"criteria text","s":"sample answer","ci":null},"2":{"r":"...","s":"...","ci":1}}}

Fields per question number:
- r: rubric/marking criteria text
- s: sample answer or model answer
- ci: correctChoiceIndex for MCQ (0=A,1=B,2=C,3=D), null for non-MCQ

IMPORTANT: Use question numbers as keys (e.g. "1", "1a", "25b").
Return ONLY valid JSON.`,
        input: [{ role: "user", content: text }],
        max_output_tokens: 8000
    });

    const blocks = response.output?.flatMap(o => o.content || []) || [];
    const jsonBlock = blocks.find(b => b.type === "json")?.json;
    const textBlock = blocks.find(b => b.type === "output_text")?.text;

    const parsed = jsonBlock || tryParseJson(textBlock);
    if (!parsed?.rubrics) {
        console.warn("[FastImport] No rubrics parsed, returning empty");
        return {};
    }

    return parsed.rubrics;
}

/**
 * Match questions with rubrics by number (local, fast)
 */
function matchQuestionsWithRubrics(questions, rubrics) {
    return questions.map(q => {
        const key = q.number.toLowerCase().replace(/\s+/g, "");
        const r = rubrics[key] || rubrics[q.number] || {};

        return {
            number: q.number,
            label: `Question ${q.number}`,
            type: q.type,
            prompt: q.prompt,
            maxPoints: q.maxPoints,
            choices: q.choices,
            correctChoiceIndex: r.ci ?? null,
            rubric: r.r || "",
            markingGuide: {
                criteriaText: r.r || "",
                sampleAnswer: r.s || "",
                alsoAccept: []
            },
            structureSource: "hybrid-2pass",
            confidence: 0.95
        };
    });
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

export default fastImportPdf;
