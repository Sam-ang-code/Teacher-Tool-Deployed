/**
 * Regex + state-machine parser for exam papers (HSC-style)
 *
 * Responsibilities:
 * - Detect Section I MCQs (1–10 typically)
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

// "Section I", "Section II", "Section III"
const SECTION_HEADER =
    /^Section\s+([IVX]+)\b/i;

// MCQ starts: "1. ...", "1) ...", "1 ..."
const SECTION_I_QSTART =
    /^(\d{1,2})[.)]?\s+(.*)$/;

// Lines that indicate Section I instructions, NOT a real question
const SECTION_I_INSTRUCTION =
    /(Attempt\s+Questions?\s*1\s*[–—-]\s*10|Use\s+the\s+multiple[- ]choice\s+answer\s+sheet|Allow\s+about\s+\d+\s+minutes\s+for\s+this\s+section)/i;

// Stop conditions (tables / mapping grid)
const STOP_PARSING =
    /(Mapping\s+Grid|Syllabus\s+outcomes|Question\s+Marks\s+Content)/i;

// Lines we never want as content
const JUNK_LINE =
    /^(Office Use Only|Do NOT write|Do NOT write in this area|Please turn over|Blank Page|©|NESA)\b/i;

// Page noise anywhere in the line (PDF extraction often merges)
const PAGE_NOISE =
    /\bPage\s+\d+\s+of\s+\d+\b/i;


/* =======================
   MAIN PARSER
   ======================= */

export function parseExamQuestions(rawText) {
    if (!rawText || typeof rawText !== "string") return [];

    const lines = rawText
        .split("\n")
        .map(l => l.trim())
        .filter(Boolean);

    const questionTree = [];

    let section = null; // "I" | "II" | "III" | etc
    let currentQuestion = null;
    let currentSub = null;

    // For Section I MCQs
    let currentMcq = null;

    for (const line of lines) {
        // Global skips
        if (JUNK_LINE.test(line)) continue;
        if (PAGE_NOISE.test(line)) continue;
        if (isDotFillLine(line)) continue;

        // Hard stop if we hit mapping grid / outcome tables
        if (STOP_PARSING.test(line)) break;

        // Section detection
        const sMatch = line.match(SECTION_HEADER);
        if (sMatch) {
            section = sMatch[1].toUpperCase();
            currentQuestion = null;
            currentSub = null;
            currentMcq = null;
            continue;
        }

        // ---------- SECTION I (MCQ) ----------
        if (section === "I") {
            // Skip instruction lines that start with numbers (the common Q10 bug)
            if (SECTION_I_INSTRUCTION.test(line)) continue;

            const qMatch = line.match(SECTION_I_QSTART);
            if (qMatch) {
                const qNum = qMatch[1];
                const rest = (qMatch[2] || "").trim();

                // Guard: if the "rest" is basically instructions, skip
                // (e.g., "10 marks Attempt Questions 1–10 ...")
                if (
                    SECTION_I_INSTRUCTION.test(rest) ||
                    (/^marks\b/i.test(rest) && /Attempt\s+Questions?/i.test(rest))
                ) {
                    continue;
                }

                // Start a new MCQ question
                currentMcq = {
                    number: qNum,
                    label: `Question ${qNum}`,
                    prompt: rest,
                    maxPoints: 1,
                    structureSource: "regex",
                    confidence: 0.97,
                    subs: [],
                };

                questionTree.push(currentMcq);
                continue;
            }

            // If we're inside an MCQ, append lines until next MCQ start
            if (currentMcq) {
                currentMcq.prompt += (currentMcq.prompt ? " " : "") + line;
            }

            continue;
        }

        // ---------- SECTION II / III (Short + Extended) ----------

        // Skip generic end markers (they pollute prompts)
        if (/^End of (Question|paper)\b/i.test(line)) continue;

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
            const subIdRaw = subMatch[1];
            const subId = subIdRaw.toLowerCase();

            // Restrict letter parts to a–h only; allow roman numerals
            const isRoman = /^[ivxlcdm]+$/i.test(subId);
            const isLetterPart = /^[a-h]$/i.test(subId);

            if (!isRoman && !isLetterPart) {
                // ignore junk like (n), (r), etc.
                continue;
            }

            currentSub = {
                number: `${currentQuestion.number}${subId}`,
                label: `${currentQuestion.number}(${subId})`,
                prompt: line.replace(SUBQUESTION, "").trim(),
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

    return cleanAndFlatten(questionTree);
}


/* =======================
   FLATTEN TO DB SHAPE
   ======================= */

function cleanAndFlatten(tree) {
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

    // Deduplicate + sort deterministically
    const deduped = [];
    const seen = new Set();

    for (const q of flat) {
        if (seen.has(q.number)) continue;
        seen.add(q.number);
        deduped.push(q);
    }

    return deduped.sort(compareQuestionNumbers);
}


function compareQuestionNumbers(a, b) {
    const pa = parseQuestionNumber(a.number);
    const pb = parseQuestionNumber(b.number);

    if (pa.main !== pb.main) return pa.main - pb.main;

    // letters: a,b,c...
    if (pa.partType === "letter" && pb.partType === "letter") {
        return pa.part.localeCompare(pb.part);
    }

    // roman: i, ii, iii...
    if (pa.partType === "roman" && pb.partType === "roman") {
        return pa.partValue - pb.partValue;
    }

    // main-only comes first
    if (pa.partType === "none" && pb.partType !== "none") return -1;
    if (pb.partType === "none" && pa.partType !== "none") return 1;

    // letter usually before roman, if mixed
    if (pa.partType !== pb.partType) {
        return (pa.partType === "letter" ? -1 : 1);
    }

    return 0;
}


function parseQuestionNumber(numStr) {
    const m = String(numStr).match(/^(\d+)([a-z]+|[ivxlcdm]+)?$/i);
    if (!m) return { main: Number.MAX_SAFE_INTEGER, partType: "none", part: "" };

    const main = Number(m[1]);
    const partRaw = (m[2] || "").toLowerCase();

    if (!partRaw) return { main, partType: "none", part: "" };

    if (/^[a-z]+$/.test(partRaw) && /^[a-h]$/.test(partRaw)) {
        return { main, partType: "letter", part: partRaw, partValue: null };
    }

    if (/^[ivxlcdm]+$/.test(partRaw)) {
        return { main, partType: "roman", part: partRaw, partValue: romanToInt(partRaw) };
    }

    // fallback
    return { main, partType: "other", part: partRaw, partValue: null };
}


function romanToInt(r) {
    const map = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 };
    let total = 0;
    let prev = 0;

    for (let i = r.length - 1; i >= 0; i--) {
        const val = map[r[i]] || 0;
        if (val < prev) total -= val;
        else total += val;
        prev = val;
    }

    return total;
}


/* =======================
   CLEANUP HELPERS
   ======================= */

function cleanQuestion(q) {
    return {
        number: String(q.number),
        label: q.label,
        prompt: q.prompt?.replace(/\s+/g, " ").trim() || "",
        maxPoints: Number.isFinite(q.maxPoints) ? q.maxPoints : null,
        structureSource: q.structureSource,
        confidence: q.confidence,
    };
}


// Helper for taking out dot fill lines ".........." ". . . . ."
function isDotFillLine(line) {
    const compact = line.replace(/\s+/g, "");
    if (compact.length < 8) return false;
    const dotCount = (compact.match(/\./g) || []).length;
    return dotCount / compact.length > 0.85;
}
