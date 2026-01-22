// backend/ai/pdfVision.js
// Vision-based PDF extraction using GPT-4o
import OpenAI from "openai";
import { pdf } from "pdf-to-img";

let client = null;
function getClient() {
    if (!client) {
        client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    }
    return client;
}

export const MAX_FILE_SIZE = 25 * 1024 * 1024;

/**
 * Convert PDF to base64 images
 */
async function pdfToImages(pdfBuffer) {
    const images = [];
    try {
        // Scale 1.0 to reduce token usage (was 1.5)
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
 * Extract student answers from PDF (used for student submissions)
 */
export async function extractStudentAnswers(pdfBuffer, assessment) {
    const images = await pdfToImages(pdfBuffer);
    if (images.length === 0) throw new Error("No pages found in PDF.");

    const numQuestions = assessment.questions.length;
    const questionList = assessment.questions
        .map((q, i) => `Q${i + 1}: ${q.prompt}`)
        .join("\n");

    const imageContent = images.slice(0, 8).map(img => ({
        type: "image_url",
        image_url: { url: `data:image/png;base64,${img}`, detail: "high" }
    }));

    const response = await getClient().chat.completions.create({
        model: "gpt-4o",
        messages: [
            {
                role: "system",
                content: `Extract ${numQuestions} student answers in order. Return exactly ${numQuestions} answers as array. Use "" for blank answers.\n\nQuestions:\n${questionList}`
            },
            {
                role: "user",
                content: [
                    { type: "text", text: `Extract all ${numQuestions} answers in order.` },
                    ...imageContent
                ]
            }
        ],
        response_format: {
            type: "json_schema",
            json_schema: {
                name: "answers",
                schema: {
                    type: "object",
                    properties: { answers: { type: "array", items: { type: "string" } } },
                    required: ["answers"]
                }
            }
        },
        temperature: 0,
    });

    const parsed = JSON.parse(response.choices[0].message.content);
    const finalAnswers = new Array(numQuestions).fill("");
    for (let i = 0; i < numQuestions && i < (parsed.answers?.length || 0); i++) {
        if (parsed.answers[i]) finalAnswers[i] = parsed.answers[i];
    }

    return { answers: finalAnswers, pageCount: images.length, anyFilled: finalAnswers.some(a => a.trim()) };
}

export function validateFileSize(size) {
    if (size > MAX_FILE_SIZE) {
        throw new Error(`File too large. Maximum ${Math.round(MAX_FILE_SIZE / 1024 / 1024)}MB.`);
    }
}

/**
 * SINGLE-REQUEST VISION IMPORT
 * Send ALL pages to GPT-4o Vision in one request (like ChatGPT does)
 * Requires 2GB+ memory on Cloud Run
 */
export async function buildAssessmentFromImages(paperBuffer, markingBuffer, options = {}) {
    const { title = "Imported Exam", subject = "Unknown" } = options;

    console.log("[Assessment Import] Converting PDFs to images...");
    const paperImages = await pdfToImages(paperBuffer);

    let markingImages = [];
    if (markingBuffer) {
        markingImages = await pdfToImages(markingBuffer);
    }

    console.log(`[Assessment Import] Sending ${paperImages.length} exam + ${markingImages.length} marking pages in SINGLE request`);

    // Build ALL images for single request
    const imageContent = [];

    // First add all exam paper pages
    paperImages.forEach((img, i) => {
        imageContent.push({
            type: "image_url",
            image_url: { url: `data:image/png;base64,${img}`, detail: "auto" }
        });
    });

    // Then add all marking scheme pages
    markingImages.forEach((img, i) => {
        imageContent.push({
            type: "image_url",
            image_url: { url: `data:image/png;base64,${img}`, detail: "auto" }
        });
    });

    const systemPrompt = `You are extracting questions from an exam paper for an auto-marking system.

CRITICAL: Preserve the EXACT question numbers as they appear on the exam paper.

You are provided:
1. Exam paper pages (extract questions from here)
2. Marking scheme pages (extract criteria and answers from here)

Output JSON:
{
  "questions": [
    {
      "number": string (EXACT from paper - e.g., "1", "1(a)", "1(b)", "29", "29(a)", "29(b)", "30", "31"),
      "type": "mcq" | "short" | "extended",
      "prompt": string (the question text),
      "maxPoints": number,
      "markingGuide": {
        "criteriaText": string (marking criteria from scheme),
        "sampleAnswer": string (model answer from scheme),
        "alsoAccept": string[] (alternative answers)
      },
      "choices": string[] (for MCQ only),
      "correctChoiceIndex": number | null (MCQ: A=0, B=1, C=2, D=3)
    }
  ]
}

QUESTION NUMBERING RULES:
- Copy EXACTLY as printed on exam paper
- "Question 1" with parts (a), (b) → "1", "1(a)", "1(b)" 
- "Question 29" with parts (a), (b) → "29", "29(a)", "29(b)"
- DO NOT renumber as 1, 2, 3, 4, 5... 48, 49, 50
- If you see "Question 29 (a)" that is "29(a)", NOT "49" or "50"

SKIP these pages - do not create questions from them:
- Formula sheets / reference sheets
- Cover pages / instructions
- Blank pages

MARKING GUIDE:
- Match each question to its entry in the marking scheme
- Extract marking criteria, sample answers, and alternative answers`;

    const response = await getClient().chat.completions.create({
        model: "gpt-4o",
        messages: [
            { role: "system", content: systemPrompt },
            {
                role: "user",
                content: [
                    {
                        type: "text",
                        text: `Extract all questions from this ${paperImages.length}-page exam with marking criteria from the ${markingImages.length}-page marking scheme.`
                    },
                    ...imageContent
                ]
            }
        ],
        response_format: {
            type: "json_schema",
            json_schema: {
                name: "full_assessment",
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
    console.log(`[Assessment Import] Extracted ${parsed.questions?.length || 0} questions`);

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

    // Sort by question number
    questions.sort((a, b) => {
        const numA = parseQuestionNumber(a.number);
        const numB = parseQuestionNumber(b.number);
        return numA - numB;
    });

    return { title, subject, questions };
}

function parseQuestionNumber(num) {
    if (!num) return 9999;
    const match = num.match(/^(\d+)/);
    const mainNum = match ? parseInt(match[1]) : 9999;
    const subMatch = num.match(/\(([a-z])\)/i);
    const subOffset = subMatch ? (subMatch[1].toLowerCase().charCodeAt(0) - 96) * 0.01 : 0;
    return mainNum + subOffset;
}
