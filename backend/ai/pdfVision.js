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
 * Processes in chunks to avoid memory spikes.
 * 
 * @param {Buffer} pdfBuffer - The PDF file buffer
 * @returns {Promise<string[]>} - Array of base64 image strings
 */
async function pdfToImages(pdfBuffer) {
    const images = [];

    try {
        const document = await pdf(pdfBuffer, { scale: 2 }); // scale 2 for better quality

        for await (const page of document) {
            images.push(page.toString("base64"));
        }
    } catch (err) {
        console.error("PDF to image conversion failed:", err);
        throw new Error("Failed to convert PDF to images. Ensure it is not password protected.");
    }

    return images;
}

/**
 * Extract student answers from a PDF using GPT-4o vision.
 * This is for the single-student import flow.
 * 
 * @param {Buffer} pdfBuffer - The PDF file buffer
 * @param {Object} assessment - Assessment object with questions
 * @returns {Promise<Object>} - { answers: string[], pageCount: number }
 */
export async function extractStudentAnswers(pdfBuffer, assessment) {
    const images = await pdfToImages(pdfBuffer);

    if (images.length === 0) {
        throw new Error("No pages found in the PDF.");
    }

    const questionPrompts = assessment.questions
        .map((q, i) => {
            const label = q.label || `Q${i + 1}`;
            return `${label}: ${q.prompt}`;
        })
        .join("\n");

    const systemPrompt = `
You are an expert teacher's assistant specialized in reading student answer sheets.

TASK:
Extract the student's answers for each question from the provided pages.
The questions are listed below. Match the student's written answers to each question.

QUESTIONS:
${questionPrompts}

RULES:
- Handle handwriting carefully: transcribe as accurately as possible, even if messy.
- Use context clues to interpret difficult words.
- If a question appears to be unanswered, use an empty string.
- Return ONLY the extracted text for each answer.
- For math/formulas, describe them in text form (e.g., "x squared plus 2x equals 5").

**CRITICAL - INDEXING:**
- Use 0-based indexing for questionIndex (first question = 0, second question = 1, etc.)
- For example, if the question is labeled "Q1:", use questionIndex: 0
- For "Q2:", use questionIndex: 1
- And so on...
- You MUST extract answers for ALL questions, even if the student left some blank (use empty string).
`;

    // Process in batches if many pages
    const allAnswers = new Array(assessment.questions.length).fill("");

    for (let batchStart = 0; batchStart < images.length; batchStart += PAGES_PER_BATCH) {
        const batchImages = images.slice(batchStart, batchStart + PAGES_PER_BATCH);

        const imageContent = batchImages.map(img => ({
            type: "image_url",
            image_url: {
                url: `data:image/png;base64,${img}`,
                detail: "high"
            }
        }));

        const batchNum = Math.floor(batchStart / PAGES_PER_BATCH) + 1;
        const totalBatches = Math.ceil(images.length / PAGES_PER_BATCH);

        const response = await getClient().chat.completions.create({
            model: "gpt-4o",
            messages: [
                { role: "system", content: systemPrompt },
                {
                    role: "user",
                    content: [
                        {
                            type: "text",
                            text: `Pages ${batchStart + 1}-${Math.min(batchStart + PAGES_PER_BATCH, images.length)} of ${images.length}. Extract answers for all questions visible on these pages.`
                        },
                        ...imageContent
                    ]
                }
            ],
            response_format: {
                type: "json_schema",
                json_schema: {
                    name: "answer_extraction",
                    schema: {
                        type: "object",
                        properties: {
                            answers: {
                                type: "array",
                                items: {
                                    type: "object",
                                    properties: {
                                        questionIndex: { type: "number" },
                                        extractedText: { type: "string" }
                                    },
                                    required: ["questionIndex", "extractedText"],
                                    additionalProperties: false
                                }
                            }
                        },
                        required: ["answers"],
                        additionalProperties: false
                    }
                }
            },
            temperature: 0,
        });

        const content = response.choices[0].message.content;
        try {
            const parsed = JSON.parse(content);

            // Merge batch answers into allAnswers
            for (const ans of parsed.answers || []) {
                let idx = ans.questionIndex;

                // Safety check: Handle both 0-based and 1-based indexing
                // If AI returns 1-based (1, 2, 3...), convert to 0-based (0, 1, 2...)
                if (idx >= 1 && idx <= assessment.questions.length && allAnswers[idx - 1] !== undefined) {
                    // Likely 1-based indexing - convert to 0-based
                    console.warn(`[PDF Extraction] Converting 1-based questionIndex ${idx} to 0-based ${idx - 1}`);
                    idx = idx - 1;
                }

                // Validate index range
                if (idx < 0 || idx >= allAnswers.length) {
                    console.error(`[PDF Extraction] Invalid questionIndex ${ans.questionIndex} (valid range: 0-${allAnswers.length - 1}). Skipping this answer.`);
                    continue;
                }

                // Safety: Check for out-of-bounds
                if (!allAnswers.hasOwnProperty(idx)) {
                    console.error(`[PDF Extraction] Index ${idx} out of bounds for allAnswers array. Skipping.`);
                    continue;
                }

                // Merge answer (append if multi-page)
                if (allAnswers[idx] && allAnswers[idx].trim()) {
                    allAnswers[idx] += "\n" + ans.extractedText;
                } else {
                    allAnswers[idx] = ans.extractedText;
                }
            }
        } catch (parseErr) {
            console.error(`Batch ${batchNum}/${totalBatches} parse error:`, parseErr);
            // Continue to next batch
        }
    }

    // Final safety check: Log any missing answers
    allAnswers.forEach((answer, idx) => {
        if (!answer || !answer.trim()) {
            console.warn(`[PDF Extraction] Question ${idx + 1} (index ${idx}) has no answer extracted`);
        }
    });

    return {
        answers: allAnswers,
        pageCount: images.length,
        anyFilled: allAnswers.some(a => (a || "").trim().length > 0)
    };
}

/**
 * Validate file size before processing
 * @param {number} size - File size in bytes
 * @throws {Error} if file is too large
 */
export function validateFileSize(size) {
    if (size > MAX_FILE_SIZE) {
        const maxMB = Math.round(MAX_FILE_SIZE / (1024 * 1024));
        const actualMB = Math.round(size / (1024 * 1024));
        throw new Error(`File too large (${actualMB}MB). Maximum allowed is ${maxMB}MB.`);
    }
}
