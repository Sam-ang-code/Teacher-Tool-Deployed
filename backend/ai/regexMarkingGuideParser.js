/**
 * Regex-based parser for official marking guidelines (HSC style)
 *
 * Responsibilities:
 * - Split marking guide by Question number and subquestion
 * - Extract criteria text
 * - Extract sample answers when present
 * - Extract max marks
 * - Extract Section I multiple-choice answer key (Q1–Q10)
 *
 * NO AI. NO ASSUMPTIONS.
 */

/* =======================
   REGEX DEFINITIONS
   ======================= */

// Detect "Question 14", "Question 14 (a)", "Question 14 (i)" ANYWHERE in a line
const QUESTION_ANYWHERE =
    /Question\s+(\d+)(?:\s*\(([a-z]|[ivxlcdm]+)\))?/i;

const CRITERIA_HEADER =
    /^(Criteria|Marking\s+criteria)\b/i;

const SAMPLE_ANSWER_HEADER =
    /^Sample\s+answer\b/i;

const MARK_LINE =
    /^\s*(\d+)\s*$/;

const MAX_MARKS_INLINE =
    /\bMax\s+marks?\b\s*:?\s*(\d+)\b/i;

const MARKS_INLINE =
    /\b(\d+)\s*marks?\b/i;

const JUNK_LINE =
    /^(©|NESA|New\s+South\s+Wales|Board\s+of\s+Studies|Blank\s+Page)/i;

/* =======================
   MAIN
   ======================= */

export function parseMarkingGuide(rawText) {
    if (!rawText || typeof rawText !== "string") return {};

    const lines = rawText
        .split("\n")
        .map(l => l.trim())
        .filter(Boolean);

    const rubricMap = {};

    // 1) MCQ answer key
    const mcqKey = extractMcqAnswerKey(lines);
    for (const [qNum, idx] of Object.entries(mcqKey)) {
        rubricMap[qNum] = {
            criteriaText: `Selects the correct option (${indexToLetter(idx)}).`,
            sampleAnswer: indexToLetter(idx),
            maxPoints: 1,
            rubricSource: "official",
            correctChoiceIndex: idx,
        };
    }

    let currentKey = null;
    let mode = null; // "criteria" | "sample" | null

    for (const raw of lines) {
        const line = raw.trim();
        if (!line) continue;

        // DO NOT skip the whole line before extracting Question headers,
        // because "Question 12" can appear inside page header text.

        /* ---------- QUESTION HEADER (anywhere) ---------- */
        const qMatch = line.match(QUESTION_ANYWHERE);
        if (qMatch) {
            const qNum = qMatch[1];
            const sub = qMatch[2] ? String(qMatch[2]).toLowerCase() : null;
            currentKey = sub ? `${qNum}${sub}` : qNum;

            rubricMap[currentKey] = rubricMap[currentKey] || {
                criteriaText: "",
                sampleAnswer: "",
                maxPoints: null,
                rubricSource: "official",
                correctChoiceIndex: null,
            };

            mode = null;
            continue;
        }

        // Now skip junk
        if (JUNK_LINE.test(line)) continue;
        if (!currentKey) continue;

        /* ---------- MODES ---------- */
        if (CRITERIA_HEADER.test(line)) {
            mode = "criteria";
            continue;
        }

        if (SAMPLE_ANSWER_HEADER.test(line)) {
            mode = "sample";
            continue;
        }

        /* ---------- MARKS ---------- */
        const inlineMax = line.match(MAX_MARKS_INLINE);
        if (inlineMax) {
            const marks = Number(inlineMax[1]);
            if (Number.isFinite(marks)) rubricMap[currentKey].maxPoints ??= marks;
            continue;
        }

        const inlineMarks = line.match(MARKS_INLINE);
        if (inlineMarks) {
            const marks = Number(inlineMarks[1]);
            if (Number.isFinite(marks)) rubricMap[currentKey].maxPoints ??= marks;
            // don't continue; sometimes the line contains useful text
        }

        const markMatch = line.match(MARK_LINE);
        if (markMatch) {
            const marks = Number(markMatch[1]);
            if (Number.isFinite(marks) && marks >= 0 && marks <= 20) {
                rubricMap[currentKey].maxPoints ??= marks;
                continue;
            }
        }

        /* ---------- CONTENT ---------- */
        if (mode === "criteria") {
            rubricMap[currentKey].criteriaText +=
                (rubricMap[currentKey].criteriaText ? " " : "") + line;
        } else if (mode === "sample") {
            rubricMap[currentKey].sampleAnswer +=
                (rubricMap[currentKey].sampleAnswer ? " " : "") + line;
        }
    }

    return cleanRubrics(rubricMap);
}

/* =======================
   MCQ KEY
   ======================= */

function extractMcqAnswerKey(lines) {
    const key = {};
    let inSectionI = false;
    let inKey = false;

    for (const raw of lines) {
        const line = raw.trim();

        if (/^Section\s+I\b/i.test(line)) {
            inSectionI = true;
            continue;
        }
        if (!inSectionI) continue;

        if (/Multiple-?choice\s+Answer\s+Key/i.test(line)) {
            inKey = true;
            continue;
        }
        if (!inKey) continue;

        if (/^Section\s+II\b/i.test(line) || /^Section\s+III\b/i.test(line)) break;
        if (/^Question\s+Answer\b/i.test(line)) continue;

        const exact = line.match(/^\s*(\d{1,3})\s*([ABCD])\s*$/i);
        if (exact) {
            const qn = String(Number(exact[1]));
            const idx = letterToIndex(exact[2]);
            if (idx !== null) key[qn] = idx;
            continue;
        }

        const re = /(\d{1,3})\s*([ABCD])/gi;
        let m;
        while ((m = re.exec(line)) !== null) {
            const qn = String(Number(m[1]));
            const idx = letterToIndex(m[2]);
            if (idx !== null) key[qn] = idx;
        }
    }

    return key;
}

function letterToIndex(letter) {
    const up = String(letter || "").toUpperCase();
    if (up === "A") return 0;
    if (up === "B") return 1;
    if (up === "C") return 2;
    if (up === "D") return 3;
    return null;
}

function indexToLetter(idx) {
    if (idx === 0) return "A";
    if (idx === 1) return "B";
    if (idx === 2) return "C";
    if (idx === 3) return "D";
    return "";
}

/* =======================
   CLEANUP
   ======================= */

function cleanRubrics(map) {
    const out = {};
    for (const key of Object.keys(map)) {
        const r = map[key];
        out[key] = {
            criteriaText: String(r.criteriaText || "").replace(/\s+/g, " ").trim(),
            sampleAnswer: String(r.sampleAnswer || "").replace(/\s+/g, " ").trim(),
            maxPoints: Number.isFinite(r.maxPoints) ? r.maxPoints : null,
            rubricSource: r.rubricSource || "official",
            correctChoiceIndex: typeof r.correctChoiceIndex === "number" ? r.correctChoiceIndex : null,
        };
    }
    return out;
}
