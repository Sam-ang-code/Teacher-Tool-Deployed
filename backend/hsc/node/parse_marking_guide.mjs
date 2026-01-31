/**
 * Deterministic marking-guide parser for HSC-style marking guidelines.
 *
 * INPUT: JSON from python/extract_pdf_text.py  (or raw text)
 * OUTPUT: rubric map keyed by question id: "5", "11a", "14c", "16ii", etc.
 *
 * NO AI. NO guessing beyond explicit text patterns.
 */

import fs from "node:fs";
import path from "node:path";

// -------------------------
// Regex definitions
// -------------------------
const STOP_PARSING = /(Mapping\s+Grid|Syllabus\s+outcomes|Question\s+Marks\s+Content)/i;

const PAGE_NOISE = /\bPage\s+\d+\s+of\s+\d+\b/i;
const JUNK_LINE = /^(©|NESA|New\s+South\s+Wales|Board\s+of\s+Studies|Blank\s+Page)\b/i;

// Skip common exam/guide noise
const SKIP_RE = [
  /^\s*–\s*\d+\s*–\s*$/i,
  /^\s*Do\s+NOT\s+write\s+in\s+this\s+area\.?\s*$/i,
];

// Headers: "Question 14", optional "(a)/(i)", optional "(10 marks)"
const QUESTION_WORD =
  /^\s*Question\s+(\d{1,2})(?!\d)\b(?:\s*\((\d+)\s*marks?\))?(?:\s*[\(\[]\s*([a-h]|[ivxlcdm]+)\s*[\)\]])?\b/i;

// "Q14" / "Q14(a)" / "Q14a"
const QUESTION_Q_PREFIX =
  /^\s*Q\s*(\d{1,2})(?!\d)\s*(?:[\(\[]\s*([a-h]|[ivxlcdm]+)\s*[\)\]]|([a-h]|[ivxlcdm]+))?\b/i;

// "14(a)"
const QUESTION_PAREN =
  /^\s*(\d{1,2})(?!\d)\s*[\(\[]\s*([a-h]|[ivxlcdm]+)\s*[\)\]]\b/i;

// Plain numeric header: "5." / "5 " but avoid "5 marks"
const QUESTION_PLAIN =
  /^\s*(\d{1,2})(?!\d)\s*(?:[.)]|$|\s+)(?!marks?\b)/i;

// Compact "11a ..." / "16ii ..."
const QUESTION_COMPACT_INLINE =
  /^\s*(\d{1,2})([a-h]|[ivxlcdm]{1,6})(?![a-z0-9])\s*[.)]?\s+/i;

// Compact "11a" alone
const QUESTION_COMPACT_ONLY =
  /^\s*(\d{1,2})([a-h]|[ivxlcdm]{1,6})(?![a-z0-9])\s*[.)]?\s*$/i;

// Section labels
const SECTION_I = /^Section\s+I\b/i;
const SECTION_II = /^Section\s+II\b/i;
const SECTION_III = /^Section\s+III\b/i;

// Criteria / sample headers
const CRITERIA_HEADER = /^(Criteria|Marking\s+criteria|Criteria\s*\/\s*marking\s+notes)\b/i;
const SAMPLE_ANSWER_HEADER = /^Sample\s+answer\b/i;

// Marks
const MAX_MARKS_INLINE = /\bMax\s+marks?\b\s*:?\s*(\d+)\b/i;
const MAX_MARKS_LABEL = /^Max\s+marks?\b/i;

// Inline marks (only when label-like)
const MARKS_INLINE = /\b(\d+)\s*marks?\b/i;
const MARK_LINE = /^\s*(\d+)\s*$/;

// Range band like "17–20" (en dash or hyphen)
const MARK_RANGE = /(\d+)\s*[–-]\s*(\d+)/;

// -------------------------
// Helpers
// -------------------------

function shouldSkip(line) {
  if (PAGE_NOISE.test(line)) return true;
  if (SKIP_RE.some((r) => r.test(line))) return true;
  return false;
}

function normalizeSub(subRaw) {
  const s = String(subRaw || "").toLowerCase().replace(/[\[\]()]/g, "").trim();
  if (/^[a-h]$/.test(s)) return s;
  if (/^[ivxlcdm]+$/.test(s)) return s;
  return null;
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

function sortRubricKeys(keys) {
  return keys.sort((ka, kb) => {
    const pa = ka.match(/^(\d+)([a-z]+|[ivxlcdm]+)?$/i);
    const pb = kb.match(/^(\d+)([a-z]+|[ivxlcdm]+)?$/i);
    const na = pa ? Number(pa[1]) : Number.POSITIVE_INFINITY;
    const nb = pb ? Number(pb[1]) : Number.POSITIVE_INFINITY;
    if (na !== nb) return na - nb;
    const sa = pa?.[2] ? pa[2].toLowerCase() : "";
    const sb = pb?.[2] ? pb[2].toLowerCase() : "";
    return sa.localeCompare(sb);
  });
}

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
  const sortedOut = {};
  for (const k of sortRubricKeys(Object.keys(out))) sortedOut[k] = out[k];
  return sortedOut;
}

