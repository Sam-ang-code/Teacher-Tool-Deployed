// backend/ai/pdfVision.js
// Unified vision-based PDF extraction using GPT-4o
import OpenAI from "openai";
import { pdf } from "pdf-to-img";

// Lazy-initialized OpenAI client (avoids crash if env vars not loaded yet)
let client = null;
function getClient() {
    if (!client) {
        client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    }
    return client;
}

// Max pages per batch to avoid memory issues
const PAGES_PER_BATCH = 5;

// Max file size (25MB)
export const MAX_FILE_SIZE = 25 * 1024 * 1024;

/**
 * Convert a PDF buffer to an array of base64-encoded images.
 */
async function pdfToImages(pdfBuffer) {
    const images = [];
    try {
        const document = await pdf(pdfBuffer, { scale: 2 });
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
 * Extract student answers from a PDF using GPT-4o vision.
 */
export async function extractStudentAnswers(pdfBuffer, assessment) {
    const images = await pdfToImages(pdfBuffer);
    if (images.length === 0) {
        throw new Error("No pages found in the PDF.");
    }

    const numQuestions = assessment.questions.length;
    const questionList = assessment.questions
        .map((q, i) => `Question ${i + 1}: ${q.prompt}`)
        .join("\n");

    const systemPrompt = `You are an expert teacher's assistant specialized in reading student answer sheets.

TASK: Extract all student answers from the provided PDF pages.
The assessment has exactly ${numQuestions} questions. Return exactly ${numQuestions} answers.

QUESTIONS FOR REFERENCE:
${questionList}

CRITICAL INSTRUCTIONS:
1. Read the student's answers IN ORDER (Q1 first, then Q2, etc.)
2. Return an array of exactly ${numQuestions} strings
3. If a question is UNANSWERED, use an empty string ""
4. DO NOT skip any questions

EXAMPLE for 3 questions where Q2 is blank:
["answer for Q1", "", "answer for Q3"]`;

    const imageContent = images.slice(0, PAGES_PER_BATCH).map(img => ({
        type: "image_url",
        image_url: { url: `data:image/png;base64,${img}`, detail: "high" }
    }));

    console.log(`[PDF Extraction] Processing ${images.length} page(s) for ${numQuestions} questions`);

    const response = await getClient().chat.completions.create({
        model: "gpt-4o",
        messages: [
            { role: "system", content: systemPrompt },
            {
                role: "user",
                content: [
                    { type: "text", text: `Extract all ${numQuestions} student answers in order.` },
                    ...imageContent
                ]
            }
        ],
        response_format: {
            type: "json_schema",
            json_schema: {
                name: "sequential_answers",
                schema: {
                    type: "object",
                    properties: {
                        answers: { type: "array", items: { type: "string" } }
                    },
                    required: ["answers"]
                }
            }
        },
        temperature: 0,
    });

    const parsed = JSON.parse(response.choices[0].message.content);
    const extractedAnswers = parsed.answers || [];
    console.log(`[PDF Extraction] AI returned ${extractedAnswers.length} answers`);

    const finalAnswers = new Array(numQuestions).fill("");
    for (let i = 0; i < numQuestions; i++) {
        if (i < extractedAnswers.length && extractedAnswers[i]) {
            finalAnswers[i] = extractedAnswers[i];
        }
    }

    return {
        answers: finalAnswers,
        pageCount: images.length,
        anyFilled: finalAnswers.some(a => (a || "").trim().length > 0)
    };
}

/**
 * Validate file size before processing
 */
export function validateFileSize(size) {
    if (size > MAX_FILE_SIZE) {
        const maxMB = Math.round(MAX_FILE_SIZE / (1024 * 1024));
        const actualMB = Math.round(size / (1024 * 1024));
        throw new Error(`File too large (${actualMB}MB). Maximum allowed is ${maxMB}MB.`);
    }
}

/**
 * Build an assessment from PDF images using GPT-4o Vision.
 * Uses PARALLEL batch processing for speed and to avoid timeout.
 */
export async function buildAssessmentFromImages(paperBuffer, markingBuffer, options = {}) {
    const { title = "Imported Exam", subject = "Unknown" } = options;
    const BATCH_SIZE = 3; // Pages per batch for parallel processing

    console.log("[Assessment Import] Converting PDF to images...");
    const paperImages = await pdfToImages(paperBuffer);

    let markingImages = [];
    if (markingBuffer) {
        markingImages = await pdfToImages(markingBuffer);
    }

    console.log(`[Assessment Import] Processing ${paperImages.length} exam + ${markingImages.length} marking pages`);

    // Combine all images
    const allImages = [...paperImages, ...markingImages];

    // Split into batches
    const batches = [];
    for (let i = 0; i < allImages.length; i += BATCH_SIZE) {
        batches.push(allImages.slice(i, i + BATCH_SIZE));
    }

    console.log(`[Assessment Import] Split into ${batches.length} parallel batches`);

    // Process all batches in PARALLEL
    const batchPromises = batches.map((batchImages, batchIndex) =>
        processBatch(batchImages, batchIndex, batches.length, title, subject)
    );

    const batchResults = await Promise.all(batchPromises);

    // Merge all questions from batches
    const allQuestions = [];
    for (const result of batchResults) {
        if (result.questions) {
            allQuestions.push(...result.questions);
        }
    }

    console.log(`[Assessment Import] Extracted ${allQuestions.length} questions total`);

    // Deduplicate by question number
    const uniqueQuestions = [];
    const seenNumbers = new Set();
    for (const q of allQuestions) {
        const key = q.number || q.prompt.substring(0, 50);
        if (!seenNumbers.has(key)) {
            seenNumbers.add(key);
            uniqueQuestions.push(q);
        }
    }

    // Sort by question number naturally
    uniqueQuestions.sort((a, b) => parseQuestionNumber(a.number) - parseQuestionNumber(b.number));

    return { title, subject, questions: uniqueQuestions };
}

/**
 * Parse question number for sorting (handles "29(a)" format)
 */
function parseQuestionNumber(num) {
    if (!num) return 9999;
    const match = num.match(/^(\d+)/);
    const mainNum = match ? parseInt(match[1]) : 9999;
    const subMatch = num.match(/\(([a-z])\)/i);
    const subOffset = subMatch ? (subMatch[1].toLowerCase().charCodeAt(0) - 96) * 0.01 : 0;
    return mainNum + subOffset;
}

/**
 * Process a single batch of images
 */
async function processBatch(images, batchIndex, totalBatches, title, subject) {
    const imageContent = images.map(img => ({
        type: "image_url",
        image_url: { url: `data:image/png;base64,${img}`, detail: "high" }
    }));

    const systemPrompt = `You are extracting questions from an exam paper for an auto-marking system.
This is batch ${batchIndex + 1} of ${totalBatches} - extract ONLY questions visible on these pages.

MOST IMPORTANT: Look at the QUESTION NUMBERS as printed on the exam paper itself.
DO NOT renumber questions. Copy the EXACT number format from the paper.

Output JSON:
{
  "questions": [
    {
      "number": string (EXACT number from paper - see examples below),
      "type": "mcq" | "short" | "extended",
      "prompt": string,
      "maxPoints": number,
      "markingGuide": { "criteriaText": string, "sampleAnswer": string, "alsoAccept": string[] },
      "choices": string[],
      "correctChoiceIndex": number | null
    }
  ]
}

QUESTION NUMBER EXAMPLES - Copy EXACTLY as printed:
- If paper shows "Question 1" with parts "(a)", "(b)", "(c)" → "1(a)", "1(b)", "1(c)"
- If paper shows "Q29" with "(a)(i)", "(a)(ii)" → "29(a)(i)", "29(a)(ii)"
- If paper shows "31." with no parts →  "31"
- If paper shows "2 (a)" → "2(a)"
- If paper shows "Section B, Question 5(a)" → "5(a)"

WRONG (do not do this):
- DON'T number as "1", "2", "3", "4"... for subsections
- DON'T use "49", "50" for questions that are actually "29(a)", "29(b)"
- DON'T invent your own numbering system

Extract maxPoints from marks shown (e.g., "(3 marks)" → 3).`;


    try {
        const response = await getClient().chat.completions.create({
            model: "gpt-4o",
            messages: [
                { role: "system", content: systemPrompt },
                {
                    role: "user",
                    content: [
                        { type: "text", text: `Extract questions from batch ${batchIndex + 1}.` },
                        ...imageContent
                    ]
                }
            ],
            response_format: {
                type: "json_schema",
                json_schema: {
                    name: "batch_questions",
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
            temperature: 0,
        });

        const parsed = JSON.parse(response.choices[0].message.content);
        console.log(`[Assessment Import] Batch ${batchIndex + 1}/${totalBatches}: ${parsed.questions?.length || 0} questions`);

        // Normalize questions
        const questions = (parsed.questions || []).map(q => ({
            number: q.number || null,
            type: ["mcq", "short", "extended"].includes(q.type) ? q.type : "short",
            prompt: String(q.prompt || "").trim(),
            rubric: "",
            maxPoints: Number.isFinite(Number(q.maxPoints)) ? Number(q.maxPoints) : 1,
            markingGuide: {
                criteriaText: q.markingGuide?.criteriaText || "",
                sampleAnswer: q.markingGuide?.sampleAnswer || "",
                alsoAccept: Array.isArray(q.markingGuide?.alsoAccept) ? q.markingGuide.alsoAccept : []
            },
            choices: Array.isArray(q.choices) ? q.choices : [],
            correctChoiceIndex: q.correctChoiceIndex ?? null
        }));

        return { questions };
    } catch (err) {
        console.error(`[Assessment Import] Batch ${batchIndex + 1} failed:`, err.message);
        return { questions: [] };
    }
}
