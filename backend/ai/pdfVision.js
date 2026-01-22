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

    const numQuestions = assessment.questions.length;

    // Build question list for context
    const questionList = assessment.questions
        .map((q, i) => `Question ${i + 1}: ${q.prompt}`)
        .join("\n");

    const systemPrompt = `You are an expert teacher's assistant specialized in reading student answer sheets.

TASK:
Extract all student answers from the provided PDF pages.
The assessment has exactly ${numQuestions} questions. Return exactly ${numQuestions} answers.

QUESTIONS FOR REFERENCE:
${questionList}

CRITICAL INSTRUCTIONS:
1. Read the student's answers IN ORDER as they appear in the document (Q1 first, then Q2, etc.)
2. Return an array of exactly ${numQuestions} strings - one answer per question
3. The FIRST element in the array = answer to Question 1
4. The SECOND element = answer to Question 2
5. And so on...
6. If a question is UNANSWERED or BLANK, use an empty string "" for that position
7. DO NOT skip any questions - always return exactly ${numQuestions} elements
8. Transcribe handwriting as accurately as possible
9. For math/formulas, describe in text form

EXAMPLE for 3 questions where Q2 is blank:
["answer for Q1", "", "answer for Q3"]`;

    // Combine all images for a single request (or batch if too many)
    const imageContent = images.slice(0, PAGES_PER_BATCH).map(img => ({
        type: "image_url",
        image_url: {
            url: `data:image/png;base64,${img}`,
            detail: "high"
        }
    }));

    console.log(`[PDF Extraction] Processing ${images.length} page(s) for ${numQuestions} questions`);

    const response = await getClient().chat.completions.create({
        model: "gpt-4o",
        messages: [
            { role: "system", content: systemPrompt },
            {
                role: "user",
                content: [
                    {
                        type: "text",
                        text: `Extract all ${numQuestions} student answers from this document. Return exactly ${numQuestions} answers in order.`
                    },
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
                        answers: {
                            type: "array",
                            items: { type: "string" },
                            description: `Array of exactly ${numQuestions} answer strings in order (Q1 to Q${numQuestions})`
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
    let extractedAnswers = [];

    try {
        const parsed = JSON.parse(content);
        extractedAnswers = parsed.answers || [];
        console.log(`[PDF Extraction] AI returned ${extractedAnswers.length} answers`);
    } catch (parseErr) {
        console.error("[PDF Extraction] Failed to parse AI response:", parseErr);
        throw new Error("Failed to parse extracted answers from PDF.");
    }

    // SAFETY: Ensure we have exactly numQuestions answers
    const finalAnswers = new Array(numQuestions).fill("");

    for (let i = 0; i < numQuestions; i++) {
        if (i < extractedAnswers.length && extractedAnswers[i]) {
            finalAnswers[i] = extractedAnswers[i];
        }
        // Log status
        if (!finalAnswers[i] || !finalAnswers[i].trim()) {
            console.warn(`[PDF Extraction] Question ${i + 1} is blank or unanswered`);
        }
    }

    // Warn if AI returned wrong count
    if (extractedAnswers.length !== numQuestions) {
        console.warn(`[PDF Extraction] Expected ${numQuestions} answers but got ${extractedAnswers.length}. Padded/truncated to match.`);
    }

    return {
        answers: finalAnswers,
        pageCount: images.length,
        anyFilled: finalAnswers.some(a => (a || "").trim().length > 0)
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

/**
 * Build an assessment from PDF images using GPT-4o Vision.
 * This preserves question structure (29(a), 29(b), etc.) that text extraction loses.
 * 
 * @param {Buffer} paperBuffer - The exam paper PDF buffer
 * @param {Buffer|null} markingBuffer - The marking guidelines PDF buffer (optional)
 * @param {Object} options - { title, subject }
 * @returns {Promise<Object>} - { title, subject, questions: [...] }
 */
export async function buildAssessmentFromImages(paperBuffer, markingBuffer, options = {}) {
    const { title = "Imported Exam", subject = "Unknown" } = options;

    console.log("[Assessment Import] Converting PDF to images...");
    const paperImages = await pdfToImages(paperBuffer);

    let markingImages = [];
    if (markingBuffer) {
        markingImages = await pdfToImages(markingBuffer);
    }

    console.log(`[Assessment Import] Processing ${paperImages.length} exam pages + ${markingImages.length} marking pages`);

    // Build image content for vision API
    const imageContent = [];

    // Add exam paper images
    paperImages.forEach((img, i) => {
        imageContent.push({
            type: "image_url",
            image_url: { url: `data:image/png;base64,${img}`, detail: "high" }
        });
    });

    // Add marking guidelines images if provided
    markingImages.forEach((img, i) => {
        imageContent.push({
            type: "image_url",
            image_url: { url: `data:image/png;base64,${img}`, detail: "high" }
        });
    });

    const systemPrompt = `You are extracting questions from an exam paper for an auto-marking system.

CRITICAL: Preserve EXACT question numbers as they appear visually in the exam.

Output JSON:
{
  "title": "${title}",
  "subject": "${subject}",
  "questions": [
    {
      "number": string (EXACT number from exam - e.g., "29(a)", "29(b)", "31", "1(i)", "1(ii)"),
      "type": "mcq" | "short" | "extended",
      "prompt": string,
      "maxPoints": number,
      "markingGuide": {
        "criteriaText": string (from marking guidelines if provided),
        "sampleAnswer": string,
        "alsoAccept": string[]
      },
      "choices": string[] (for MCQ only),
      "correctChoiceIndex": number | null (for MCQ: 0=A, 1=B, 2=C, 3=D)
    }
  ]
}

QUESTION NUMBER RULES:
- "Question 29" with subsection "(a)" → "29(a)"
- "Question 29" with subsection "(b)" → "29(b)"
- "Question 31" (no subsections) → "31"
- "1." with "(i)" → "1(i)"
- NEVER renumber as 1, 2, 3, 4... - use EXACT numbers from exam

OTHER RULES:
- Extract maxPoints from marks shown (e.g., "(3 marks)" → 3)
- If marking guidelines are provided, extract criteria for each question
- For MCQ, identify all choices and the correct answer index`;

    const response = await getClient().chat.completions.create({
        model: "gpt-4o",
        messages: [
            { role: "system", content: systemPrompt },
            {
                role: "user",
                content: [
                    {
                        type: "text",
                        text: `Extract all questions from this exam. ${markingImages.length > 0 ? "Marking guidelines are also provided - extract criteria from them." : ""}`
                    },
                    ...imageContent
                ]
            }
        ],
        response_format: {
            type: "json_schema",
            json_schema: {
                name: "assessment_vision_import",
                schema: {
                    type: "object",
                    properties: {
                        title: { type: "string" },
                        subject: { type: "string" },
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
                    required: ["title", "subject", "questions"]
                }
            }
        },
        temperature: 0,
    });

    const content = response.choices[0].message.content;
    const parsed = JSON.parse(content);

    console.log(`[Assessment Import] Extracted ${parsed.questions?.length || 0} questions`);

    // Sanitize output
    if (!parsed.title) parsed.title = title;
    if (!parsed.subject) parsed.subject = subject;
    if (!Array.isArray(parsed.questions)) parsed.questions = [];

    // Normalize questions
    parsed.questions = parsed.questions.map(q => ({
        number: q.number || null,
        type: ["mcq", "short", "extended"].includes(q.type) ? q.type : "short",
        prompt: String(q.prompt || "").trim(),
        rubric: "", // legacy field
        maxPoints: Number.isFinite(Number(q.maxPoints)) ? Number(q.maxPoints) : 1,
        markingGuide: {
            criteriaText: q.markingGuide?.criteriaText || "",
            sampleAnswer: q.markingGuide?.sampleAnswer || "",
            alsoAccept: Array.isArray(q.markingGuide?.alsoAccept) ? q.markingGuide.alsoAccept : []
        },
        choices: Array.isArray(q.choices) ? q.choices : [],
        correctChoiceIndex: q.correctChoiceIndex ?? null
    }));

    return parsed;
}
