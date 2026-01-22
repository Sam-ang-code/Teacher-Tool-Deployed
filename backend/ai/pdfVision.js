// backend/ai/pdfVision.js
// Robust Parallel Smart Batching for PDF Assessment Import
import OpenAI from "openai";
import { pdf } from "pdf-to-img";

// Lazy-initialized OpenAI client
let client = null;
function getClient() {
    if (!client) {
        client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    }
    return client;
}

export const MAX_FILE_SIZE = 25 * 1024 * 1024;
const SCAN_BATCH_SIZE = 4; // Pages to scan at once for structure
const EXTRACTION_CONCURRENCY = 3; // Max simultaneous extraction requests

/**
 * Convert PDF buffer to base64 images
 * Uses scale 1.0 to minimize token usage
 */
async function pdfToImages(pdfBuffer) {
    const images = [];
    try {
        const document = await pdf(pdfBuffer, { scale: 1.0 });
        for await (const page of document) {
            images.push(page.toString("base64"));
        }
    } catch (err) {
        console.error("PDF to image conversion failed:", err);
        throw new Error("Failed to convert PDF to images.");
    }
    return images;
}

/**
 * Main Entry Point: Build Assessment from Images
 */
export async function buildAssessmentFromImages(paperBuffer, markingBuffer, options = {}) {
    const { title = "Imported Exam", subject = "Unknown" } = options;

    console.log("[Assessment Import] Converting PDFs to images...");
    const paperImages = await pdfToImages(paperBuffer);

    let markingImages = [];
    if (markingBuffer) {
        markingImages = await pdfToImages(markingBuffer);
    }

    console.log(`[Assessment Import] Paper: ${paperImages.length} pages, Marking: ${markingImages.length} pages`);

    // Phase 1: Batched Structure Scan
    console.log("[Assessment Import] Phase 1: Scanning structure...");
    const structure = await scanStructureBatched(paperImages);
    console.log(`[Assessment Import] Found ${structure.length} main questions: ${structure.map(s => s.number).join(", ")}`);

    if (structure.length === 0) {
        // Fallback to single request if scan fails
        console.warn("[Assessment Import] Structure scan found 0 questions. Falling back to single-request mode.");
        return await processSingleRequest(paperImages, markingImages, title, subject);
    }

    // Phase 2: Create Question Groups
    // Determine page range for each question: [startPage, endPage]
    const groups = [];
    for (let i = 0; i < structure.length; i++) {
        const current = structure[i];
        const next = structure[i + 1];

        const startPage = current.startPage;
        // If there's a next question, this one ends right before it.
        // Otherwise, it goes to the end of the document.
        const endPage = next ? (next.startPage - 1) : (paperImages.length - 1);

        // Ensure valid range
        if (endPage >= startPage) {
            groups.push({
                mainNumber: current.number,
                pages: paperImages.slice(startPage, endPage + 1),
                pageRange: `${startPage + 1}-${endPage + 1}`
            });
        }
    }

    // Phase 3: Parallel Extraction with Throttling
    console.log(`[Assessment Import] Phase 3: Extracting ${groups.length} groups with concurrency ${EXTRACTION_CONCURRENCY}...`);
    const allQuestions = await runWithConcurrency(groups, async (group) => {
        return await extractQuestionGroup(group, markingImages);
    }, EXTRACTION_CONCURRENCY);

    // Flatten results
    const flatQuestions = allQuestions.flat();
    console.log(`[Assessment Import] Extracted ${flatQuestions.length} total questions.`);

    // Sort naturally
    flatQuestions.sort((a, b) => parseQuestionNumber(a.number) - parseQuestionNumber(b.number));

    return { title, subject, questions: flatQuestions };
}

/**
 * Scan structure in batches to avoid token limits and "0 questions" issue
 */
async function scanStructureBatched(images) {
    const findings = [];

    // Split into chunks of SCAN_BATCH_SIZE
    const chunks = [];
    for (let i = 0; i < images.length; i += SCAN_BATCH_SIZE) {
        chunks.push({
            startIndex: i,
            images: images.slice(i, i + SCAN_BATCH_SIZE)
        });
    }

    // Run scans sequentially (scanning is fast/cheap) or parallel
    // Using simple loop to map global page numbers correctly
    for (const chunk of chunks) {
        const batchFindings = await scanBatch(chunk.images, chunk.startIndex);
        findings.push(...batchFindings);
    }

    return findings;
}

