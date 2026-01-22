// backend/ai/pdfVision.js
// Unified vision-based PDF extraction using GPT-4o with smart question boundary detection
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

const PAGES_PER_BATCH = 5;
export const MAX_FILE_SIZE = 25 * 1024 * 1024;

/**
 * Convert a PDF buffer to an array of base64-encoded images.
 */
async function pdfToImages(pdfBuffer) {
    const images = [];
    try {
        const document = await pdf(pdfBuffer, { scale: 1.5 }); // Reduced scale for memory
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

export function validateFileSize(size) {
    if (size > MAX_FILE_SIZE) {
        const maxMB = Math.round(MAX_FILE_SIZE / (1024 * 1024));
        const actualMB = Math.round(size / (1024 * 1024));
        throw new Error(`File too large (${actualMB}MB). Maximum allowed is ${maxMB}MB.`);
    }
}

/**
 * TWO-PASS APPROACH FOR ASSESSMENT IMPORT
 * Pass 1: Scan for main question boundaries (1, 2, 3... not subsections)
 * Pass 2: Extract each question group with all subsections + rubric in parallel
 */
export async function buildAssessmentFromImages(paperBuffer, markingBuffer, options = {}) {
    const { title = "Imported Exam", subject = "Unknown" } = options;

    console.log("[Assessment Import] Converting PDF to images...");
    const paperImages = await pdfToImages(paperBuffer);

    let markingImages = [];
    if (markingBuffer) {
        markingImages = await pdfToImages(markingBuffer);
    }

    console.log(`[Assessment Import] ${paperImages.length} exam pages + ${markingImages.length} marking pages`);

    // PASS 1: Scan for main question numbers (quick, low-detail scan)
    console.log("[Assessment Import] Pass 1: Scanning for question structure...");
    const structure = await scanQuestionStructure(paperImages);
    console.log(`[Assessment Import] Found ${structure.length} main questions: ${structure.map(s => s.number).join(", ")}`);

    if (structure.length === 0) {
        console.warn("[Assessment Import] No questions found in structure scan, falling back to single request");
        return await processSingleRequest(paperImages, markingImages, title, subject);
    }

    // PASS 2: Extract each question group in parallel
    console.log("[Assessment Import] Pass 2: Extracting question groups in parallel...");

    // Create page ranges for each main question
    const questionGroups = [];
    for (let i = 0; i < structure.length; i++) {
        const current = structure[i];
        const next = structure[i + 1];
        const startPage = current.startPage;
        const endPage = next ? next.startPage - 1 : paperImages.length - 1;

        questionGroups.push({
            mainNumber: current.number,
            pages: paperImages.slice(startPage, endPage + 1),
            pageRange: `${startPage + 1}-${endPage + 1}`
        });
    }

    // Process each question group in parallel with marking images
    const extractionPromises = questionGroups.map((group, i) =>
        extractQuestionGroup(group, markingImages, i, questionGroups.length)
    );

    const results = await Promise.all(extractionPromises);

    // Merge all questions
    const allQuestions = [];
    for (const result of results) {
        if (result.questions) {
            allQuestions.push(...result.questions);
        }
    }

    console.log(`[Assessment Import] Extracted ${allQuestions.length} questions total`);

    // Sort by question number
    allQuestions.sort((a, b) => parseQuestionNumber(a.number) - parseQuestionNumber(b.number));

    return { title, subject, questions: allQuestions };
}

/**
 * PASS 1: Quick scan to identify main question boundaries
 * Returns: [{ number: "1", startPage: 0 }, { number: "2", startPage: 3 }, ...]
 */
async function scanQuestionStructure(images) {
    // Use lower detail for speed
    const imageContent = images.map(img => ({
        type: "image_url",
        image_url: { url: `data:image/png;base64,${img}`, detail: "low" }
    }));

    const systemPrompt = `You are scanning an exam paper to find where MAIN questions begin.

TASK: For each page, identify if a NEW main question number starts on that page.
Main questions are numbered 1, 2, 3... or Question 1, Question 2, etc.
DO NOT include subsections like (a), (b), (i), (ii) - only the MAIN question number.

Output JSON:
{
  "questions": [
    { "number": "1", "startPage": 0 },
    { "number": "2", "startPage": 2 },
    { "number": "3", "startPage": 5 }
  ]
}

RULES:
- startPage is 0-indexed (first page = 0)
- Only include MAIN question numbers (1, 2, 3... NOT 1a, 1b, 2(i))
- If Question 2 has parts (a), (b), (c), only list Question 2 once
- Skip formula sheets, cover pages, blank pages`;

    try {
        const response = await getClient().chat.completions.create({
            model: "gpt-4o",
            messages: [
                { role: "system", content: systemPrompt },
                {
                    role: "user",
                    content: [
                        { type: "text", text: `Scan these ${images.length} pages and identify where each MAIN question starts.` },
                        ...imageContent
                    ]
                }
            ],
            response_format: {
                type: "json_schema",
                json_schema: {
                    name: "question_structure",
                    schema: {
                        type: "object",
                        properties: {
                            questions: {
                                type: "array",
                                items: {
                                    type: "object",
                                    properties: {
                                        number: { type: "string" },
                                        startPage: { type: "integer" }
                                    },
                                    required: ["number", "startPage"]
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
        return parsed.questions || [];
    } catch (err) {
        console.error("[Assessment Import] Structure scan failed:", err.message);
        return [];
    }
}

/**
 * PASS 2: Extract a single question group with all its subsections
 */
async function extractQuestionGroup(group, markingImages, groupIndex, totalGroups) {
    // Combine question pages with all marking images (for rubric)
    const allImages = [...group.pages, ...markingImages];

    const imageContent = allImages.map(img => ({
        type: "image_url",
        image_url: { url: `data:image/png;base64,${img}`, detail: "high" }
    }));

    const systemPrompt = `You are extracting Question ${group.mainNumber} and ALL its parts from an exam.

TASK: Extract Question ${group.mainNumber} and all its subsections (a), (b), (c), (i), (ii) etc.
The marking rubric is also provided - extract criteria, sample answers, and acceptable answers.

Output JSON:
{
  "questions": [
    {
      "number": string (e.g., "${group.mainNumber}", "${group.mainNumber}(a)", "${group.mainNumber}(b)"),
      "type": "mcq" | "short" | "extended",
      "prompt": string (the question text),
      "maxPoints": number,
      "markingGuide": {
        "criteriaText": string (marking criteria from rubric),
        "sampleAnswer": string (model answer from rubric),
        "alsoAccept": string[] (alternative answers from rubric)
      },
      "choices": string[] (for MCQ only),
      "correctChoiceIndex": number | null (for MCQ: A=0, B=1, C=2, D=3)
    }
  ]
}

QUESTION NUMBERING:
- Main question only: "${group.mainNumber}"
- With parts: "${group.mainNumber}(a)", "${group.mainNumber}(b)", "${group.mainNumber}(a)(i)"
- Preserve EXACT structure from the exam paper

MARKING GUIDE:
- Look at the marking rubric pages for criteria and answers
- criteriaText: What earns marks (e.g., "1 mark for method, 1 mark for answer")
- sampleAnswer: The model answer if provided
- alsoAccept: Alternative acceptable answers`;

    try {
        const response = await getClient().chat.completions.create({
            model: "gpt-4o",
            messages: [
                { role: "system", content: systemPrompt },
                {
                    role: "user",
                    content: [
                        { type: "text", text: `Extract Question ${group.mainNumber} (pages ${group.pageRange}) with all subsections and rubric info.` },
                        ...imageContent
                    ]
                }
            ],
            response_format: {
                type: "json_schema",
                json_schema: {
                    name: "question_group",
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
        console.log(`[Assessment Import] Q${group.mainNumber}: ${parsed.questions?.length || 0} parts extracted`);

        // Normalize
        const questions = (parsed.questions || []).map(q => ({
            number: q.number || group.mainNumber,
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
        console.error(`[Assessment Import] Q${group.mainNumber} extraction failed:`, err.message);
        return { questions: [] };
    }
}

/**
 * Fallback: Process everything in a single request
 */
async function processSingleRequest(paperImages, markingImages, title, subject) {
    const allImages = [...paperImages, ...markingImages];
    const imageContent = allImages.map(img => ({
        type: "image_url",
        image_url: { url: `data:image/png;base64,${img}`, detail: "high" }
    }));

    const systemPrompt = `Extract all questions from this exam paper with their marking criteria.

Output JSON:
{
  "questions": [
    {
      "number": string (e.g., "1", "1(a)", "2(b)"),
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
}

RULES:
- Preserve exact question numbering (1, 1(a), 1(b), 2, etc.)
- Extract marking criteria from the rubric
- Skip formula sheets and cover pages`;

    try {
        const response = await getClient().chat.completions.create({
            model: "gpt-4o",
            messages: [
                { role: "system", content: systemPrompt },
                { role: "user", content: [{ type: "text", text: "Extract all questions with rubric info." }, ...imageContent] }
            ],
            response_format: {
                type: "json_schema",
                json_schema: {
                    name: "all_questions",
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

        return { title, subject, questions };
    } catch (err) {
        console.error("[Assessment Import] Single request failed:", err.message);
        return { title, subject, questions: [] };
    }
}

/**
 * Parse question number for sorting
 */
function parseQuestionNumber(num) {
    if (!num) return 9999;
    const match = num.match(/^(\d+)/);
    const mainNum = match ? parseInt(match[1]) : 9999;
    const subMatch = num.match(/\(([a-z])\)/i);
    const subOffset = subMatch ? (subMatch[1].toLowerCase().charCodeAt(0) - 96) * 0.01 : 0;
    const subSubMatch = num.match(/\(([ivx]+)\)/i);
    const subSubOffset = subSubMatch ? 0.001 : 0;
    return mainNum + subOffset + subSubOffset;
}
