// backend/ai/pdfTextParser.js
// Text-based PDF parsing with chunking for large files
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

// Configuration
const MAX_TOKENS_PER_CHUNK = 6000; // Leave room for output
const MIN_TEXT_THRESHOLD = 100;   // If less chars, assume scanned PDF

/**
 * Extract text from PDF buffer using pdf-parse
 * @param {Buffer} pdfBuffer - PDF file as buffer
 * @returns {Promise<string>} - Extracted text
 */
async function extractPdfText(pdfBuffer) {
    try {
        const data = await pdfParse(pdfBuffer);
        return data.text || "";
    } catch (err) {
        console.error("[PDF Parser] Text extraction failed:", err.message);
        return "";
    }
}

/**
 * Detect if PDF is likely scanned (image-only) based on text content
 * @param {string} text - Extracted text
 * @returns {boolean}
 */
function isLikelyScannedPdf(text) {
    const cleanedText = text.replace(/\s+/g, " ").trim();
    return cleanedText.length < MIN_TEXT_THRESHOLD;
}

/**
 * Split text into chunks based on main question boundaries
 * Tries to find patterns like "Question 1", "Q1", "1.", etc.
 * @param {string} paperText - Exam paper text
 * @param {string} markingText - Marking guidelines text
 * @returns {Array<{paperChunk: string, markingChunk: string, questions: string[]}>}
 */
function splitIntoQuestionChunks(paperText, markingText) {
    // Patterns for main question detection
    const questionPatterns = [
        /(?:^|\n)\s*(?:Question\s+)?(\d+)\s*[.:)]\s*/gi,
        /(?:^|\n)\s*Q(\d+)\s*[.:)]\s*/gi,
        /(?:^|\n)\s*(\d+)\s*\.\s+/g,
    ];

    // Find all question start positions
    const questionStarts = [];
    for (const pattern of questionPatterns) {
        let match;
        while ((match = pattern.exec(paperText)) !== null) {
            const qNum = parseInt(match[1]);
            if (qNum > 0 && qNum <= 100) { // Reasonable question numbers
                questionStarts.push({
                    number: qNum,
                    index: match.index,
                    text: match[0]
                });
            }
        }
    }

    // Sort by position and dedupe
    questionStarts.sort((a, b) => a.index - b.index);
    const uniqueStarts = [];
    let lastNum = -1;
    for (const qs of questionStarts) {
        if (qs.number !== lastNum) {
            uniqueStarts.push(qs);
            lastNum = qs.number;
        }
    }

    // If no questions found, return as single chunk
    if (uniqueStarts.length === 0) {
        return [{
            paperChunk: paperText,
            markingChunk: markingText,
            questionNumbers: ["all"]
        }];
    }

    // Group questions into chunks (approximately MAX_TOKENS_PER_CHUNK chars each)
    // Rough estimate: 1 token ≈ 4 chars
    const maxCharsPerChunk = MAX_TOKENS_PER_CHUNK * 4;
    const chunks = [];
    let currentChunkStart = 0;
    let currentQuestions = [];

    for (let i = 0; i < uniqueStarts.length; i++) {
        const current = uniqueStarts[i];
        const nextIndex = i + 1 < uniqueStarts.length
            ? uniqueStarts[i + 1].index
            : paperText.length;

        const chunkLength = nextIndex - currentChunkStart;

        // If adding this question makes chunk too large, finalize previous chunk
        if (chunkLength > maxCharsPerChunk && currentQuestions.length > 0) {
            const chunkText = paperText.slice(currentChunkStart, current.index);
            const markingChunk = extractMarkingForQuestions(markingText, currentQuestions);

            chunks.push({
                paperChunk: chunkText,
                markingChunk,
                questionNumbers: [...currentQuestions]
            });

            currentChunkStart = current.index;
            currentQuestions = [];
        }

        currentQuestions.push(String(current.number));
    }

    // Add final chunk
    if (currentChunkStart < paperText.length) {
        const chunkText = paperText.slice(currentChunkStart);
        const markingChunk = extractMarkingForQuestions(markingText, currentQuestions);

        chunks.push({
            paperChunk: chunkText,
            markingChunk,
            questionNumbers: currentQuestions.length > 0 ? currentQuestions : ["remaining"]
        });
    }

    return chunks;
}

/**
 * Extract marking guidelines relevant to specific questions
 * @param {string} markingText - Full marking text
 * @param {string[]} questionNumbers - Question numbers to extract for
 * @returns {string}
 */
