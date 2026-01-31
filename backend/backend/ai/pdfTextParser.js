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

STEP 1: IDENTIFY MAIN QUESTIONS
Look for patterns like:
- "Question 25 (6 marks)" → Main question 25
- "Question 26" → Main question 26
- "Q25" or "25." → Main question 25

STEP 2: FIND SUBSECTIONS UNDER EACH MAIN QUESTION
After finding a main question, look for ALL subsections BEFORE the next main question:
- (a), (b), (c), (d)... → Subsections
- (i), (ii), (iii)... → Sub-subsections
- Part a, Part b... → Subsections

STEP 3: CONSTRUCT LABELS
CRITICAL: Each subsection's label MUST include the parent question number!
- "Question 25" with "(a)" → label: "25(a)"
- "Question 25" with "(b)" → label: "25(b)"  
- "Question 26" with "(a)(i)" → label: "26(a)(i)"
- "Question 27" (no subsections) → label: "27"

WRONG: Numbering subsections as "1", "2", "3"... or "(a)", "(b)"... without the parent number
CORRECT: "25(a)", "25(b)", "26(a)", "26(b)", "27"

EXAMPLE INPUT:
"""
Question 25 (6 marks)
(a) Show that d/dx(sin x - x cos x) = x sin x.  [2 marks]
(b) Hence, find the value of ∫ x sin x dx.  [2 marks]
Question 26 (4 marks)
(a) Find the derivative of f(x).  [2 marks]
(b) Solve for x.  [2 marks]
"""

CORRECT OUTPUT:
- label: "25(a)", prompt: "Show that d/dx(sin x - x cos x) = x sin x.", maxPoints: 2
- label: "25(b)", prompt: "Hence, find the value of ∫ x sin x dx.", maxPoints: 2
- label: "26(a)", prompt: "Find the derivative of f(x).", maxPoints: 2
- label: "26(b)", prompt: "Solve for x.", maxPoints: 2

QUESTION TYPES:
- "mcq": Multiple choice with options A, B, C, D
- "short": 1-3 marks, short answers
- "extended": 4+ marks, long responses, essays, multi-step calculations

MARKING GUIDE:
- Extract specific criteria from marking guidelines for EACH question
- If no rubric provided, generate reasonable grading criteria

OUTPUT JSON FORMAT:
{
  "questions": [
    {
      "label": "25(a)",
      "type": "short",
      "prompt": "Full question text",
      "maxPoints": 2,
      "markingGuide": {
        "criteriaText": "Specific marking criteria",
        "sampleAnswer": "Model answer if available",
        "alsoAccept": ["Alternative answers"]
      },
      "choices": [],
      "correctChoiceIndex": null
    }
  ]
}`;

    const userPrompt = `Extract all questions from this exam paper section.
Expected main question numbers in this section: ${expectedQuestions.join(", ")}

REMEMBER: 
- If you see "(a)" or "(b)" after "Question 25", the labels should be "25(a)" and "25(b)"
- Do NOT use sequential numbers like "1", "2", "3" for subsections
- Do NOT drop the parent question number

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
 * Main entry point: Build assessment from PDF buffers using GPT-4o Vision
 * Vision-first approach for maximum accuracy with math, diagrams, and complex layouts
 * 
 * @param {Buffer} paperBuffer - Exam paper PDF buffer
 * @param {Buffer|null} markingBuffer - Marking guidelines PDF buffer (optional)
 * @param {Object} options - { title, subject }
 * @returns {Promise<{title: string, subject: string, questions: Array}>}
 */
export async function buildAssessmentSmart(paperBuffer, markingBuffer, options = {}) {
    console.log("[Assessment Import] Using Vision-First Import (GPT-4o)");

    // Use vision-based processing for maximum accuracy
    // pdfVision.js already handles:
    // - Chunked page processing (batches of 4 pages for structure scan)
    // - Parallel extraction with concurrency limit of 3
    // - Proper question numbering (1, 1a, 1b, 2, 2a, etc.)
    const { buildAssessmentFromImages } = await import("./pdfVision.js");
    return buildAssessmentFromImages(paperBuffer, markingBuffer, options);
}

// Export for testing
export { extractPdfText, isLikelyScannedPdf, splitIntoQuestionChunks };
