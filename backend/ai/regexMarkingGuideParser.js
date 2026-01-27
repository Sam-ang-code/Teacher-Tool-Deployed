/**
 * Regex-based parser for official marking guidelines (HSC style)
 *
 * Responsibilities:
 * - Split marking guide by Question number and subquestion
 * - Extract criteria text
 * - Extract sample answers when present
 * - Extract max marks
 *
 * NO AI. NO ASSUMPTIONS.
 */

/* =======================
   REGEX DEFINITIONS
   ======================= */

// "Question 14", "Question 14 (a)"
const QUESTION_HEADER =
    /^Question\s+(\d+)(?:\s*\(([a-z]|[ivxlcdm]+)\))?/i;

// "Criteria", "Marking criteria"
const CRITERIA_HEADER =
    /^Criteria/i;

// "Sample answer"
const SAMPLE_ANSWER_HEADER =
    /^Sample\s+answer/i;

// "Marks" column values like "2", "3"
const MARK_LINE =
    /^\s*(\d+)\s*$/;

// Junk / layout noise
const JUNK_LINE =
    /^(©|Page \d+|NESA|New South Wales|Board of Studies|Blank Page)/i;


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

    let currentKey = null;
    let mode = null; // "criteria" | "sample"

    for (const line of lines) {

        // Skip noise
        if (JUNK_LINE.test(line)) continue;

        /* ---------- QUESTION HEADER ---------- */
        const qMatch = line.match(QUESTION_HEADER);
        if (qMatch) {
            const qNum = qMatch[1];
            const sub = qMatch[2];
            currentKey = sub ? `${qNum}${sub}` : qNum;

            rubricMap[currentKey] = rubricMap[currentKey] || {
                criteriaText: "",
                sampleAnswer: "",
                maxPoints: null,
                rubricSource: "official",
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

        /* ---------- MARKS ---------- */
        const markMatch = line.match(MARK_LINE);
        if (markMatch) {
            rubricMap[currentKey].maxPoints = Number(markMatch[1]);
            continue;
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


function extractMcqCorrectIndex(sampleAnswer) {
    if (!sampleAnswer) return null;

    const m =
        sampleAnswer.match(/\b(?:answer|ans)\s*[:\-]?\s*\(?([ABCD])\)?\b/i) ||
        sampleAnswer.match(/^\s*\(?([ABCD])\)?\s*$/i);

    if (!m) return null;

    const letter = m[1].toUpperCase();
    return { A: 0, B: 1, C: 2, D: 3 }[letter] ?? null;
}


/* =======================
   CLEANUP
   ======================= */

function cleanRubrics(map) {
    const cleaned = {};

    for (const key of Object.keys(map)) {
        const r = map[key];

        cleaned[key] = {
            criteriaText: r.criteriaText.replace(/\s+/g, " ").trim(),
            sampleAnswer: r.sampleAnswer.replace(/\s+/g, " ").trim(),
            maxPoints: Number.isFinite(r.maxPoints) ? r.maxPoints : null,
            rubricSource: r.rubricSource,
            correctChoiceIndex: extractMcqCorrectIndex(r.sampleAnswer),
        };

    }



    return cleaned;
}

