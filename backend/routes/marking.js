// backend/routes/marking.js
import express from "express";
import { gradeAnswer } from "../ai/marking.js";
import Assessment from "../models/Assessment.js";
import Submission from "../models/Submission.js";
import { requireAuth } from "./middleware.js";

// PDF import deps
import fs from "fs/promises";
import fsSync from "fs";
import multer from "multer";
import pdfParse from "pdf-parse-debugging-disabled";

const router = express.Router();
router.use(requireAuth);

// Cloud Run-safe upload dir (only /tmp is writable)
const uploadDir = "/tmp/uploads";
if (!fsSync.existsSync(uploadDir)) {
  fsSync.mkdirSync(uploadDir, { recursive: true });
}
const upload = multer({ dest: uploadDir });

/**
 * Import student answers from PDF
 * POST /marking/assessment/:assessmentId/student/:studentId/import/pdf
 * multipart/form-data:
 *   - answersPdf: PDF file (required)
 *
 * Returns:
 * { answers: [string, ...], extractedText: string, foundCount: number, anyFilled: boolean }
 */
router.post(
  "/assessment/:assessmentId/student/:studentId/import/pdf",
  upload.single("answersPdf"),
  async (req, res) => {
    try {
      const { assessmentId } = req.params;
      const file = req.file;

      if (!file) {
        return res.status(400).json({ error: "answersPdf is required" });
      }

      const assessment = await Assessment.findOne({
        _id: assessmentId,
        teacherId: req.teacherId,
      });

      if (!assessment) {
        return res.status(404).json({ error: "Assessment not found" });
      }

      const buf = await fs.readFile(file.path);
      const parsed = await pdfParse(buf);
      const text = (parsed?.text || "").replace(/\r/g, "\n");

      const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

      function markerCandidates(q, index) {
        const label = (q.label || "").trim();
        const num = String(index + 1);
        const c = [];

        if (label) {
          c.push(label, `${label}.`, `${label})`, `Q${label}`, `Q${label}.`);
        }

        c.push(num, `${num}.`, `${num})`, `Q${num}`, `Q${num}.`);

        return [...new Set(c.map((x) => String(x).trim()).filter(Boolean))];
      }

      const lower = text.toLowerCase();

      // Find question header positions in the extracted PDF text
      const hits = assessment.questions
        .map((q, i) => {
          for (const m of markerCandidates(q, i)) {
            // try to match at start of a line
            const re = new RegExp(`(^|\\n)\\s*${esc(m)}\\b`, "i");
            const match = re.exec(lower);
            if (match) {
              // match.index points to start of match (might include \n); good enough for slicing
              return { qIndex: i, idx: match.index, marker: m };
            }
          }
          return null;
        })
        .filter(Boolean)
        .sort((a, b) => a.idx - b.idx);

      const answers = new Array(assessment.questions.length).fill("");

      // Fallback: single-question assessments (e.g., essay) without detectable headers
      if (hits.length === 0 && assessment.questions.length === 1) {
        answers[0] = text.trim();
      }

      // Slice text between detected headers
      for (let i = 0; i < hits.length; i++) {
        const cur = hits[i];
        const next = hits[i + 1];

        const start = cur.idx;
        const end = next ? next.idx : text.length;

        let chunk = text.slice(start, end);

        // Remove marker from beginning
        const rm = new RegExp(`(^|\\n)\\s*${esc(cur.marker)}\\b\\s*`, "i");
        chunk = chunk.replace(rm, "\n");

        // Clean extra whitespace
        chunk = chunk.replace(/\n{3,}/g, "\n\n").trim();

        answers[cur.qIndex] = chunk;
      }

      // Cleanup temp upload
      await fs.unlink(file.path).catch(() => {});

      const anyFilled = answers.some((a) => (a || "").trim().length > 0);

      return res.json({
        answers,
        extractedText: text,
        foundCount: hits.length,
        anyFilled,
      });
    } catch (err) {
      console.error("Import student answers PDF failed:", err);
      return res.status(500).json({ error: "Failed to import student answers from PDF" });
    }
  }
);

