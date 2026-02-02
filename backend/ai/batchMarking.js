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
 * Normalize question number for matching (e.g., "11(a)" -> "11a")
 */
function normalizeNumber(n) {
    return String(n || "")
        .trim()
        .replace(/\s+/g, "")
        .replace(/[()]/g, "")
        .toLowerCase();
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

    // Build question list with numbers/labels for matching
    const questionList = assessment.questions.map((q, idx) => ({
        number: q.number || q.label || String(idx + 1),
        label: q.label || `Question ${q.number || idx + 1}`,
        prompt: q.prompt,
        maxPoints: q.maxPoints,
        index: idx
    }));

    const questionNumbers = questionList.map(q => q.number).join(", ");
    const questionDetails = questionList
        .map((q) => `${q.number}: ${q.prompt?.substring(0, 100)}... (Max: ${q.maxPoints} marks)`)
        .join("\n");

    const systemPrompt = `You are an expert teacher's assistant specialized in handwriting recognition and student identification.

TASK:
1. Identify the student from the name or ID written on the paper (usually on the first page).
2. Cross-reference the identified name/ID with the provided student list.
3. Extract student answers for each specified question. Answers may span across multiple pages.

STUDENT LIST:
${studentListText}

QUESTIONS TO EXTRACT (by number):
${questionDetails}

ANSWER EXTRACTION RULES:
- Papers may contain TYPED or HANDWRITTEN answers, or a mix of both
- For HANDWRITTEN text:
  • Read carefully, using context clues for unclear letters
  • If a word is ambiguous, choose the most logical interpretation
  • Preserve mathematical notation, symbols, and formulas as accurately as possible
  • Never skip content because handwriting is messy - always attempt transcription
  • For math: use standard notation like x^2, sqrt(x), fractions as a/b
- For TYPED text:
  • Extract exactly as written
- For BOTH types:
  • Preserve line breaks where they indicate separate points or steps
  • Capture any diagrams/drawings as "[DIAGRAM: brief description]"
  • Include crossed-out text as "[CROSSED OUT: text]" if still legible
  • If a question is left blank or unanswered, use empty string ""

QUESTION MATCHING:
- Match answers to questions by their NUMBER or LABEL on the student's paper
- Question numbers may appear as: "1", "1a", "1(a)", "Q1", "Question 1", etc.
- Subsections like (a), (b), (c) belong to their parent question: "25" + "(a)" = "25a"
- If a student skips a question, return empty string for that question
- Only return answers for questions in the provided list: ${questionNumbers}

STUDENT IDENTIFICATION:
- Look for name/ID on the first page (coversheet, header, or top of page)
- If you can't find a convincing match in the student list, set db_id to null but still provide nameOnPaper
- Use only the provided student list. Do not invent students.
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

    // Limit to first 15 pages to avoid token limits
    const limitedImages = images.slice(0, 15);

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
                        text: `Please identify the student and extract answers for questions: ${questionNumbers}. Match each answer to its question number.`,
                    },
                    ...limitedImages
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
                                    questionNumber: { type: "string" },
                                    extractedText: { type: "string" }
                                },
                                required: ["questionNumber", "extractedText"],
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
        const parsed = JSON.parse(content);

        // Build answersByNumber map for flexible matching
        const answersByNumber = {};
        for (const ans of (parsed.answers || [])) {
            const key = normalizeNumber(ans.questionNumber);
            answersByNumber[key] = ans.extractedText || "";
        }

        // Also build questionIndex-based array for backwards compatibility
        const indexedAnswers = questionList.map(q => {
            const key = normalizeNumber(q.number);
            return {
                questionIndex: q.index,
                questionNumber: q.number,
                extractedText: answersByNumber[key] || ""
            };
        });

        console.log(`[BatchMarking] Identified: ${parsed.identifiedStudent?.nameOnPaper}, extracted ${Object.keys(answersByNumber).length} answers`);

        return {
            identifiedStudent: parsed.identifiedStudent,
            answers: indexedAnswers,
            answersByNumber: answersByNumber
        };
    } catch (err) {
        console.error("Failed to parse AI response:", content);
        return {
            identifiedStudent: { db_id: null, nameOnPaper: "Unknown (Error Reading)", matchConfidence: 0 },
            answers: assessment.questions.map((q, i) => ({
                questionIndex: i,
                questionNumber: q.number || String(i + 1),
                extractedText: ""
            })),
            answersByNumber: {}
        };
    }
}