// Prefer the largest supported maxPoints seen for a question
function setMaxPoints(entry, marks) {
  if (!Number.isFinite(marks)) return;
  if (marks < 0 || marks > 50) return;

  if (entry.maxPoints == null) {
    entry.maxPoints = marks;
    return;
  }
  if (marks > entry.maxPoints) {
    entry.maxPoints = marks;
  }
}

/**
 * Improve line stream:
 * - trim + remove empty
 * - remove obvious page noise
 * - join "Question" + "6" split
 */
function normalizeLines(lines) {
  const inLines = lines.map((l) => String(l ?? "").trim()).filter(Boolean);
  const out = [];

  for (let i = 0; i < inLines.length; i++) {
    const cur = inLines[i];
    if (shouldSkip(cur)) continue;

    // Join "Question" then "6"
    if (/^Question$/i.test(cur) && i + 1 < inLines.length && /^\d{1,2}\b/.test(inLines[i + 1])) {
      out.push(`Question ${inLines[i + 1]}`.trim());
      i += 1;
      continue;
    }

    out.push(cur);
  }
  return out;
}

/**
 * Parse question header from a single line.
 * Returns { qNum, sub, headerText } or null.
 */
function parseQuestionHeader(line) {
  let m;

  m = line.match(QUESTION_WORD);
  if (m) {
    const qNum = String(Number(m[1]));
    const sub = m[3] ? normalizeSub(m[3]) : null;
    return { qNum, sub, headerText: m[0] };
  }

  m = line.match(QUESTION_Q_PREFIX);
  if (m) {
    const qNum = String(Number(m[1]));
    const subRaw = m[2] || m[3] || null;
    const sub = subRaw ? normalizeSub(subRaw) : null;
    return { qNum, sub, headerText: m[0] };
  }

  m = line.match(QUESTION_PAREN);
  if (m) {
    return { qNum: String(Number(m[1])), sub: normalizeSub(m[2]), headerText: m[0] };
  }

  m = line.match(QUESTION_COMPACT_INLINE);
  if (m) return { qNum: String(Number(m[1])), sub: normalizeSub(m[2]), headerText: m[0] };

  m = line.match(QUESTION_COMPACT_ONLY);
  if (m) return { qNum: String(Number(m[1])), sub: normalizeSub(m[2]), headerText: m[0] };

  m = line.match(QUESTION_PLAIN);
  if (m) return { qNum: String(Number(m[1])), sub: null, headerText: m[0] };

  return null;
}

/**
 * Best-effort MCQ key extraction for Q1–Q10.
 */
function extractMcqAnswerKey(lines) {
  const key = {};
  let inSectionI = false;
  let inKey = false;
  let pendingQn = null;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || shouldSkip(line)) continue;

    if (SECTION_I.test(line)) {
      inSectionI = true;
      continue;
    }
    if (!inSectionI) continue;

    if (/Multiple-?choice\s+Answer\s+Key/i.test(line)) {
      inKey = true;
      continue;
    }
    if (!inKey) continue;

    if (SECTION_II.test(line) || SECTION_III.test(line) || STOP_PARSING.test(line)) break;
    if (/^Question\s+Answer\b/i.test(line)) continue;

    if (pendingQn !== null) {
      const onlyLetter = line.match(/^\s*([ABCD])\s*$/i);
      if (onlyLetter) {
        key[pendingQn] = letterToIndex(onlyLetter[1]);
        pendingQn = null;
        continue;
      }
      pendingQn = null;
    }

    const onlyNumber = line.match(/^\s*(\d{1,2})\s*$/);
    if (onlyNumber) {
      const qn = String(Number(onlyNumber[1]));
      if (Number(qn) >= 1 && Number(qn) <= 10) {
        pendingQn = qn;
        continue;
      }
    }

    const exact = line.match(/^\s*(\d{1,2})\s*([ABCD])\s*$/i);
    if (exact) {
      const qn = String(Number(exact[1]));
      const idx = letterToIndex(exact[2]);
      if (idx !== null) key[qn] = idx;
      continue;
    }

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

// -------------------------
// Main parser
// -------------------------

export function parseMarkingGuideFromText(rawText) {
  if (!rawText || typeof rawText !== "string") return {};
  const lines = normalizeLines(rawText.split("\n"));
  return parseMarkingGuideFromLines(lines);
}

export function parseMarkingGuideFromJson(jsonObj) {
  const lines = [];
  if (jsonObj?.pages?.length) {
    for (const p of jsonObj.pages) {
      if (Array.isArray(p.lines) && p.lines.length) {
        for (const ln of p.lines) lines.push(String(ln));
      } else if (typeof p.text === "string" && p.text.trim()) {
        for (const ln of p.text.split("\n")) lines.push(ln);
      }
    }
  } else if (typeof jsonObj?.fullText === "string") {
    for (const ln of jsonObj.fullText.split("\n")) lines.push(ln);
  }
  return parseMarkingGuideFromLines(normalizeLines(lines));
}

