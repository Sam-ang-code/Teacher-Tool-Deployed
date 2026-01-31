/**
 * Regex-based parser for official marking guidelines (HSC style)
 *
 * Responsibilities:
 * - Split marking guide by Question number and subquestion
 * - Extract criteria text (default mode if no header exists)
 * - Extract sample answers when present
 * - Extract max marks (with safer heuristics)
 * - Best-effort: extract Section I multiple-choice answer key (Q1–Q10) if present
 *
 * NO AI. NO ASSUMPTIONS.
 */

/* =======================
   REGEX DEFINITIONS
   ======================= */

// Hard stop: mapping grid / syllabus outcomes tables
const STOP_PARSING =
    /(Mapping\s+Grid|Syllabus\s+outcomes|Question\s+Marks\s+Content)/i;

// Page noise
const PAGE_NOISE =
    /\bPage\s+\d+\s+of\s+\d+\b/i;

// Detect question headers (common forms)
// 1) "Question 14" / "Question 14 (a)" / "Question 14 (i)"
const QUESTION_HEADER_1 =
    /\bQuestion\s+(\d+)(?:\s*\(([a-h]|[ivxlcdm]+)\))?\b/i;

// 2) "14 (a)" / "11 (b)" etc (seen in some extracted marking guide text)
const QUESTION_HEADER_2 =
    /^\s*(\d+)\s*\(([a-h]|[ivxlcdm]+)\)\b/i;

// Criteria / Sample answer headers
const CRITERIA_HEADER =
    /^(Criteria|Marking\s+criteria)\b/i;

const SAMPLE_ANSWER_HEADER =
    /^Sample\s+answer\b/i;

// Marks
const MARK_LINE =
    /^\s*(\d+)\s*$/;

const MAX_MARKS_INLINE =
    /\bMax\s+marks?\b\s*:?\s*(\d+)\b/i;

// Inline marks, but only use when the line looks like a header/label
const MARKS_INLINE =
    /\b(\d+)\s*marks?\b/i;

// Junk
const JUNK_LINE =
    /^(©|NESA|New\s+South\s+Wales|Board\s+of\s+Studies|Blank\s+Page)\b/i;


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

    // 1) Optional MCQ key (best effort)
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

        // Stop when we hit mapping-grid style tables
        if (STOP_PARSING.test(line)) break;

        // Remove common page noise
        if (PAGE_NOISE.test(line)) continue;

        // QUESTION HEADER detection first (before junk skipping)
        const header = parseQuestionHeader(line);
        if (header) {
            const { qNum, sub } = header;
            currentKey = sub ? `${qNum}${sub}` : qNum;

            rubricMap[currentKey] = rubricMap[currentKey] || {
                criteriaText: "",
                sampleAnswer: "",
                maxPoints: null,
                rubricSource: "official",
                correctChoiceIndex: null,
            };

            // Critical fix:
            // If the guide doesn't explicitly say "Criteria", we still treat following lines as criteria
            mode = "criteria";
            continue;
        }

        // Skip junk after header detection
        if (JUNK_LINE.test(line)) continue;
        if (!currentKey) continue;

        // Mode switches
        if (CRITERIA_HEADER.test(line)) {
            mode = "criteria";
            continue;
        }

        if (SAMPLE_ANSWER_HEADER.test(line)) {
            mode = "sample";
            continue;
        }

        // Marks extraction (safer)
        const inlineMax = line.match(MAX_MARKS_INLINE);
        if (inlineMax) {
            const marks = Number(inlineMax[1]);
            if (Number.isFinite(marks) && marks >= 0 && marks <= 20) {
                rubricMap[currentKey].maxPoints ??= marks;
            }
            continue;
        }

        // Only trust inline "X marks" if it's short / label-like
        const inlineMarks = line.match(MARKS_INLINE);
        if (inlineMarks) {
            const marks = Number(inlineMarks[1]);
            const looksLikeLabel =
                line.length <= 40 || /^(\d+)\s*marks?\b/i.test(line) || /\bmarks?\b\s*:?\s*\d+\b/i.test(line);

            if (looksLikeLabel && Number.isFinite(marks) && marks >= 0 && marks <= 20) {
                rubricMap[currentKey].maxPoints ??= marks;
            }
            // don't return; line may still have text
        }

        // Standalone mark line
        const markMatch = line.match(MARK_LINE);
        if (markMatch) {
            const marks = Number(markMatch[1]);
            if (Number.isFinite(marks) && marks >= 0 && marks <= 20) {
                rubricMap[currentKey].maxPoints ??= marks;
                continue;
            }
        }

        // Content accumulation
        if (mode === "sample") {
            rubricMap[currentKey].sampleAnswer +=
                (rubricMap[currentKey].sampleAnswer ? " " : "") + line;
        } else {
            // default: criteria
            rubricMap[currentKey].criteriaText +=
                (rubricMap[currentKey].criteriaText ? " " : "") + line;
        }
    }

    return cleanRubrics(rubricMap);
}


