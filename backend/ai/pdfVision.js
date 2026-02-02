// backend/ai/pdfVision.js
// Robust Parallel Smart Batching for PDF Assessment Import
import OpenAI from "openai";
import { pdf } from "pdf-to-img";


const MG_EXTRACT_CONCURRENCY = 2; // Marking extraction is heavier; keep lower



// Lazy-initialized OpenAI client
let client = null;
function getClient() {
    if (!client) {
        client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    }
    return client;
}

export const MAX_FILE_SIZE = 25 * 1024 * 1024;
const EXTRACTION_CONCURRENCY = 3; // Max simultaneous extraction requests

/**
 * Convert PDF buffer to base64 images
 * Uses scale 1.0 to minimize token usage
 */
async function pdfToImages(pdfBuffer, scale = 1.0) {
    const images = [];
    const document = await pdf(pdfBuffer, { scale });
    for await (const page of document) images.push(page.toString("base64"));
    return images;
}


/**
 * PASS 1: Extract "marking entries" from EACH marking guide page.
 * Output: Map(number -> { maxPoints, type, markingGuide })
 */
async function buildMarkingGuideMap(markingImages) {
    const results = await runWithConcurrency(
        markingImages.map((img, idx) => ({ image: img, pageNum: idx + 1 })),
        async ({ image, pageNum }) => {
            console.log(`[Marking Import] Processing marking page ${pageNum}/${markingImages.length}...`);
            return await extractMarkingFromPage(image, pageNum);
        },
        EXTRACTION_CONCURRENCY

    );

    const flat = results.flat();
    const map = new Map();

    for (const entry of flat) {
        const key = normalizeNumber(entry.number);
        if (!key) continue;

        // Keep the "best" one if duplicates appear (prefer the one with criteria text)
        if (!map.has(key)) {
            map.set(key, entry);
        } else {
            const prev = map.get(key);
            const prevScore =
                (prev?.markingGuide?.criteriaText ? 2 : 0) +
                (prev?.markingGuide?.sampleAnswer ? 1 : 0) +
                (Array.isArray(prev?.markingGuide?.alsoAccept) && prev.markingGuide.alsoAccept.length ? 1 : 0);

            const nextScore =
                (entry?.markingGuide?.criteriaText ? 2 : 0) +
                (entry?.markingGuide?.sampleAnswer ? 1 : 0) +
                (Array.isArray(entry?.markingGuide?.alsoAccept) && entry.markingGuide.alsoAccept.length ? 1 : 0);

            if (nextScore > prevScore) map.set(key, entry);
        }
    }

    return map;
}

/* Helper for extractMarkingFromPage */
function getStrictJsonFromBlocks(blocks) {
    const jsonBlock = blocks.find(b => b.type === "json");
    if (jsonBlock?.json) return jsonBlock.json;   // already parsed object
    return null; // don't attempt JSON.parse on output_text
}


/**
 * Marking page -> returns [{number, maxPoints, type, markingGuide}]
 */
