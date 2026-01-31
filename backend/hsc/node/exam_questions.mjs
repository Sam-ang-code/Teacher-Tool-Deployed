/**
 * Deterministic exam question extractor (conservative).
 *
 * INPUT: JSON from python extractor
 * OUTPUT: questions array [{section, qNum, sub, qId, text}]
 *
 * NO AI. NO assumptions beyond explicit patterns.
 */
import fs from "node:fs";

const SECTION_RE = /^Section\s+(I|II|III)\b/i;

// Skip common noise lines in HSC PDFs
const SKIP_RE = [
  /^\s*–\s*\d+\s*–\s*$/i, // "– 10 –"
  /^\s*Page\s+\d+\s+of\s+\d+\s*$/i,
  /©\s*\d{4}\s*NSW\s+Education\s+Standards\s+Authority/i,
  /^\s*Do\s+NOT\s+write\s+in\s+this\s+area\.?\s*$/i,
  /^\s*HIGHER\s+SCHOOL\s+CERTIFICATE/i,
  /^\s*EXAMINATION/i,
];

// Question header forms:
// "Q6." / "Q6" / "Q 6"
const Q_PREFIX_RE = /^\s*Q\s*(\d{1,2})(?!\d)\b/i;

// "Question 6" optionally "(10 marks)" and/or "(a)/(i)"
const Q_WORD_RE =
  /^\s*Question\s+(\d{1,2})(?!\d)\b(?:\s*\((\d+)\s*marks?\))?(?:\s*[\(\[]\s*([a-h]|[ivxlcdm]+)\s*[\)\]])?\b/i;

// Plain number at line start: "6." / "6)" / "6 " but avoid "6 marks"
const Q_PLAIN_RE =
  /^\s*(\d{1,2})(?!\d)\s*(?:[.)]|$|\s+)(?!marks?\b)/i;

// Subquestion inline: "6(a)" "6 (a)" or "6(a) ..."
const Q_SUB_INLINE_RE =
  /^\s*(\d{1,2})(?!\d)\s*[\(\[]\s*([a-h]|[ivxlcdm]+)\s*[\)\]]\s*/i;

function shouldSkip(line) {
  return SKIP_RE.some((re) => re.test(line));
}

function normalizeLinesFromJson(obj) {
  const lines = [];
  for (const p of obj?.pages || []) {
    if (Array.isArray(p.lines)) {
      lines.push(...p.lines.map((x) => String(x).trim()).filter(Boolean));
    } else if (typeof p.text === "string") {
      lines.push(...p.text.split("\n").map((x) => x.trim()).filter(Boolean));
    }
  }
  return lines;
}

function normalizeLines(lines) {
  const out = [];
  const inLines = lines.map((l) => String(l ?? "").trim()).filter(Boolean);

  for (let i = 0; i < inLines.length; i++) {
    const cur = inLines[i];

    if (shouldSkip(cur)) continue;

    // Join case: line is just "5" and next line begins text (common split)
    if (/^\d{1,2}$/.test(cur) && i + 1 < inLines.length) {
      const next = inLines[i + 1];
      // Only join if next isn't also a number / not a section / not noise
      if (
        !/^\d{1,2}$/.test(next) &&
        !SECTION_RE.test(next) &&
        !shouldSkip(next)
      ) {
        out.push(`${cur} ${next}`.trim());
        i += 1;
        continue;
      }
    }

    out.push(cur);
  }
  return out;
}

function parseHeader(line) {
  // Section handled outside
  let m;

  // "Question 6 (10 marks) (a)"
  m = line.match(Q_WORD_RE);
  if (m) {
    const qNum = String(Number(m[1]));
    const sub = m[3] ? String(m[3]).toLowerCase() : null;
    return { qNum, sub, headerText: m[0] };
  }

  // "Q6."
  m = line.match(Q_PREFIX_RE);
  if (m) {
    const qNum = String(Number(m[1]));
    return { qNum, sub: null, headerText: m[0] };
  }

  // "6(a) ..."
  m = line.match(Q_SUB_INLINE_RE);
  if (m) {
    const qNum = String(Number(m[1]));
    const sub = String(m[2]).toLowerCase();
    return { qNum, sub, headerText: m[0] };
  }

  // "6." / "6)"
  m = line.match(Q_PLAIN_RE);
  if (m) {
    const qNum = String(Number(m[1]));
    return { qNum, sub: null, headerText: m[0] };
  }

  return null;
}

export function extractExamQuestionsFromJson(obj) {
  const raw = normalizeLinesFromJson(obj);
  const lines = normalizeLines(raw);

  const out = [];
  let cur = null;
  let curSection = null;

  for (const rawLine of lines) {
    const line = String(rawLine).trim();
    if (!line) continue;
    if (shouldSkip(line)) continue;

    const sm = line.match(SECTION_RE);
    if (sm) {
      curSection = `Section ${sm[1].toUpperCase()}`;
      continue;
    }

    const header = parseHeader(line);
    if (header) {
      if (cur) out.push(cur);

      const { qNum, sub, headerText } = header;
      const qId = sub ? `${qNum}${sub}` : qNum;

      cur = { section: curSection, qNum, sub, qId, text: "" };

      // Remove header token from the line to keep only question text
      let rest = line.slice(headerText.length).trim();

      // Also remove a leading "Question X" if another form was present
      rest = rest.replace(/^\s*Question\s+\d{1,2}\b/i, "").trim();
      // Remove leading "Q6" if present
      rest = rest.replace(/^\s*Q\s*\d{1,2}\b/i, "").trim();
      // Remove leading numeric "6." if present
      rest = rest.replace(/^\s*\d{1,2}\s*[.)]?\s*/, "").trim();

      if (rest) cur.text = rest;
      continue;
    }

    if (!cur) continue;

    cur.text += (cur.text ? " " : "") + line;
  }

  if (cur) out.push(cur);

  // Final clean
  return out.map((q) => ({
    ...q,
    text: String(q.text || "").replace(/\s+/g, " ").trim(),
  }));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const inIdx = args.indexOf("--in");
  const outIdx = args.indexOf("--out");
  if (inIdx === -1 || !args[inIdx + 1]) {
    console.error("Usage: node exam_questions.mjs --in exam.json --out exam_questions.json");
    process.exit(1);
  }
  const inPath = args[inIdx + 1];
  const outPath = outIdx !== -1 && args[outIdx + 1] ? args[outIdx + 1] : "exam_questions.json";
  const obj = JSON.parse(fs.readFileSync(inPath, "utf-8"));
  const questions = extractExamQuestionsFromJson(obj);
  fs.writeFileSync(outPath, JSON.stringify(questions, null, 2), "utf-8");
  console.log(`Wrote ${questions.length} questions -> ${outPath}`);
}
