/**
 * Regex + state-machine parser for exam papers (HSC-style)
 *
 * Responsibilities:
 * - Detect Section I MCQs (1..10) even without "Question" keyword
 * - Detect main questions (Question 11, Question 14, etc.)
 * - Detect subquestions (a), (b), (i), (ii)
 * - Handle "Question X (continued)"
 * - Extract marks when present (carefully)
 * - Build a deterministic question skeleton
 *
 * NO AI. NO GUESSING. NO RUBRIC.
 */

/* =======================
   REGEX DEFINITIONS
   ======================= */

// "Question 14 (6 marks)"
const QUESTION_HEADER =
    /^Question\s+(\d+)(?:\s*\((\d+)\s*marks?\))?/i;

// "Question 14 (continued)"
const CONTINUED =
    /^Question\s+(\d+)\s+\(continued\)/i;

// "(a) ...", "(i) ..."
const SUBQUESTION_WITH_OPTIONAL_MARKS =
    /^\(([a-z]|[ivxlcdm]+)\)\s*(.*?)(?:\s*\((\d+)\s*marks?\))?\s*$/i;

// Standalone marks line: "2"
const STANDALONE_MARK =
    /^\s*(\d+)\s*$/;

// Section markers
const SECTION_I =
    /^Section\s+I\b/i;
const SECTION_II =
    /^Section\s+II\b/i;
const SECTION_III =
    /^Section\s+III\b/i;

// Section I MCQ question start: "1 ...."
const SECTION_I_QSTART =
    /^(\d{1,2})\s+(.*)$/;

// Lines we never want as content
const JUNK_LINE =
    /^(Office Use Only|Do NOT write|Page \d+|©|Please turn over|Blank Page|This page is intentionally blank)/i;


/* =======================
   MAIN PARSER
   ======================= */

export function parseExamQuestions(rawText) {
    if (!rawText || typeof rawText !== "string") {
        return [];
    }

    const lines = rawText
        .split("\n")
        .map(l => l.trim())
        .filter(Boolean);

    const questionTree = [];

    // section state: "I" = MCQ, "II" = short/extended, "III" = etc
    let section = null;

    let currentQuestion = null; // parent question object
    let currentSub = null;      // current sub question object
    let lastStructuralEvent = null; // "questionStart" | "subStart" | null

    for (const line of lines) {
        // Skip junk / boilerplate early
        if (JUNK_LINE.test(line)) continue;

        // Skip dotted answer lines like "..............."
        if (isDotFillLine(line)) continue;

        // Detect sections
        if (SECTION_I.test(line)) {
            section = "I";
            currentQuestion = null;
            currentSub = null;
            lastStructuralEvent = null;
            continue;
        }
        if (SECTION_II.test(line)) {
            section = "II";
            currentQuestion = null;
            currentSub = null;
            lastStructuralEvent = null;
            continue;
        }
        if (SECTION_III.test(line)) {
            section = "III";
            currentQuestion = null;
            currentSub = null;
            lastStructuralEvent = null;
            continue;
        }

        /* =========================
           SECTION I (MCQ): Q1..Q10
           =========================
           In HSC exams, these are usually "1 ...", not "Question 1".
        */
        if (section === "I") {
            // If the paper *does* include "Question 1" headings in Section I, accept them too
            const qh = line.match(QUESTION_HEADER);
            if (qh) {
                currentQuestion = {
                    number: qh[1],
                    label: `Question ${qh[1]}`,
                    prompt: "",
                    maxPoints: qh[2] ? Number(qh[2]) : 1,
                    subs: [],
                    structureSource: "regex",
                    confidence: 0.97,
                };
                questionTree.push(currentQuestion);
                currentSub = null;
                lastStructuralEvent = "questionStart";
                continue;
            }

            // Standard Section I start: "1 The ...", "2 The ..."
            const s1 = line.match(SECTION_I_QSTART);
            if (s1) {
                const qNum = Number(s1[1]);

                // HSC MCQ is typically 1..10; allow up to 20 to be safe
                if (Number.isFinite(qNum) && qNum >= 1 && qNum <= 20) {
                    currentQuestion = {
                        number: String(qNum),
                        label: `Question ${qNum}`,
                        prompt: (s1[2] || "").trim(),
                        maxPoints: 1,
                        subs: [],
                        structureSource: "regex",
                        confidence: 0.97,
                    };
                    questionTree.push(currentQuestion);
                    currentSub = null;
                    lastStructuralEvent = "questionStart";
                    continue;
                }
            }

            // In Section I, DO NOT treat standalone digits as marks
            // because tables/diagrams frequently contain lone numbers.
            if (currentQuestion) {
                currentQuestion.prompt += (currentQuestion.prompt ? " " : "") + line;
            }
            continue;
        }

        /* =========================
           SECTION II/III: "Question 11..."
           ========================= */

        /* ---------- CONTINUED PAGE ---------- */
        const continuedMatch = line.match(CONTINUED);
        if (
            continuedMatch &&
            currentQuestion &&
            continuedMatch[1] === currentQuestion.number
        ) {
            currentSub = null;
            lastStructuralEvent = null;
            continue;
        }

        /* ---------- MAIN QUESTION ---------- */
        const questionMatch = line.match(QUESTION_HEADER);
        if (questionMatch) {
            currentQuestion = {
                number: questionMatch[1],
                label: `Question ${questionMatch[1]}`,
                prompt: "",
                maxPoints: questionMatch[2] ? Number(questionMatch[2]) : null,
                subs: [],
                structureSource: "regex",
                confidence: 0.97,
            };

            questionTree.push(currentQuestion);
            currentSub = null;
            lastStructuralEvent = "questionStart";
            continue;
        }

        /* ---------- SUBQUESTION ---------- */
        const subMatch = line.match(SUBQUESTION_WITH_OPTIONAL_MARKS);
        if (subMatch && currentQuestion) {
            const subId = String(subMatch[1]).toLowerCase();
            const body = (subMatch[2] || "").trim();
            const inlineMarks = subMatch[3] ? Number(subMatch[3]) : null;

            currentSub = {
                number: `${currentQuestion.number}${subId}`,
                label: `${currentQuestion.number}(${subId})`,
                prompt: body,
                maxPoints: Number.isFinite(inlineMarks) ? inlineMarks : null,
                structureSource: "regex",
                confidence: 0.97,
            };

            currentQuestion.subs.push(currentSub);
            lastStructuralEvent = "subStart";
            continue;
        }

        /* ---------- STANDALONE MARK ----------
           This is dangerous in Maths papers (tables contain lone digits).
           Only accept if:
           - we are in Section II/III (not I)
           - AND it appears immediately after a question/sub start
           - AND mark value is small (<= 20)
        */
        const markMatch = line.match(STANDALONE_MARK);
        if (markMatch) {
            const marks = Number(markMatch[1]);

            const safeMark =
                Number.isFinite(marks) &&
                marks >= 0 &&
                marks <= 20 &&
                (lastStructuralEvent === "questionStart" || lastStructuralEvent === "subStart");

            if (safeMark) {
                if (currentSub) currentSub.maxPoints = currentSub.maxPoints ?? marks;
                else if (currentQuestion) currentQuestion.maxPoints = currentQuestion.maxPoints ?? marks;
                lastStructuralEvent = null;
                continue;
            }

            // If not safe, treat it as content (e.g., table value)
            // fall through to NORMAL CONTENT
        }

        /* ---------- NORMAL CONTENT ---------- */
        if (currentSub) {
            currentSub.prompt += (currentSub.prompt ? " " : "") + line;
        } else if (currentQuestion) {
            currentQuestion.prompt += (currentQuestion.prompt ? " " : "") + line;
        }

        lastStructuralEvent = null;
    }

    return flattenQuestionTree(questionTree);
}


