import { parseExamQuestions } from "./regexQuestionParser.js";
import { parseMarkingGuide } from "./regexMarkingGuideParser.js";
import { extractPdfText as extractTextFromPdf } from "./pdfTextParser.js";
import { needsVision } from "./visionGate.js";
import { extractDiagramsForPage } from "./diagramExtractor.js";

/**
 * Build assessment using deterministic parsing first.
 * NO AI enrichment in this version.
 */
export async function buildAssessmentHybrid({
  examPdfBuffer,
  markingPdfBuffer,
  title,
  subject,
  // optional: { [questionNumber]: { page: number } }
  pageMap = {},
}) {
  /* =========================
     1. Extract raw text
     ========================= */

  const examText = await extractTextFromPdf(examPdfBuffer);
  const markingText = markingPdfBuffer ? await extractTextFromPdf(markingPdfBuffer) : "";

  if (!examText) throw new Error("Failed to extract text from exam PDF");

  /* =========================
     2. Deterministic parsing
     ========================= */

  const questionSkeletons = parseExamQuestions(examText);
  if (!questionSkeletons.length) throw new Error("No questions detected in exam PDF");

  const rubricIndex = parseMarkingGuide(markingText || "");
  inheritSharedRubrics(questionSkeletons, rubricIndex);

  /* =========================
     3. Attach rubrics + classify
     ========================= */

  const mergedQuestions = questionSkeletons.map((q) => {
    const rubric = rubricIndex[q.number] || null;

    // Determine type using BOTH prompt + rubric (rubric MCQ key is authoritative)
    const type = inferQuestionType(q, rubric);

    // Extract structured choices (if any)
    const { stem, choices } = (type === "mcq" || type === "multi_select" || type === "true_false")
      ? splitChoicesFromPrompt(q.prompt)
      : { stem: q.prompt, choices: [] };

    const maxPoints =
      (rubric && Number.isFinite(rubric.maxPoints) ? rubric.maxPoints : null) ??
      (Number.isFinite(q.maxPoints) ? q.maxPoints : null) ??
      (type === "mcq" || type === "true_false" ? 1 : 1);

    // MCQ correctness only from rubric (or left null)
    const correctChoiceIndex =
      typeof rubric?.correctChoiceIndex === "number" ? rubric.correctChoiceIndex : null;

    // Multi-select correctness may be added later (e.g. correctChoiceIndices: [..])
    // Keep deterministic: do NOT guess.
    const correctChoiceIndices = Array.isArray(rubric?.correctChoiceIndices)
      ? rubric.correctChoiceIndices
      : null;

    const criteriaText = rubric?.criteriaText || "";
    const sampleAnswer = rubric?.sampleAnswer || "";

    return {
      number: q.number,
      label: q.label,

      // stem only (choices removed if found)
      prompt: cleanInlineChoiceArtifacts(stem),

      // for MCQ / multi_select / T/F
      choices,

      type,
      maxPoints,

      rubric: criteriaText,
      markingGuide: {
        criteriaText,
        sampleAnswer,
        alsoAccept: [],
      },

      // correctness
      correctChoiceIndex,      // single-answer MCQ
      correctChoiceIndices,    // multi-select (only if MG provides it)

      rubricSource: rubric ? (rubric.rubricSource || rubric.source || "official") : "missing",
      structureSource: q.structureSource,
      confidence: q.confidence,

      needsReview: !rubric || type === "unknown",
    };
  });

  /* =========================
     4. Diagram extraction (hard-gated)
     =========================
     IMPORTANT: Do NOT call vision unless we have a real page number.
     This avoids accidental cost explosions.
  */

  for (const q of mergedQuestions) {
    const meta = pageMap[q.number];
    const hasPage = meta && Number.isFinite(meta.page) && meta.page > 0;

    if (hasPage && needsVision(q, meta)) {
      try {
        q.diagrams = await extractDiagramsForPage(examPdfBuffer, meta.page);
      } catch (e) {
        console.warn(`Diagram extraction failed for ${q.number}`, e);
        q.diagrams = [];
        q.needsReview = true;
      }
    } else {
      q.diagrams = [];
    }
  }

  /* =========================
     5. Final payload
     ========================= */

  return {
    title: title || "Imported assessment",
    subject: subject || "",
    questions: mergedQuestions,
  };
}

/* =========================
   HELPERS
   ========================= */