async function extractMarkingFromPage(pageImage, pageNum) {
    const systemPrompt = `You are extracting MARKING GUIDE entries from page ${pageNum} of a marking guide PDF.

TASK:
- Identify any question numbers/subparts referenced on this page (e.g., "11", "11a", "14d").
- For each referenced question/subpart, extract:
  - maxPoints / marks (if stated)
  - marking criteria text (how marks are awarded)
  - sample answer / worked solution text (if present)
  - also-accept alternatives (if explicitly stated)

NUMBERING RULES:
- Output numbers like "11a" not "(a)" alone.
- Normalize "11(a)" -> "11a"
- If a page contains only general rubric for a whole section, output ONE entry:
  { number: "SECTION_GENERAL", ... } with that rubric in criteriaText.

Return ONLY JSON matching the schema.`;

    async function callOnce() {
        return await getClient().responses.create({
            model: "gpt-5",
            instructions: systemPrompt,
            input: [
                {
                    role: "user",
                    content: [
                        { type: "input_text", text: `Extract marking entries from page ${pageNum}. Return ONLY JSON.` },
                        { type: "input_image", image_url: `data:image/png;base64,${pageImage}` },
                    ],
                },
            ],
            max_output_tokens: 2500,
            text: {
                format: {
                    type: "json_schema",
                    name: "marking_entries",
                    schema: {
                        type: "object",
                        additionalProperties: false,
                        properties: {
                            entries: {
                                type: "array",
                                items: {
                                    type: "object",
                                    additionalProperties: false,
                                    properties: {
                                        number: { type: "string" },
                                        maxPoints: { type: ["number", "null"] },
                                        type: { type: ["string", "null"], enum: ["mcq", "short", "extended", null] },
                                        markingGuide: {
                                            type: "object",
                                            additionalProperties: false,
                                            properties: {
                                                criteriaText: { type: "string" },
                                                sampleAnswer: { type: "string" },
                                                alsoAccept: { type: "array", items: { type: "string" } },
                                            },
                                            required: ["criteriaText", "sampleAnswer", "alsoAccept"],
                                        },
                                    },
                                    required: ["number", "maxPoints", "type", "markingGuide"],
                                },
                            },
                        },
                        required: ["entries"],
                    },
                },
            },
        });
    }

    function normalizeEntries(parsed) {
        const entries = Array.isArray(parsed?.entries) ? parsed.entries : [];
        return entries.map((e) => ({
            number: String(e.number || "").trim(),
            maxPoints: Number.isFinite(Number(e.maxPoints)) ? Number(e.maxPoints) : undefined,
            type: ["mcq", "short", "extended"].includes(e.type) ? e.type : undefined,
            markingGuide: {
                criteriaText: e.markingGuide?.criteriaText || "",
                sampleAnswer: e.markingGuide?.sampleAnswer || "",
                alsoAccept: Array.isArray(e.markingGuide?.alsoAccept) ? e.markingGuide.alsoAccept : [],
            },
        }));
    }

    try {
        // Try once
        let response = await callOnce();
        let blocks = response.output?.flatMap((o) => o.content || []) || [];

        // Only accept structured JSON block (schema output)
        let parsed = blocks.find((b) => b.type === "json")?.json;

        if (!parsed) {
            // Optional: retry once (helps recover when model emits text instead of json block)
            console.warn(
                `[Marking Import] Page ${pageNum}: no json block returned. Block types: ${blocks.map(b => b.type).join(", ")}. Retrying once...`
            );

            response = await callOnce();
            blocks = response.output?.flatMap((o) => o.content || []) || [];
            parsed = blocks.find((b) => b.type === "json")?.json;
        }

        if (!parsed) {
            console.error(
                `[Marking Import] Page ${pageNum}: still no json block. Blocks:`,
                JSON.stringify(blocks, null, 2)
            );
            return [];
        }

        return normalizeEntries(parsed);
    } catch (err) {
        console.error(`[Marking Import] Failed to extract marking page ${pageNum}:`, err?.message || err);
        return [];
    }
}



function letterToChoiceIndex(letter) {
    const L = String(letter || "").trim().toUpperCase();
    if (L === "A") return 0;
    if (L === "B") return 1;
    if (L === "C") return 2;
    if (L === "D") return 3;
    return null;
}

// Extract a single MCQ answer letter from marking guide sampleAnswer text.
// Examples it handles: "B", "(B)", "Answer: B", "Option B", "B.", "B)"
function extractMcqAnswerLetter(text) {
    const s = String(text || "").trim();
    if (!s) return null;

    // If it's literally just a letter
    if (/^[ABCD]$/i.test(s)) return s.toUpperCase();

    // Common patterns
    const m =
        s.match(/\b(?:answer|ans)\s*[:\-]?\s*\(?([ABCD])\)?\b/i) ||
        s.match(/\boption\s*\(?([ABCD])\)?\b/i) ||
        s.match(/^\s*\(?\s*([ABCD])\s*\)?\s*[\.\):\-]?\s*$/i) ||
        s.match(/\b\(?([ABCD])\)?\b/i);

    return m ? m[1].toUpperCase() : null;
}


/**
 * Join paper questions with marking map.
 * - If marking exists for the question: attach it.
 * - If not: leave it blank (but do NOT overwrite paper-extracted fields).
 * - Optional: attach SECTION_GENERAL rubric to extended/short if question-specific missing.
 */