async function scanBatch(images, globalStartIndex) {
    const imageContent = images.map(img => ({
        type: "image_url",
        image_url: { url: `data:image/png;base64,${img}`, detail: "auto" }
    }));

    const systemPrompt = `You are scanning an exam paper to find STARTING PAGES of MAIN questions.

TASK: Identify any NEW MAIN question numbers that START on these pages.
Main questions: "1", "2", "3", "Question 1", "Q5".
IGNORE subsections like (a), (b), (i). 
IGNORE headers, footers, formula sheets.

Output JSON:
{
  "starts": [
    { "number": "1", "pageOffset": 0 }, // Starts on 1st page of this batch
    { "number": "2", "pageOffset": 2 }  // Starts on 3rd page of this batch
  ]
}

If no NEW main questions start here, return {"starts": []}.`;

    try {
        const response = await getClient().chat.completions.create({
            model: "gpt-4o",
            messages: [
                { role: "system", content: systemPrompt },
                { role: "user", content: [{ type: "text", text: "Identify question starts." }, ...imageContent] }
            ],
            response_format: { type: "json_object" },
            temperature: 0
        });

        const parsed = JSON.parse(response.choices[0].message.content);
        const starts = parsed.starts || [];

        // Map back to global page index
        return starts.map(s => ({
            number: s.number,
            startPage: globalStartIndex + s.pageOffset
        }));
    } catch (err) {
        console.error(`[Assessment Import] Scan batch failed for page ${globalStartIndex}:`, err.message);
        return [];
    }
}

/**
 * Extract a single question group (Main Q + Subsections) + Rubric
 */
async function extractQuestionGroup(group, markingImages) {
    const allImages = [...group.pages, ...markingImages];
    const imageContent = allImages.map(img => ({
        type: "image_url",
        image_url: { url: `data:image/png;base64,${img}`, detail: "high" } // High detail for extraction
    }));

    const systemPrompt = `You are extracting Question ${group.mainNumber} and ALL its parts from an exam.

TASK: Extract Question ${group.mainNumber} and sub-parts (a), (b), etc.
Also extract marking criteria from the provided marking scheme images.

CRITICAL:
- Preserve proper numbering: "${group.mainNumber}", "${group.mainNumber}(a)", "${group.mainNumber}(b)"
- For MCQs: Extract "choices" array and "correctChoiceIndex" (0=A, 1=B, 2=C, 3=D).
- rubric: extract criteriaText, sampleAnswer, alsoAccept.

Output JSON:
{
  "questions": [
    {
      "number": string,
      "type": "mcq" | "short" | "extended",
      "prompt": string,
      "maxPoints": number,
      "markingGuide": {
        "criteriaText": string,
        "sampleAnswer": string,
        "alsoAccept": string[]
      },
      "choices": string[],
      "correctChoiceIndex": number | null
    }
  ]
}`;

    try {
        const response = await getClient().chat.completions.create({
            model: "gpt-4o",
            messages: [
                { role: "system", content: systemPrompt },
                { role: "user", content: [{ type: "text", text: `Extract Question ${group.mainNumber}.` }, ...imageContent] }
            ],
            response_format: {
                type: "json_schema",
                json_schema: {
                    name: "question_extraction",
                    schema: {
                        type: "object",
                        properties: {
                            questions: {
                                type: "array",
                                items: {
                                    type: "object",
                                    properties: {
                                        number: { type: "string" },
                                        type: { type: "string", enum: ["mcq", "short", "extended"] },
                                        prompt: { type: "string" },
                                        maxPoints: { type: "number" },
                                        markingGuide: {
                                            type: "object",
                                            properties: {
                                                criteriaText: { type: "string" },
                                                sampleAnswer: { type: "string" },
                                                alsoAccept: { type: "array", items: { type: "string" } }
                                            },
                                            required: ["criteriaText", "sampleAnswer", "alsoAccept"]
                                        },
                                        choices: { type: "array", items: { type: "string" } },
                                        correctChoiceIndex: { type: ["number", "null"] }
                                    },
                                    required: ["number", "type", "prompt", "maxPoints", "markingGuide", "choices", "correctChoiceIndex"]
                                }
                            }
                        },
                        required: ["questions"]
                    }
                }
            },
            temperature: 0
        });

        const parsed = JSON.parse(response.choices[0].message.content);
        return (parsed.questions || []).map(q => normalizeQuestion(q, group.mainNumber));
    } catch (err) {
        console.error(`[Assessment Import] Failed to extract Q${group.mainNumber}:`, err.message);
        return [];
    }
}

/**
 * Fallback: Single Request Mode
 */
