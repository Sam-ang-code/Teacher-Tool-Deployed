/**
 * Regex-based parser for official marking guidelines (HSC style)
 *
 * Responsibilities:
 * - Split marking guide by Question number and subquestion
 * - Extract criteria text
 * - Extract sample answers when present
 * - Extract max marks
 * - Extract Section I multiple-choice answer key (Q1–Q10) when present
 *
 * NO AI. NO ASSUMPTIONS.
 */

/* =======================
   REGEX DEFINITIONS
   ======================= */

// "Question 14", "Question 14 (a)", "Question 14 (i)"
const QUESTION_HEADER =
    /^Question\s+(\d+)(?:\s*\(([a-z]|[ivxlcdm]+)\))?/i;

// "Criteria", "Marking criteria"
const CRITERIA_HEADER =
    /^(Criteria|Marking\s+criteria)\b/i;

// "Sample answer"
const SAMPLE_ANSWER_HEADER =
    /^Sample\s+answer\b/i;

// Standalone marks column line: "2", "3"
const MARK_LINE =
    /^\s*(\d+)\s*$/;

// "Max marks: 6" or "Max mark: 6"
const MAX_MARKS_INLINE =
    /\bMax\s+marks?\b\s*:?\s*(\d+)\b/i;

// "6 marks"
const MARKS_INLINE =
    /\b(\d+)\s*marks?\b/i;

// Junk / layout noise
const JUNK_LINE =
    /^(©|Page\s+\d+|NESA|New\s+South\s+Wales|Board\s+of\s+Studies|Blank\s+Page)/i;


/* =======================
   MAIN PARSER
   ======================= */

export function parseMarkingGuide(rawText) {
    if (!rawText || typeof rawText !== "string") {
        return {};
    }

    const lines = rawText
        .split("\n")
        .map(l => l.trim())
        .filter(Boolean);

    const rubricMap = {};

    // 0) Extract MCQ Answer Key first (Section I)
    const mcqKey = extractMcqAnswerKey(lines);
    for (const [qNum, idx] of Object.entries(mcqKey)) {
        const letter = indexToLetter(idx);
        rubricMap[qNum] = rubricMap[qNum] || {
            criteriaText: "",
            sampleAnswer: "",
            maxPoints: null,
            rubricSource: "official",
            correctChoiceIndex: null,
        };

        rubricMap[qNum].maxPoints = 1;
        rubricMap[qNum].criteriaText = `Selects the correct option (${letter}).`;
        rubricMap[qNum].sampleAnswer = letter;
        rubricMap[qNum].correctChoiceIndex = idx;
        rubricMap[qNum].rubricSource = "official";
    }

    let currentKey = null;
    let mode = null; // "criteria" | "sample" | null

    for (const line of lines) {
        // Skip noise
        if (JUNK_LINE.test(line)) continue;

        /* ---------- QUESTION HEADER ---------- */
        const qMatch = line.match(QUESTION_HEADER);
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

        if (!currentKey) continue;

        /* ---------- SECTION MODES ---------- */
        if (CRITERIA_HEADER.test(line)) {
            mode = "criteria";
            continue;
        }

        if (SAMPLE_ANSWER_HEADER.test(line)) {
            mode = "sample";
            continue;
        }

        /* ---------- MARKS (inline) ---------- */
        const inlineMax = line.match(MAX_MARKS_INLINE);
        if (inlineMax) {
            const marks = Number(inlineMax[1]);
            if (Number.isFinite(marks)) {
                rubricMap[currentKey].maxPoints = rubricMap[currentKey].maxPoints ?? marks;
            }
            continue;
        }

        const inlineMarks = line.match(MARKS_INLINE);
        if (inlineMarks) {
            const marks = Number(inlineMarks[1]);
            if (Number.isFinite(marks)) {
                rubricMap[currentKey].maxPoints = rubricMap[currentKey].maxPoints ?? marks;
            }
            // don't continue; sometimes the line also contains useful criteria text
            // so let it fall through to content accumulation if in mode
        }

        /* ---------- MARKS (standalone column) ---------- */
        const markMatch = line.match(MARK_LINE);
        if (markMatch) {
            const marks = Number(markMatch[1]);

            // Guard: only accept small-ish standalone marks (avoid accidentally grabbing question numbers)
            // HSC MG standalone marks are typically <= 10 per line.
            if (Number.isFinite(marks) && marks >= 0 && marks <= 20) {
                rubricMap[currentKey].maxPoints = rubricMap[currentKey].maxPoints ?? marks;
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
   MCQ ANSWER KEY PARSER
   ======================= */

function extractMcqAnswerKey(lines) {
    // returns { "1": 1, "2": 0, ... } where value is 0..3 for A..D
    const key = {};

    let inSectionI = false;
    let inKeyBlock = false;

    for (const raw of lines) {
        const line = raw.trim();
        if (!line) continue;

        // gate into Section I
        if (/^Section\s+I\b/i.test(line)) {
            inSectionI = true;
            continue;
        }
        if (!inSectionI) continue;

        // find the key title
        if (/Multiple-?choice\s+Answer\s+Key/i.test(line)) {
            inKeyBlock = true;
            continue;
        }
        if (!inKeyBlock) continue;

        // stop when section II starts
        if (/^Section\s+II\b/i.test(line) || /^Section\s+2\b/i.test(line) || /^Section\s+III\b/i.test(line)) {
            break;
        }

        // skip header row
        if (/^Question\s+Answer\b/i.test(line)) continue;

        // Format "1 B"
        const exact = line.match(/^\s*(\d{1,3})\s*([ABCD])\s*$/i);
        if (exact) {
            const qn = String(Number(exact[1]));
            const idx = letterToIndex(exact[2]);
            if (idx !== null) key[qn] = idx;
            continue;
        }

        // Multi entries in one line "1 B 2 A 3 D ..."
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
    const up = String(letter || "").trim().toUpperCase();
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

function extractMcqCorrectIndex(sampleAnswer) {
    if (!sampleAnswer) return null;

    const m =
        sampleAnswer.match(/\b(?:answer|ans)\s*[:\-]?\s*\(?([ABCD])\)?\b/i) ||
        sampleAnswer.match(/^\s*\(?([ABCD])\)?\s*$/i);

    if (!m) return null;

    const letter = m[1].toUpperCase();
    return { A: 0, B: 1, C: 2, D: 3 }[letter] ?? null;
}

function cleanRubrics(map) {
    const cleaned = {};

    for (const key of Object.keys(map)) {
        const r = map[key];

        const criteriaText = String(r.criteriaText || "").replace(/\s+/g, " ").trim();
        const sampleAnswer = String(r.sampleAnswer || "").replace(/\s+/g, " ").trim();

        cleaned[key] = {
            criteriaText,
            sampleAnswer,
            maxPoints: Number.isFinite(r.maxPoints) ? r.maxPoints : null,
            rubricSource: r.rubricSource || "official",

            // IMPORTANT: keep existing correctChoiceIndex from MCQ key if present
            correctChoiceIndex:
                typeof r.correctChoiceIndex === "number"
                    ? r.correctChoiceIndex
                    : extractMcqCorrectIndex(sampleAnswer),
        };
    }

    return cleaned;
}