function attachMarkingToQuestions(questions, markingMap) {
    const sectionGeneral = markingMap.get("section_general");

    return (questions || []).map((q) => {
        const key = normalizeNumber(q.number);
        const m = markingMap.get(key);

        const merged = { ...q };

        // Ensure markingGuide exists
        merged.markingGuide = merged.markingGuide || {
            criteriaText: "",
            sampleAnswer: "",
            alsoAccept: [],
        };

        if (m) {
            if (Number.isFinite(m.maxPoints)) merged.maxPoints = m.maxPoints;
            if (m.type) merged.type = m.type;

            // Merge markingGuide text (prefer marking guide if it has content)
            if (m.markingGuide?.criteriaText) {
                merged.markingGuide.criteriaText =
                    m.markingGuide.criteriaText || merged.markingGuide.criteriaText || "";
            }
            if (m.markingGuide?.sampleAnswer) {
                merged.markingGuide.sampleAnswer =
                    m.markingGuide.sampleAnswer || merged.markingGuide.sampleAnswer || "";
            }

            const alsoA = new Set([
                ...(Array.isArray(merged.markingGuide.alsoAccept) ? merged.markingGuide.alsoAccept : []),
                ...(Array.isArray(m.markingGuide?.alsoAccept) ? m.markingGuide.alsoAccept : []),
            ]);
            merged.markingGuide.alsoAccept = Array.from(alsoA);

            // ✅ NEW: If MCQ marking only gives letter, infer correctChoiceIndex
            if (merged.type === "mcq" && (merged.correctChoiceIndex == null)) {
                const letter = extractMcqAnswerLetter(merged.markingGuide.sampleAnswer);
                const idx = letterToChoiceIndex(letter);

                // Only set if it looks valid AND we have choices (optional but safer)
                if (idx != null) {
                    merged.correctChoiceIndex = idx;
                }
            }
        } else if (sectionGeneral && !merged.markingGuide?.criteriaText) {
            // fallback: general rubric (common in English-style marking guides)
            merged.markingGuide.criteriaText = sectionGeneral.markingGuide?.criteriaText || "";
        }

        return merged;
    });
}

/**
 * Main Entry Point: Build Assessment from Images
 * Uses PAGE-BY-PAGE extraction for maximum accuracy
 */
// === Assessment Import: Build Assessment from Images (GPT-5 via Responses API) ===

export async function buildAssessmentFromImages(paperBuffer, markingBuffer, options = {}) {
    const { title = "Imported Exam", subject = "Unknown" } = options;

    validateFileSize(paperBuffer.length);
    if (markingBuffer) validateFileSize(markingBuffer.length);

    console.log("[Assessment Import] Converting PDFs to images.");
    const paperImages = await pdfToImages(paperBuffer, 1.0);

    let markingImages = [];
    if (markingBuffer) {
        markingImages = await pdfToImages(markingBuffer, 1.6);
    }

    console.log(
        `[Assessment Import] Paper: ${paperImages.length} pages, Marking: ${markingImages.length} pages`
    );

    // ✅ PASS 1: Build a marking map from the marking guide PDF (number -> markingGuide/maxPoints/type)
    let markingMap = new Map();
    if (markingImages.length > 0) {
        console.log("[Assessment Import] Building marking guide index (marking PDF pass)...");
        markingMap = await buildMarkingGuideMap(markingImages);
        console.log(`[Assessment Import] Marking guide entries indexed: ${markingMap.size}`);
    }

    console.log("[Assessment Import] Extracting questions from paper (paper PDF pass)...");

    // ✅ PASS 2: Extract questions from the paper PDF (paper only)
    const pageResults = await runWithConcurrency(
        paperImages.map((img, idx) => ({ image: img, pageNum: idx + 1 })),
        async ({ image, pageNum }) => {
            console.log(`[Assessment Import] Processing page ${pageNum}/${paperImages.length}.`);
            return await extractQuestionsFromPage(image, pageNum); // ✅ no markingImages here
        },
        EXTRACTION_CONCURRENCY


    );

    const allQuestions = pageResults.flat();
    console.log(`[Assessment Import] Raw extraction: ${allQuestions.length} question entries`);

    const deduped = deduplicateQuestions(allQuestions);
    console.log(`[Assessment Import] After deduplication: ${deduped.length} unique questions`);

    if (deduped.length === 0) {
        throw new Error(
            "Import produced 0 questions. Extraction likely failed (check logs above for OpenAI error) or the PDF pages contain no questions."
        );
    }

    // ✅ JOIN: Attach marking guide info by question number
    const merged = attachMarkingToQuestions(deduped, markingMap);

    // Sort naturally: 1, 1a, 1b, 2, 2a...
    merged.sort((a, b) => parseQuestionNumber(a.number) - parseQuestionNumber(b.number));

    // Sort naturally (1, 1a, 1b, 2, 2a, etc.)
    deduped.sort((a, b) => parseQuestionNumber(a.number) - parseQuestionNumber(b.number));


    console.log(`[Assessment Import] Final questions: ${merged.map(q => q.number).join(", ")}`);

    return { title, subject, questions: merged };
}


function tryParseJsonLoose(s) {
    if (!s) return null;
    const t = String(s).trim();

    // direct
    try { return JSON.parse(t); } catch { }

    // extract first {...last}
    const start = t.indexOf("{");
    const end = t.lastIndexOf("}");
    if (start >= 0 && end > start) {
        const slice = t.slice(start, end + 1);
        try { return JSON.parse(slice); } catch { }
    }
    return null;
}


