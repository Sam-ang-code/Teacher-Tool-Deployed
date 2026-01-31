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

/**
 * Process a student paper (image or PDF).
 * 
 * @param {Buffer} fileBuffer - The paper image or PDF data.
 * @param {Object} assessment - Assessment object with questions and rubrics.
 * @param {Array} students - List of students in the classroom for fuzzy matching.
 * @param {string} fileType - MIME type of the file.
 * @returns {Promise<Object>} - Identified student and extracted answers.
 */
export async function identifyAndExtract(fileBuffer, assessment, students, fileType = "image/jpeg") {
    const studentListText = students
        .map((s) => `- Name: ${s.name}, ID: ${s.studentId}, DB_ID: ${s._id}`)
        .join("\n");

    const questionPrompts = assessment.questions
        .map((q, i) => `Q${i + 1}: ${q.prompt} (Max Marks: ${q.maxPoints})`)
        .join("\n");

    const systemPrompt = `
You are an expert teacher's assistant specialized in handwriting recognition and student identification.

TASK:
1. Identify the student from the name or ID written on the paper (usually on the first page).
2. Cross-reference the identified name/ID with the provided student list.
3. Extract student answers for each specified question. Answers may span across multiple pages.

STUDENT LIST:
${studentListText}

QUESTIONS TO EXTRACT:
${questionPrompts}

RULES:
- Handle handwriting carefully: transcribe as accurately as possible, even if messy. Use context clues for difficult words.
- If you can't find a convincing match in the student list, set db_id to null but still provide nameOnPaper.
- For answers, transcribe the student's handwriting as accurately as possible.
- If a question is left blank, use an empty string for extractedText.
- Use only the provided student list. Do not invent students.
- NEVER return an error or skip a student if their handwriting is messy; do your absolute best to transcribe.
`;

    let images = [];

    if (fileType === "application/pdf") {
        try {
            const document = await pdf(fileBuffer);
            for await (const page of document) {
                images.push({
                    type: "image_url",
                    image_url: {
                        url: `data:image/png;base64,${page.toString("base64")}`,
                    },
                });
            }
        } catch (pdfErr) {
            console.error("Error converting PDF to images:", pdfErr);
            throw new Error("Failed to process PDF file. Ensure it is not password protected.");
        }
    } else {
        // Assume single image
        images.push({
            type: "image_url",
            image_url: {
                url: `data:${fileType};base64,${fileBuffer.toString("base64")}`,
            },
        });
    }

    if (images.length === 0) {
        throw new Error("No pages or images found in the uploaded file.");
    }

    const response = await getClient().chat.completions.create({
        model: "gpt-4o",
        messages: [
            {
                role: "system",
                content: systemPrompt,
            },
            {
                role: "user",
                content: [
                    {
                        type: "text",
                        text: "Please identify the student (likely on page 1) and extract the answers from these pages. Ensure handwriting is read as accurately as possible.",
                    },
                    ...images
                ],
            },
        ],
        response_format: {
            type: "json_schema",
            json_schema: {
                name: "extraction_result",
                schema: {
                    type: "object",
                    properties: {
                        identifiedStudent: {
                            type: "object",
                            properties: {
                                db_id: { type: ["string", "null"] },
                                nameOnPaper: { type: "string" },
                                matchConfidence: { type: "number" }
                            },
                            required: ["db_id", "nameOnPaper", "matchConfidence"],
                            additionalProperties: false
                        },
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
                    required: ["identifiedStudent", "answers"],
                    additionalProperties: false
                }
            }
        },
        temperature: 0,
    });

    const content = response.choices[0].message.content;
    try {
        return JSON.parse(content);
    } catch (err) {
        console.error("Failed to parse AI response:", content);
        return {
            identifiedStudent: { db_id: null, nameOnPaper: "Unknown (Error Reading)", matchConfidence: 0 },
            answers: assessment.questions.map((_, i) => ({ questionIndex: i, extractedText: "" }))
        };
    }
}