/* =======================
   QUESTION HEADER PARSER
   ======================= */

function parseQuestionHeader(line) {
    // Try both header styles
    let m = line.match(QUESTION_HEADER_2);
    if (m) {
        return { qNum: String(Number(m[1])), sub: normalizeSub(m[2]) };
    }

    m = line.match(QUESTION_HEADER_1);
    if (m) {
        const qNum = String(Number(m[1]));
        const sub = m[2] ? normalizeSub(m[2]) : null;
        return { qNum, sub };
    }

    return null;
}

function normalizeSub(subRaw) {
    const s = String(subRaw || "").toLowerCase();

    // Only allow a–h or roman numerals
    if (/^[a-h]$/.test(s)) return s;
    if (/^[ivxlcdm]+$/.test(s)) return s;

    return null;
}


/* =======================
   MCQ KEY (BEST EFFORT)
   ======================= */

function extractMcqAnswerKey(lines) {
    const key = {};
    let inSectionI = false;
    let inKey = false;

    // NEW: handle split lines like:
    // "5"
    // "B"
    let pendingQn = null;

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

        if (/^Section\s+II\b/i.test(line) || /^Section\s+III\b/i.test(line) || STOP_PARSING.test(line)) break;
        if (/^Question\s+Answer\b/i.test(line)) continue;

        // NEW: if previous line was just "5", and this line is "B"
        if (pendingQn !== null) {
            const onlyLetter = line.match(/^\s*([ABCD])\s*$/i);
            if (onlyLetter) {
                key[pendingQn] = letterToIndex(onlyLetter[1]);
                pendingQn = null;
                continue;
            }
            // reset if next line wasn't a letter
            pendingQn = null;
        }

        // NEW: capture line that is just a number (likely split format)
        const onlyNumber = line.match(/^\s*(\d{1,2})\s*$/);
        if (onlyNumber) {
            const qn = String(Number(onlyNumber[1]));
            // only for MCQ range (adjust if needed)
            if (Number(qn) >= 1 && Number(qn) <= 10) {
                pendingQn = qn;
                continue;
            }
        }

        // existing: "1 B"
        const exact = line.match(/^\s*(\d{1,2})\s*([ABCD])\s*$/i);
        if (exact) {
            const qn = String(Number(exact[1]));
            const idx = letterToIndex(exact[2]);
            if (idx !== null) key[qn] = idx;
            continue;
        }

        // existing: packed "1B 2C 3A"
        const re = /(\d{1,2})\s*([ABCD])/gi;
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

    // Build normalized entries first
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

    // Return in sorted order
    const sortedOut = {};
    for (const k of sortRubricKeys(Object.keys(out))) {
        sortedOut[k] = out[k];
    }
    return sortedOut;
}


function sortRubricKeys(keys) {
    // keys like "11a", "14c", "22"
    return keys.sort((ka, kb) => {
        const pa = ka.match(/^(\d+)([a-z]+)?$/i);
        const pb = kb.match(/^(\d+)([a-z]+)?$/i);
        const na = pa ? Number(pa[1]) : Infinity;
        const nb = pb ? Number(pb[1]) : Infinity;
        if (na !== nb) return na - nb;

        const sa = (pa && pa[2]) ? pa[2].toLowerCase() : "";
        const sb = (pb && pb[2]) ? pb[2].toLowerCase() : "";
        return sa.localeCompare(sb);
    });
}