/**
 * Extract questions from a single page (GPT-5, Responses API)
 */
async function extractQuestionsFromPage(pageImage, pageNum) {
    // Debug / cost-safe mode: only the page image
    // Once stable, you can add markingImages.slice(0, 1) back in selectively.
    const images = [pageImage];

    const systemPrompt = `You are extracting exam questions from page ${pageNum} of an exam paper.

TASK: Extract ALL questions and sub-parts visible on this page.

CRITICAL NUMBERING - READ CAREFULLY:
When the PDF shows:
  "Question 1" followed by "(a)" then "(b)" on separate lines
The output labels MUST be: "1a", "1b" (NOT just "a" or "b" or "1", "2")

ALWAYS combine the main question number with the subsection letter:
- PDF shows "Question 25" then "(a)" on next line → Output: "25a"
- PDF shows "Q1" then "a)" then "b)" → Output: "1a", "1b"
- PDF shows "1." then "a." then "b." → Output: "1a", "1b"

NEVER output standalone letters like "a", "b", "c" as question numbers.
NEVER output standalone numbers for subsections that should have letters.

TRACKING THE PARENT QUESTION:
- Remember the most recent main question number on the page
- If you see "(a)" or "a)" or "a." with no number, it belongs to that parent question
- Combine them: parent "25" + subsection "a" = output "25a"

QUESTION TYPE DETECTION:
- "mcq": Has options A, B, C, D. Extract choices array and correctChoiceIndex (0=A, 1=B, 2=C, 3=D)
- "short": 1-3 marks, brief answer required
- "extended": 4+ marks, detailed response/essay/proof

MARKING GUIDE:
- If marking scheme is visible in the provided image(s), extract criteria and points.

If this page has no questions (e.g., formula sheet, instructions), return {"questions": []}.

Output JSON:
{
  "questions": [
    {
      "number": "25a",
      "type": "short",
      "prompt": "Full question text",
      "maxPoints": 2,
      "markingGuide": {
        "criteriaText": "How to award marks",
        "sampleAnswer": "Model answer",
        "alsoAccept": []
      },
      "choices": [],
      "correctChoiceIndex": null
    }
  ]
}`;


    try {
        const response = await getClient().responses.create({
            model: "gpt-5",
            instructions: systemPrompt, // ✅ put system prompt here
            input: [
                {
                    role: "user",
                    content: [
                        { type: "input_text", text: `Extract all questions from page ${pageNum}. Return ONLY JSON.` },
                        ...images.map(img => ({
                            type: "input_image",
                            image_url: `data:image/png;base64,${img}`, // ✅ string
                            // detail: "auto", // optional if supported
                        }))
                    ]
                }
            ],
            max_output_tokens: 6000,
            text: {
                format: {
                    type: "json_schema",
                    additionalProperties: false,
                    name: "page_questions",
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
                                        number: { type: "string" },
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
                                    required: [
                                        "number",
                                        "type",
                                        "prompt",
                                        "maxPoints",
                                        "markingGuide",
                                        "choices",
                                        "correctChoiceIndex"
                                    ]
                                }
                            }
                        },
                        required: ["questions"]
                    }

                }
            }
        });

        const blocks = response.output?.flatMap(o => o.content || []) || [];

        // 1) Prefer structured JSON block
        let parsed = blocks.find(b => b.type === "json")?.json;

        // 2) Otherwise, parse output_text as JSON (even if it's not a json block)
        if (!parsed) {
            const text = blocks
                .filter(b => b.type === "output_text")
                .map(b => b.text)
                .join("");
            parsed = tryParseJsonLoose(text);
        }

        if (!parsed) {
            console.error("[Marking Import] Output blocks:", JSON.stringify(blocks, null, 2));
            throw new Error("No parseable JSON returned");
        }

        const entries = Array.isArray(parsed.entries) ? parsed.entries : [];


        return (parsed.questions || []).map(q => normalizeQuestion(q));

    } catch (err) {
        console.error(`[Assessment Import] Failed to extract page ${pageNum}:`);
        console.error("ERR message:", err?.message);
        console.error("ERR name:", err?.name);
        console.error("ERR stack:", err?.stack);

        // dump error object safely (shows hidden fields)
        try {
            console.error("ERR raw:", JSON.stringify(err, Object.getOwnPropertyNames(err), 2));
        } catch (e) {
            console.error("ERR raw stringify failed");
        }

        return [];
    }

}

/**
 * Deduplicate questions by number, keeping the most complete version
 */