/**
 * Single-question marking (used by "Marking assistant" page)
 * POST /marking
 * body:
 * {
 *   question, answer,
 *   maxPoints?, questionType?,
 *   criteriaText?, sampleAnswer?, alsoAccept?, rubricText?
 * }
 */
router.post("/", async (req, res) => {
  try {
    const {
      question,
      answer,
      maxPoints = 1,
      questionType = "short",
      criteriaText,
      sampleAnswer,
      alsoAccept,
      rubricText,
    } = req.body;

    if (!question || !answer) {
      return res.status(400).json({ error: "question and answer are required" });
    }

    const result = await gradeAnswer({
      question,
      answer,
      maxPoints,
      questionType,
      criteriaText,
      sampleAnswer,
      alsoAccept,
      rubricText,
    });

    return res.json(result);
  } catch (err) {
    console.error("Error in single-question marking:", err);
    return res.status(500).json({ error: "Failed to grade answer" });
  }
});

/**
 * Whole-assessment marking for a student
 * POST /marking/assessment/:assessmentId/student/:studentId
 * body: { answers: [ "answer1", "answer2", ... ] }
 */
router.post("/assessment/:assessmentId/student/:studentId", async (req, res) => {
  try {
    const { assessmentId, studentId } = req.params;
    const { answers } = req.body;

    const assessment = await Assessment.findOne({
      _id: assessmentId,
      teacherId: req.teacherId,
    });

    if (!assessment) {
      return res.status(404).json({ error: "Assessment not found" });
    }

    if (!Array.isArray(answers)) {
      return res.status(400).json({ error: "answers must be an array of strings" });
    }

    if (answers.length !== assessment.questions.length) {
      return res.status(400).json({
        error: `Expected ${assessment.questions.length} answers, got ${answers.length}`,
      });
    }

    let totalScore = 0;
    let totalMax = 0;
    const gradedAnswers = [];

    for (let i = 0; i < assessment.questions.length; i++) {
      const q = assessment.questions[i];
      const answerText = answers[i] || "";
      const maxPoints = q.maxPoints ?? 1;

      // Prefer teacher-edited markingGuide fields; fallback to legacy q.rubric
      const criteriaText = q.markingGuide?.criteriaText || "";
      const sampleAnswer = q.markingGuide?.sampleAnswer || "";
      const alsoAccept = q.markingGuide?.alsoAccept || [];
      const rubricText = q.rubric || "";

      const result = await gradeAnswer({
        question: q.prompt,
        answer: answerText,
        maxPoints,
        questionType: q.type || "short",
        criteriaText,
        sampleAnswer,
        alsoAccept,
        rubricText,
      });

      const awardedPoints = result.awardedPoints;

      totalScore += awardedPoints;
      totalMax += maxPoints;

      gradedAnswers.push({
        questionIndex: i,

        // snapshot
        prompt: q.prompt,
        rubric: q.rubric,
        maxPoints,
        type: q.type,

        // student answer
        answer: answerText,

        // ai outputs
        aiScore: result.score,
        aiGrade: result.grade,
        aiFeedback: result.feedback,
        awardedPoints,

        // extra fields (safe if schema supports them)
        aiConfidence: result.confidence,
        rubricSnapshot: {
          criteriaText,
          sampleAnswer,
          alsoAccept,
          legacyRubric: rubricText,
        },
      });
    }

    const percentage = totalMax > 0 ? Math.round((totalScore / totalMax) * 100) : 0;

    const submission = await Submission.create({
      teacherId: req.teacherId,
      student: studentId,
      assessment: assessmentId,
      answers: gradedAnswers,
      totalScore,
      totalMax,
      percentage,
    });

    return res.json(submission);
  } catch (err) {
    console.error("Error in assessment marking route:", err);
    return res.status(500).json({ error: "Failed to grade assessment" });
  }
});

export default router;