function extractMarkingForQuestions(markingText, questionNumbers) {
    if (!markingText || questionNumbers.length === 0) return markingText;

    // For now, return full marking text - AI will filter
    // Future: implement smarter extraction based on question numbers
    return markingText;
}

/**
 * Parse questions from a text chunk using GPT
 * @param {string} paperChunk - Paper text chunk
 * @param {string} markingChunk - Marking guidelines chunk
 * @param {string[]} expectedQuestions - Expected question numbers
 * @returns {Promise<Array>} - Parsed questions
 */
async function parseQuestionChunk(paperChunk, markingChunk, expectedQuestions) {
    const systemPrompt = `You are converting an exam paper into structured JSON for an auto-marking system.

CRITICAL RULES:
1. PRESERVE EXACT QUESTION NUMBERS from the original paper (e.g., "29(a)", "29(b)", NOT "1", "2")
2. SEPARATE SUBSECTIONS into individual questions:
   - "Question 29" with parts (a) and (b) → TWO entries: "29(a)" and "29(b)"
   - "Question 1(i)" and "1(ii)" → TWO entries: "1(i)" and "1(ii)"
3. For EACH question, extract the SPECIFIC rubric/marking criteria from the marking guidelines
4. If NO rubric exists for a question, create reasonable grading criteria based on question type:
   - MCQ: "Award 1 mark for correct answer: [A/B/C/D]"
   - Short: List expected keywords or concepts
   - Extended: Structure, evidence, comprehensiveness criteria

QUESTION TYPES:
- "mcq": Multiple choice with distinct options (A, B, C, D)
- "short": 1-2 sentence answers, typically 1-3 marks
- "extended": Long responses, essays, calculations, typically 4+ marks

OUTPUT JSON FORMAT:
{
  "questions": [
    {
      "label": "29(a)",
      "type": "short" | "mcq" | "extended",
      "prompt": "Full question text including any context",
      "maxPoints": number,
      "markingGuide": {
        "criteriaText": "Specific marking criteria for THIS question only",
        "sampleAnswer": "Model answer if provided in marking guide",
        "alsoAccept": ["Alternative acceptable answer 1", "Alternative 2"]
      },
      "choices": ["A. ...", "B. ...", "C. ...", "D. ..."],
      "correctChoiceIndex": 0
    }
  ]
}

IMPORTANT:
- "choices" and "correctChoiceIndex" only for MCQ type
- "criteriaText" should be DETAILED and SPECIFIC to the question
- If marking guidelines give points breakdown, include it in criteriaText`;

    const userPrompt = `Extract all questions from this exam paper section.
Expected question numbers: ${expectedQuestions.join(", ")}

=== EXAM PAPER TEXT ===
${paperChunk}

=== MARKING GUIDELINES ===
${markingChunk || "(No marking guidelines provided - generate reasonable grading criteria)"}`;

    try {
        const response = await getClient().chat.completions.create({
            model: "gpt-4o-mini",
            temperature: 0,
            messages: [
                { role: "system", content: systemPrompt },
                { role: "user", content: userPrompt }
            ],
            response_format: {
                type: "json_schema",
                json_schema: {
                    name: "question_extraction",
                    schema: {
                        type: "object",
                        additionalProperties: false,
                        properties: {
                            questions: {
                                type: "array",
                                items: {
                                    type: "object",
                                    additionalProperties: false,
                                    properties: {
                                        label: { type: "string" },
                                        type: { type: "string", enum: ["mcq", "short", "extended"] },
                                        prompt: { type: "string" },
                                        maxPoints: { type: "number" },
                                        markingGuide: {
                                            type: "object",
                                            additionalProperties: false,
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
                                    required: ["label", "type", "prompt", "maxPoints", "markingGuide", "choices", "correctChoiceIndex"]
                                }
                            }
                        },
                        required: ["questions"]
                    }
                }
            }
        });

        const parsed = JSON.parse(response.choices[0].message.content);
        return (parsed.questions || []).map(normalizeQuestion);
    } catch (err) {
        console.error("[PDF Parser] Failed to parse chunk:", err.message);
        return [];
    }
}

/**
 * Normalize question data
 */
function normalizeQuestion(q) {
    const mg = q.markingGuide || {};

    return {
        label: String(q.label || "").trim(),
        type: ["mcq", "short", "extended"].includes(q.type) ? q.type : "short",
        prompt: String(q.prompt || "").trim(),
        maxPoints: Number.isFinite(Number(q.maxPoints)) ? Number(q.maxPoints) : 1,
        markingGuide: {
            criteriaText: String(mg.criteriaText || ""),
            sampleAnswer: String(mg.sampleAnswer || ""),
            alsoAccept: Array.isArray(mg.alsoAccept) ? mg.alsoAccept.map(String) : []
        },
        choices: Array.isArray(q.choices) ? q.choices.map(String) : [],
        correctChoiceIndex: q.correctChoiceIndex ?? null
    };
}

/**
 * Sort questions naturally (1, 2, 3... 10, 11... with subsections)
 */
function sortQuestionsNaturally(questions) {
    return questions.sort((a, b) => {
        const parseLabel = (label) => {
            const match = label.match(/^(\d+)(?:\s*[(.])?\s*([a-z])?(?:\s*[(.])?\s*([ivxlcdm]+)?/i);
            if (!match) return [9999, 0, 0];

            const main = parseInt(match[1]) || 9999;
            const sub = match[2] ? match[2].toLowerCase().charCodeAt(0) - 96 : 0;
            const roman = match[3] ? romanToInt(match[3]) : 0;

            return [main, sub, roman];
        };

        const [aMain, aSub, aRoman] = parseLabel(a.label);
        const [bMain, bSub, bRoman] = parseLabel(b.label);

        if (aMain !== bMain) return aMain - bMain;
        if (aSub !== bSub) return aSub - bSub;
        return aRoman - bRoman;
    });
}

/**
 * Convert Roman numerals to integers
 */
function romanToInt(str) {
    const romanMap = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 };
    let result = 0;
    const s = str.toLowerCase();

    for (let i = 0; i < s.length; i++) {
        const current = romanMap[s[i]] || 0;
        const next = romanMap[s[i + 1]] || 0;

        if (current < next) {
            result -= current;
        } else {
            result += current;
        }
    }

    return result;
}

/**
 * Main entry point: Build assessment from PDF buffers using text extraction
 * Falls back to vision-based parsing if text extraction fails
 * 
 * @param {Buffer} paperBuffer - Exam paper PDF buffer
 * @param {Buffer|null} markingBuffer - Marking guidelines PDF buffer (optional)
 * @param {Object} options - { title, subject }
 * @returns {Promise<{title: string, subject: string, questions: Array}>}
 */
export async function buildAssessmentSmart(paperBuffer, markingBuffer, options = {}) {
    const { title = "Imported Exam", subject = "Unknown" } = options;

    console.log("[Assessment Import] Extracting text from PDFs...");

    // Extract text from PDFs
    const paperText = await extractPdfText(paperBuffer);
    let markingText = "";
    if (markingBuffer) {
        markingText = await extractPdfText(markingBuffer);
    }

    console.log(`[Assessment Import] Paper: ${paperText.length} chars, Marking: ${markingText.length} chars`);

    // Check if PDF is likely scanned (image-only)
    if (isLikelyScannedPdf(paperText)) {
        console.log("[Assessment Import] PDF appears to be scanned/image-only. Falling back to vision...");

        // Dynamic import to avoid circular dependency
        const { buildAssessmentFromImages } = await import("./pdfVision.js");
        return buildAssessmentFromImages(paperBuffer, markingBuffer, options);
    }

    console.log("[Assessment Import] Using text-based chunked parsing");

    // Split into chunks
    const chunks = splitIntoQuestionChunks(paperText, markingText);
    console.log(`[Assessment Import] Processing ${chunks.length} question chunks...`);

    // Process chunks (can be parallelized with concurrency limit)
    const allQuestions = [];
    for (let i = 0; i < chunks.length; i++) {
        const chunk = chunks[i];
        console.log(`[Assessment Import] Chunk ${i + 1}/${chunks.length}: Questions ${chunk.questionNumbers.join(", ")}`);

        const questions = await parseQuestionChunk(
            chunk.paperChunk,
            chunk.markingChunk,
            chunk.questionNumbers
        );

        allQuestions.push(...questions);
    }

    // Sort questions naturally
    const sortedQuestions = sortQuestionsNaturally(allQuestions);

    console.log(`[Assessment Import] Merged ${sortedQuestions.length} total questions`);

    return {
        title,
        subject,
        questions: sortedQuestions
    };
}

// Export for testing
export { extractPdfText, isLikelyScannedPdf, splitIntoQuestionChunks };