async function processSingleRequest(paperImages, markingImages, title, subject) {
    // ... [Same logic as before but with reduced scale from pdfToImages]
    // Consolidating code for brevity, assuming similar to previous "Single Request" implementation
    // but using the prompt structure requested.

    // For now, let's keep it simple: if scan fails, try one big request for everything.
    const allImages = [...paperImages, ...markingImages];
    const imageContent = allImages.map(img => ({
        type: "image_url",
        image_url: { url: `data:image/png;base64,${img}`, detail: "auto" }
    }));

    const systemPrompt = `Extract ALL questions from this exam.
Preserve exact numbering (1, 1(a), 29(a)).
Extract MCQs with choices and correctChoiceIndex.
Extract marking criteria.`;

    // (Using simplified prompt for fallback)
    try {
        const response = await getClient().chat.completions.create({
            model: "gpt-4o",
            messages: [
                { role: "system", content: systemPrompt },
                { role: "user", content: [{ type: "text", text: "Extract all questions." }, ...imageContent] }
            ],
            response_format: { type: "json_object" }, // Using object mode for flexibility in fallback
            temperature: 0
        });
        // Note: Ideally use Schema, but for fallback JSON mode is safer if schema token limit is risky
        const parsed = JSON.parse(response.choices[0].message.content);
        // Expecting { questions: [...] } structure
        return {
            title,
            subject,
            questions: (parsed.questions || []).map(q => normalizeQuestion(q))
        };
    } catch (err) {
        console.error("Fallback single request failed:", err);
        return { title, subject, questions: [] };
    }
}

/**
 * Helper: Run tasks with concurrency limit
 */
async function runWithConcurrency(items, taskFn, limit) {
    const results = [];
    const executing = [];

    for (const item of items) {
        const p = Promise.resolve().then(() => taskFn(item));
        results.push(p);

        if (limit <= items.length) {
            const e = p.then(() => executing.splice(executing.indexOf(e), 1));
            executing.push(e);
            if (executing.length >= limit) {
                await Promise.race(executing);
            }
        }
    }

    return Promise.all(results);
}

function normalizeQuestion(q, defaultNum) {
    return {
        number: q.number || defaultNum || "0",
        type: ["mcq", "short", "extended"].includes(q.type) ? q.type : "short",
        prompt: String(q.prompt || "").trim(),
        maxPoints: Number.isFinite(Number(q.maxPoints)) ? Number(q.maxPoints) : 1,
        markingGuide: {
            criteriaText: q.markingGuide?.criteriaText || "",
            sampleAnswer: q.markingGuide?.sampleAnswer || "",
            alsoAccept: Array.isArray(q.markingGuide?.alsoAccept) ? q.markingGuide.alsoAccept : []
        },
        choices: Array.isArray(q.choices) ? q.choices : [],
        correctChoiceIndex: q.correctChoiceIndex ?? null
    };
}

function parseQuestionNumber(num) {
    if (!num) return 9999;
    const match = num.match(/^(\d+)/);
    const mainNum = match ? parseInt(match[1]) : 9999;
    const subMatch = num.match(/\(([a-z])\)/i);
    const subOffset = subMatch ? (subMatch[1].toLowerCase().charCodeAt(0) - 96) * 0.01 : 0;
    return mainNum + subOffset;
}

// Validations and Exports
export function validateFileSize(size) {
    if (size > MAX_FILE_SIZE) {
        const maxMB = Math.round(MAX_FILE_SIZE / (1024 * 1024));
        throw new Error(`File too large. Max ${maxMB}MB.`);
    }
}

export async function extractStudentAnswers(pdfBuffer, assessment) {
    // Keeping existing extraction logic (it works well)
    // Just ensuring we use the updated pdfToImages with scale 1.0
    const images = await pdfToImages(pdfBuffer);
    if (images.length === 0) throw new Error("No pages found.");

    const numQuestions = assessment.questions.length;
    const imageContent = images.slice(0, 10).map(img => ({
        type: "image_url",
        image_url: { url: `data:image/png;base64,${img}`, detail: "high" }
    }));

    const response = await getClient().chat.completions.create({
        model: "gpt-4o",
        messages: [
            { role: "system", content: `Extract exactly ${numQuestions} student answers in order. Empty string if blank.` },
            { role: "user", content: [{ type: "text", text: `Extract ${numQuestions} answers.` }, ...imageContent] }
        ],
        response_format: {
            type: "json_schema",
            json_schema: {
                name: "student_answers",
                schema: {
                    type: "object",
                    properties: { answers: { type: "array", items: { type: "string" } } },
                    required: ["answers"]
                }
            }
        }
    });

    const parsed = JSON.parse(response.choices[0].message.content);
    return {
        answers: parsed.answers || [],
        pageCount: images.length,
        anyFilled: (parsed.answers || []).some(a => a)
    };
}