/* =======================
   FLATTEN TO DB SHAPE
   ======================= */

function flattenQuestionTree(tree) {
    const flat = [];

    for (const q of tree) {
        const qStem = cleanText(q.prompt);

        if (!q.subs || q.subs.length === 0) {
            flat.push(cleanQuestion({
                number: q.number,
                label: q.label,
                prompt: qStem,
                maxPoints: q.maxPoints,
                structureSource: q.structureSource,
                confidence: q.confidence,
            }));
            continue;
        }

        // If there is a parent stem + subparts, preserve the stem by prefixing it
        // into each sub prompt so the student sees the full context.
        for (const s of q.subs) {
            const sText = cleanText(s.prompt);

            const combinedPrompt =
                qStem && sText
                    ? `${qStem} ${sText}`.trim()
                    : (qStem || sText || "");

            flat.push(cleanQuestion({
                number: s.number,
                label: s.label,
                prompt: combinedPrompt,
                maxPoints: s.maxPoints,
                structureSource: s.structureSource,
                confidence: s.confidence,
            }));
        }
    }

    return flat;
}


/* =======================
   CLEANUP HELPERS
   ======================= */

function cleanQuestion(q) {
    return {
        number: q.number,
        label: q.label,
        prompt: cleanText(q.prompt),
        maxPoints: Number.isFinite(q.maxPoints) ? q.maxPoints : null,
        structureSource: q.structureSource,
        confidence: q.confidence,
    };
}

function cleanText(txt) {
    return String(txt || "")
        .replace(/\s+/g, " ")
        .replace(/\.{6,}/g, " ") // collapse long dot runs if any slip through
        .trim();
}

// Helper for taking out dot-fill answer lines (PDF layout artifacts)
function isDotFillLine(line) {
    const compact = String(line || "").replace(/\s+/g, "");
    if (compact.length < 8) return false;
    const dotCount = (compact.match(/\./g) || []).length;
    return dotCount / compact.length > 0.85;
}