function deduplicateQuestions(questions) {
    const map = new Map();

    for (const q of questions) {
        const key = String(q.number || "")
            .toLowerCase()
            .replace(/\s+/g, "");

        const existing = map.get(key);

        if (!existing) {
            map.set(key, q);
        } else {
            const existingScore =
                (existing.prompt?.length || 0) + (existing.markingGuide?.criteriaText?.length || 0);
            const newScore = (q.prompt?.length || 0) + (q.markingGuide?.criteriaText?.length || 0);

            if (newScore > existingScore) {
                map.set(key, q);
            }
        }
    }

    return Array.from(map.values());
}



/**
 * Helper: Run tasks with concurrency limit
 */
async function runWithConcurrency(items, taskFn, limit) {
    const results = [];
    const executing = new Set();

    for (const item of items) {
        const p = Promise.resolve().then(() => taskFn(item));
        results.push(p);

        executing.add(p);
        p.finally(() => executing.delete(p));

        if (executing.size >= limit) {
            await Promise.race(executing);
        }
    }

    return Promise.all(results);
}


function normalizeNumber(n) {
    return String(n || "")
        .trim()
        .replace(/\s+/g, "")
        .replace(/[()]/g, "")
        .toLowerCase(); // "11(a)" -> "11a"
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
    const match = String(num).match(/^(\d+)/);
    const mainNum = match ? parseInt(match[1]) : 9999;

    // Support both "11a" and "11(a)" styles
    const subMatch =
        String(num).match(/\(([a-z])\)/i) ||
        String(num).match(/^\d+\s*([a-z])$/i);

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
    const images = await pdfToImages(pdfBuffer, 1.0);
    if (images.length === 0) throw new Error("No pages found.");

    // Build question list with numbers/labels for the AI to match against
    const questionList = assessment.questions.map((q, idx) => ({
        number: q.number || q.label || String(idx + 1),
        label: q.label || `Question ${q.number || idx + 1}`,
        index: idx
    }));

    const questionNumbers = questionList.map(q => q.number).join(", ");

    const imageContent = images.slice(0, 15).map(img => ({
        type: "image_url",
        image_url: { url: `data:image/png;base64,${img}`, detail: "high" }
    }));

    const systemPrompt = `You are extracting student answers from an exam paper.

QUESTIONS TO FIND (by number/label):
${questionNumbers}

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
  • If the student left a question blank or unanswered, use empty string ""

QUESTION MATCHING:
- Match answers to questions by their NUMBER or LABEL on the student's paper
- Question numbers may appear as: "1", "1a", "1(a)", "Q1", "Question 1", etc.
- Subsections like (a), (b), (c) belong to their parent question: "25" + "(a)" = "25a"
- If a student skips a question (no answer written), return empty string for that question
- Only return answers for questions in the provided list

OUTPUT: Return one answer object per question, matching by questionNumber.`;

    const response = await getClient().chat.completions.create({
        model: "gpt-4o",
        messages: [
            { role: "system", content: systemPrompt },
            {
                role: "user", content: [
                    { type: "text", text: `Extract student answers for questions: ${questionNumbers}. Match each answer to its question number.` },
                    ...imageContent
                ]
            }
        ],
        response_format: {
            type: "json_schema",
            json_schema: {
                name: "student_answers",
                schema: {
                    type: "object",
                    properties: {
                        answers: {
                            type: "array",
                            items: {
                                type: "object",
                                properties: {
                                    questionNumber: { type: "string" },
                                    answerText: { type: "string" }
                                },
                                required: ["questionNumber", "answerText"]
                            }
                        }
                    },
                    required: ["answers"]
                }
            }
        },
        temperature: 0
    });

    const parsed = JSON.parse(response.choices[0].message.content);
    const extractedAnswers = parsed.answers || [];

    // Build answersByNumber map for flexible matching
    const answersByNumber = {};
    for (const ans of extractedAnswers) {
        const key = normalizeNumber(ans.questionNumber);
        answersByNumber[key] = ans.answerText || "";
    }

    // Also build positional array for backwards compatibility
    const positionalAnswers = questionList.map(q => {
        const key = normalizeNumber(q.number);
        return answersByNumber[key] || "";
    });

    console.log(`[StudentAnswers] Extracted ${extractedAnswers.length} answers, matched to ${Object.keys(answersByNumber).length} questions`);

    return {
        answers: positionalAnswers,           // backwards compat: array by index
        answersByNumber: answersByNumber,     // new: map by question number
        pageCount: images.length,
        anyFilled: positionalAnswers.some(a => a && a.trim())
    };
}