function parseMarkingGuideFromLines(lines) {
  const rubricMap = {};

  // Optional MCQ key
  const mcqKey = extractMcqAnswerKey(lines);
  for (const [qNum, idx] of Object.entries(mcqKey)) {
    rubricMap[qNum] = rubricMap[qNum] || {
      criteriaText: "",
      sampleAnswer: "",
      maxPoints: null,
      rubricSource: "official",
      correctChoiceIndex: null,
    };
    // Only fill if empty, don't overwrite real rubric content
    if (!rubricMap[qNum].criteriaText) {
      rubricMap[qNum].criteriaText = `Selects the correct option (${indexToLetter(idx)}).`;
    }
    if (!rubricMap[qNum].sampleAnswer) {
      rubricMap[qNum].sampleAnswer = indexToLetter(idx);
    }
    setMaxPoints(rubricMap[qNum], 1);
    rubricMap[qNum].correctChoiceIndex = idx;
  }

  let currentKey = null;
  let mode = null; // "criteria" | "sample"
  let expectingMaxMarksNumber = false;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || shouldSkip(line)) continue;

    if (STOP_PARSING.test(line)) break;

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

      mode = "criteria";
      expectingMaxMarksNumber = false;
      continue;
    }

    if (JUNK_LINE.test(line)) continue;
    if (!currentKey) continue;

    // Max marks label handling: "Max marks" then next line is number
    if (MAX_MARKS_LABEL.test(line)) {
      expectingMaxMarksNumber = true;
      continue;
    }
    if (expectingMaxMarksNumber) {
      const mm = line.match(MARK_LINE);
      if (mm) {
        setMaxPoints(rubricMap[currentKey], Number(mm[1]));
      }
      expectingMaxMarksNumber = false;
      continue;
    }

    // Mode switches
    if (CRITERIA_HEADER.test(line)) {
      mode = "criteria";
      continue;
    }
    if (SAMPLE_ANSWER_HEADER.test(line)) {
      mode = "sample";
      continue;
    }

    // Inline max marks "Max marks: 4"
    const inlineMax = line.match(MAX_MARKS_INLINE);
    if (inlineMax) {
      setMaxPoints(rubricMap[currentKey], Number(inlineMax[1]));
      continue;
    }

    // banded marks like "17–20" inside criteria
    const range = line.match(MARK_RANGE);
    if (range) {
      const a = Number(range[1]), b = Number(range[2]);
      if (Number.isFinite(a) && Number.isFinite(b)) {
        setMaxPoints(rubricMap[currentKey], Math.max(a, b));
      }
      // don't continue: range lines also contain criteria
    }

    // Only trust "X marks" when label-like
    const inlineMarks = line.match(MARKS_INLINE);
    if (inlineMarks) {
      const marks = Number(inlineMarks[1]);
      const looksLikeLabel =
        line.length <= 40 ||
        /^(\d+)\s*marks?\b/i.test(line) ||
        /\bmarks?\b\s*:?\s*\d+\b/i.test(line);

      if (looksLikeLabel) setMaxPoints(rubricMap[currentKey], marks);
      // don't continue
    }

    // Standalone mark line
    const markMatch = line.match(MARK_LINE);
    if (markMatch) {
      setMaxPoints(rubricMap[currentKey], Number(markMatch[1]));
      continue;
    }

    // Accumulate content
    if (mode === "sample") {
      rubricMap[currentKey].sampleAnswer += (rubricMap[currentKey].sampleAnswer ? " " : "") + line;
    } else {
      rubricMap[currentKey].criteriaText += (rubricMap[currentKey].criteriaText ? " " : "") + line;
    }
  }

  return cleanRubrics(rubricMap);
}

// -------------------------
// CLI
// -------------------------
function readJsonMaybe(filePath) {
  const buf = fs.readFileSync(filePath, "utf-8");
  try { return JSON.parse(buf); } catch { return null; }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const mgIdx = args.indexOf("--mg");
  const outIdx = args.indexOf("--out");

  if (mgIdx === -1 || !args[mgIdx + 1]) {
    console.error("Usage: node parse_marking_guide.mjs --mg <marking_guide.json|txt> --out rubric.json");
    process.exit(1);
  }
  const mgPath = args[mgIdx + 1];
  const outPath = outIdx !== -1 && args[outIdx + 1] ? args[outIdx + 1] : "rubric.json";

  const ext = path.extname(mgPath).toLowerCase();
  let rubric;
  if (ext === ".json") {
    rubric = parseMarkingGuideFromJson(readJsonMaybe(mgPath));
  } else {
    rubric = parseMarkingGuideFromText(fs.readFileSync(mgPath, "utf-8"));
  }

  fs.writeFileSync(outPath, JSON.stringify(rubric, null, 2), "utf-8");
  console.log(`Wrote ${Object.keys(rubric).length} rubric entries -> ${outPath}`);
}
