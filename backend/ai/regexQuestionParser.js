/**
 * Regex + state-machine parser for exam papers (HSC-style)
 *
 * Responsibilities:
 * - Detect main questions (Question 11, Question 14, etc.)
 * - Detect subquestions (a), (b), (i), (ii)
 * - Handle "Question X (continued)"
 * - Extract marks when present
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

// "(a)", "(b)", "(i)", "(ii)"
const SUBQUESTION =
    /^\(([a-z]|[ivxlcdm]+)\)\s+/i;

// "Question 14 (continued)"
const CONTINUED =
    /^Question\s+(\d+)\s+\(continued\)/i;

// Standalone marks line: "2"
const STANDALONE_MARK =
    /^\s*(\d+)\s*$/;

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

    let currentQuestion = null;
    let currentSub = null;

    for (const line of lines) {

        // Skip junk / boilerplate
        if (JUNK_LINE.test(line)) continue;

        // Skip dotted answer lines like "..............."
        // These are NOT graphs; they are "write your answer here" lines
        if (isDotFillLine(line)) continue;

        /* ---------- CONTINUED PAGE ---------- */
        const continuedMatch = line.match(CONTINUED);
        if (
            continuedMatch &&
            currentQuestion &&
            continuedMatch[1] === currentQuestion.number
        ) {
            currentSub = null;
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
            continue;
        }

        /* ---------- SUBQUESTION ---------- */
        const subMatch = line.match(SUBQUESTION);
        if (subMatch && currentQuestion) {
            const subId = String(subMatch[1]).toLowerCase(); // enforce consistent keys

            currentSub = {
                number: `${currentQuestion.number}${subId}`,
                label: `${currentQuestion.number}(${subId})`,
                prompt: line.replace(SUBQUESTION, ""),
                maxPoints: null,
                structureSource: "regex",
                confidence: 0.97,
            };

            currentQuestion.subs.push(currentSub);
            continue;
        }

        /* ---------- STANDALONE MARK ---------- */
        const markMatch = line.match(STANDALONE_MARK);
        if (markMatch) {
            const marks = Number(markMatch[1]);
            if (currentSub) currentSub.maxPoints = marks;
            else if (currentQuestion) currentQuestion.maxPoints = marks;
            continue;
        }

        /* ---------- NORMAL CONTENT ---------- */
        if (currentSub) {
            currentSub.prompt += (currentSub.prompt ? " " : "") + line;
        } else if (currentQuestion) {
            currentQuestion.prompt += (currentQuestion.prompt ? " " : "") + line;
        }
    }

    return flattenQuestionTree(questionTree);
}


/* =======================
   FLATTEN TO DB SHAPE
   ======================= */

function flattenQuestionTree(tree) {
    const flat = [];

    for (const q of tree) {
        if (!q.subs || q.subs.length === 0) {
            flat.push(cleanQuestion({
                number: q.number,
                label: q.label,
                prompt: q.prompt,
                maxPoints: q.maxPoints,
                structureSource: q.structureSource,
                confidence: q.confidence,
            }));
        } else {
            for (const s of q.subs) {
                flat.push(cleanQuestion({
                    number: s.number,
                    label: s.label,
                    prompt: s.prompt,
                    maxPoints: s.maxPoints,
                    structureSource: s.structureSource,
                    confidence: s.confidence,
                }));
            }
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
        prompt: q.prompt?.replace(/\s+/g, " ").trim() || "",
        maxPoints: Number.isFinite(q.maxPoints) ? q.maxPoints : null,
        structureSource: q.structureSource,
        confidence: q.confidence,
    };
}


// Helper for taking out dot-fill answer lines (PDF layout artifacts)
function isDotFillLine(line) {
    const compact = String(line || "").replace(/\s+/g, "");
    if (compact.length < 8) return false;
    const dotCount = (compact.match(/\./g) || []).length;
    return dotCount / compact.length > 0.85;
}