function inferQuestionType(q, rubric) {
  const p = String(q.prompt || "");

  // If MG provided an MCQ key, that is authoritative.
  if (typeof rubric?.correctChoiceIndex === "number") return "mcq";

  // Multi-select phrasing
  if (/\b(select|choose)\s+(two|three|2|3|4)\b/i.test(p) && looksLikeChoices(p)) {
    return "multi_select";
  }

  // True/False
  if (/\b(true|false)\b/i.test(p) && looksLikeTrueFalse(p)) {
    return "true_false";
  }

  // Single-choice MCQ patterns
  if (looksLikeChoices(p) && (mentionsWhichFollowing(p) || hasOptionLabels(p))) {
    return "mcq";
  }

  // Numeric / response instructions (still basically short)
  if (/\b(round|correct to|decimal places|significant figures|nearest)\b/i.test(p)) {
    return "numeric";
  }

  // Extended vs short heuristic
  if (p.length > 250) return "extended";
  if (p.length > 0) return "short";

  return "unknown";
}

function mentionsWhichFollowing(p) {
  return /which of the following/i.test(p) || /which statement/i.test(p);
}

function hasOptionLabels(p) {
  // common MCQ formats: "A)", "B)", "C)", "D)" or "A." "B." ...
  return /\bA[\)\.]\s+/.test(p) && /\bB[\)\.]\s+/.test(p) && /\bC[\)\.]\s+/.test(p);
}

function looksLikeChoices(p) {
  // must have at least A and B labels
  return /\bA[\)\.]\s+/.test(p) && /\bB[\)\.]\s+/.test(p);
}

function looksLikeTrueFalse(p) {
  // matches "True / False" or options clearly listed
  return /\bTrue\b.*\bFalse\b/i.test(p) || /\bT\s*\/\s*F\b/i.test(p);
}

/**
 * Extract choices from a flattened prompt.
 * Supports:
 * - "A) ... B) ... C) ... D) ..."
 * - "A. ... B. ... C. ... D. ..."
 *
 * Returns:
 * { stem: "...", choices: ["...", "...", "...", "..."] }
 * If no valid 4-choice pattern found, returns stem=original, choices=[]
 */
function splitChoicesFromPrompt(prompt) {
  const text = String(prompt || "").replace(/\s+/g, " ").trim();
  if (!text) return { stem: "", choices: [] };

  // Normalize labels to a single style for parsing
  // We'll parse based on positions of A/B/C/D labels.
  const labelRe = /\b([ABCD])[\)\.]\s+/g;

  const matches = [];
  let m;
  while ((m = labelRe.exec(text)) !== null) {
    matches.push({ letter: m[1], index: m.index, after: labelRe.lastIndex });
  }

  // Need at least A and B and ideally A,B,C,D
  const letters = matches.map(x => x.letter);
  const hasA = letters.includes("A");
  const hasB = letters.includes("B");
  const hasC = letters.includes("C");
  const hasD = letters.includes("D");
  if (!(hasA && hasB && hasC && hasD)) {
    // Special-case True/False as 2-choice
    if (/\bTrue\b.*\bFalse\b/i.test(text)) {
      return {
        stem: text,
        choices: ["True", "False"],
      };
    }
    return { stem: text, choices: [] };
  }

  // Sort by occurrence
  matches.sort((a, b) => a.index - b.index);

  // Build segments between labels
  const segments = {};
  for (let i = 0; i < matches.length; i++) {
    const cur = matches[i];
    const next = matches[i + 1];
    const start = cur.after;
    const end = next ? next.index : text.length;
    segments[cur.letter] = text.slice(start, end).trim();
  }

  // Stem is everything before first label
  const firstLabelPos = matches[0].index;
  const stem = text.slice(0, firstLabelPos).trim();

  const choices = ["A", "B", "C", "D"].map(L => segments[L]).filter(Boolean);
  if (choices.length !== 4) return { stem: text, choices: [] };

  return { stem, choices };
}

/**
 * Some PDFs embed weird punctuation around choices.
 * Clean the stem a bit without changing meaning.
 */
function cleanInlineChoiceArtifacts(stem) {
  return String(stem || "")
    .replace(/\s+/g, " ")
    .replace(/\.{6,}/g, " ") // long dot runs
    .trim();
}

/**
 * Shared rubric inheritance:
 * - If rubric exists for parent "14"
 * - And question "14a" has no rubric
 * - Then "14a" inherits parent's rubric and is marked rubricSource="shared"
 */
function inheritSharedRubrics(questions, rubricIndex) {
  const byParent = {};

  for (const q of questions) {
    const m = String(q.number || "").match(/^(\d+)/);
    if (!m) continue;
    const parent = m[1];
    byParent[parent] = byParent[parent] || [];
    byParent[parent].push(q);
  }

  for (const parent of Object.keys(byParent)) {
    const parentRubric = rubricIndex[parent];
    if (!parentRubric) continue;

    for (const q of byParent[parent]) {
      if (rubricIndex[q.number]) continue;

      rubricIndex[q.number] = {
        ...parentRubric,
        rubricSource: "shared",
      };
    }
  }
}
