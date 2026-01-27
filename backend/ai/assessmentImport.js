import { parseExamQuestions } from "./regexQuestionParser.js";
import { parseMarkingGuide } from "./regexMarkingGuideParser.js";
import { extractTextFromPdf } from "../utils/pdfTextParser.js";
import { enrichQuestionsWithAI } from "./questionEnrichmentAI.js";
import { needsVision } from "./visionGate.js";
import { extractDiagramsForPage } from "./diagramExtractor.js";

/**
 * Build assessment using deterministic parsing first.
 * AI is ONLY used for enrichment or missing rubric.
 */
export async function buildAssessmentHybrid({
  examPdfBuffer,
  markingPdfBuffer,
  title,
  subject,
}) {
  /* =========================
     1. Extract raw text
     ========================= */

  const examText = await extractTextFromPdf(examPdfBuffer);
  const markingText = await extractTextFromPdf(markingPdfBuffer);

  if (!examText || !markingText) {
    throw new Error("Failed to extract text from PDFs");
  }

  /* =========================
     2. Deterministic parsing
     ========================= */

  const questionSkeletons = parseExamQuestions(examText);
  const rubricIndex = parseMarkingGuide(markingText);
  inheritSharedRubrics(questionSkeletons, rubricIndex);


  if (!questionSkeletons.length) {
    throw new Error("No questions detected in exam PDF");
  }

  /* =========================
     3. Attach rubrics deterministically
     ========================= */

  const mergedQuestions = questionSkeletons.map(q => {
    const rubric = rubricIndex[q.number] || null;

    return {
      number: q.number,
      label: q.label,
      prompt: q.prompt,
      type: inferQuestionType(q),
      maxPoints: rubric?.maxPoints ?? q.maxPoints ?? 1,

      rubric: rubric?.criteriaText || "",
      markingGuide: {
        criteriaText: rubric?.criteriaText || "",
        sampleAnswer: rubric?.sampleAnswer || "",
        alsoAccept: [],
      },

      correctChoiceIndex:
        typeof rubric?.correctChoiceIndex === "number"
          ? rubric.correctChoiceIndex
          : null,

      rubricSource: rubric ? "official" : "missing",
      structureSource: q.structureSource,
      confidence: q.confidence,

      needsReview: !rubric,
    };
  });

  /* =========================
     4. AI enrichment (ONLY if needed)
     ========================= */

  const questionsNeedingAI = mergedQuestions.filter(
    q => q.needsReview || q.type === "extended"
  );

  let enrichedMap = {};

  if (questionsNeedingAI.length > 0) {
    enrichedMap = await enrichQuestionsWithAI(questionsNeedingAI);
  }

  const finalQuestions = mergedQuestions.map(q => {
    const enriched = enrichedMap[q.number];

    if (!enriched) return q;

    return {
      ...q,
      rubric: q.rubric || enriched.rubric,
      markingGuide: {
        criteriaText:
          q.markingGuide.criteriaText || enriched.criteriaText,
        sampleAnswer:
          q.markingGuide.sampleAnswer || enriched.sampleAnswer,
        alsoAccept: enriched.alsoAccept || [],
      },
      rubricSource: q.rubricSource === "official" ? "official" : "assumed",
      needsReview: q.rubricSource !== "official",
    };
  });


  // Optional: page metadata map (safe default for now)
  const pageMap = {};

  for (const q of finalQuestions) {
    const meta = pageMap[q.number] || {};

    if (needsVision(q, meta)) {
      try {
        q.diagrams = await extractDiagramsForPage(
          examPdfBuffer,
          meta.page || 1
        );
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
    title,
    subject,
    questions: finalQuestions,
  };
}


/* =========================
   HELPERS
   ========================= */

function inferQuestionType(q) {
  const p = q.prompt;

  if (
    /\b(A\)|B\)|C\)|D\))/.test(p) ||
    /\boption\s+[ABCD]\b/i.test(p) ||
    /which of the following/i.test(p)
  ) {
    return "mcq";
  }

  if (p.length > 250) return "extended";
  return "short";
}

questions
  .filter(q => q.type === "mcq")
  .map(q => ({
    number: q.number,
    correctChoiceIndex: q.correctChoiceIndex,
    needsReview: q.needsReview,
  }));


function inheritSharedRubrics(questions, rubricIndex) {
  const byParent = {};

  // Group questions by parent number (e.g. 14a → 14)
  for (const q of questions) {
    const m = q.number.match(/^(\d+)/);
    if (!m) continue;

    const parent = m[1];
    byParent[parent] = byParent[parent] || [];
    byParent[parent].push(q);
  }

  for (const parent of Object.keys(byParent)) {
    const parentRubric = rubricIndex[parent];
    if (!parentRubric) continue;

    for (const q of byParent[parent]) {
      // Skip if this question already has its own rubric
      if (rubricIndex[q.number]) continue;

      rubricIndex[q.number] = {
        ...parentRubric,
        rubricSource: "shared",
      };
    }
  }
}
