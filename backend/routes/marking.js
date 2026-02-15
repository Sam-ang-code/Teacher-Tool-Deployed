// backend/routes/marking.js
import express from "express";
import { gradeAnswer } from "../ai/marking.js";
import { identifyAndExtract } from "../ai/batchMarking.js";
import { extractStudentAnswers, validateFileSize, MAX_FILE_SIZE } from "../ai/pdfVision.js";
import Assessment from "../models/Assessment.js";
import Student from "../models/Student.js";
import Submission from "../models/Submission.js";
import { requireAuth } from "./middleware.js";
import { assertPdf } from "../utils/validatePdf.js";

// File handling deps
import fs from "fs/promises";
import fsSync from "fs";
import multer from "multer";

const router = express.Router();
router.use(requireAuth);

// Concurrency limit for batch processing (balance speed vs memory/rate limits)
const BATCH_CONCURRENCY = 2;

/**
 * Helper: Run tasks with concurrency limit
 */
async function runWithConcurrency(items, taskFn, limit) {
  const results = [];
  const executing = new Set();

  for (const item of items) {
    const p = Promise.resolve().then(() => taskFn(item));
    results.push(p);

    executing.add(p);
    p.finally(() => executing.delete(p));

    if (executing.size >= limit) {
      await Promise.race(executing);
    }
  }

  return Promise.all(results);
}

// Cloud Run-safe upload dir (only /tmp is writable)
const uploadDir = "/tmp/uploads";
if (!fsSync.existsSync(uploadDir)) {
  fsSync.mkdirSync(uploadDir, { recursive: true });
}

// File size limit for uploads (25MB)
const upload = multer({
  dest: uploadDir,
  limits: { fileSize: MAX_FILE_SIZE }
});

/**
 * Import student answers from PDF using GPT-4o Vision
 * POST /marking/assessment/:assessmentId/student/:studentId/import/pdf
 * multipart/form-data:
 *   - answersPdf: PDF file (required)
 *
 * Returns:
 * { answers: [string, ...], pageCount: number, anyFilled: boolean }
 */
router.post(
  "/assessment/:assessmentId/student/:studentId/import/pdf",
  upload.single("answersPdf"),
  async (req, res) => {
    let filePath = null;

    try {
      const { assessmentId } = req.params;
      const file = req.file;

      if (!file) {
        return res.status(400).json({ error: "answersPdf is required" });
      }

      filePath = file.path;

      // Validate file size
      try {
        validateFileSize(file.size);
      } catch (sizeErr) {
        await fs.unlink(filePath).catch(() => { });
        return res.status(413).json({ error: sizeErr.message });
      }

      const assessment = await Assessment.findOne({
        _id: assessmentId,
        teacherId: req.teacherId,
      });

      if (!assessment) {
        await fs.unlink(filePath).catch(() => { });
        return res.status(404).json({ error: "Assessment not found" });
      }

      // Read PDF and extract answers using Vision AI
      const buf = await fs.readFile(filePath);

      // Validate file is actually a PDF (magic bytes)
      try {
        assertPdf(buf);
      } catch (e) {
        await fs.unlink(filePath).catch(() => { });
        return res.status(400).json({ error: e.message });
      }

      const result = await extractStudentAnswers(buf, assessment);

      // Cleanup temp upload
      await fs.unlink(filePath).catch(() => { });

      return res.json({
        answers: result.answers,
        answersByNumber: result.answersByNumber || {},
        pageCount: result.pageCount,
        anyFilled: result.anyFilled,
      });
    } catch (err) {
      // Ensure cleanup on error
      if (filePath) {
        await fs.unlink(filePath).catch(() => { });
      }
      console.error("Import student answers PDF failed:", err);

      // Return user-friendly error messages
      const message = err.message || "Failed to import student answers from PDF";
      return res.status(500).json({ error: message });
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

    // Use upsert to handle re-grading: update existing submission or create new one
    const submission = await Submission.findOneAndUpdate(
      { teacherId: req.teacherId, student: studentId, assessment: assessmentId },
      {
        answers: gradedAnswers,
        totalScore,
        totalMax,
        percentage,
        updatedAt: new Date(),
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    return res.json(submission);
  } catch (err) {
    console.error("Error in assessment marking route:", err);
    return res.status(500).json({ error: "Failed to grade assessment" });
  }
});

// Concurrency limit for batch grading (independent of identification)
const GRADE_CONCURRENCY = 4;

/**
 * Helper: Grade a single student's answers (reusable logic)
 */
async function gradeStudentAnswers(teacherId, assessmentId, studentId, answers, assessment) {
  let totalScore = 0;
  let totalMax = 0;
  const gradedAnswers = [];

  for (let i = 0; i < assessment.questions.length; i++) {
    const q = assessment.questions[i];
    const answerText = answers[i] || "";
    const maxPoints = q.maxPoints ?? 1;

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
      prompt: q.prompt,
      rubric: q.rubric,
      maxPoints,
      type: q.type,
      answer: answerText,
      aiScore: result.score,
      aiGrade: result.grade,
      aiFeedback: result.feedback,
      awardedPoints,
      aiConfidence: result.confidence,
      rubricSnapshot: { criteriaText, sampleAnswer, alsoAccept, legacyRubric: rubricText },
    });
  }

  const percentage = totalMax > 0 ? Math.round((totalScore / totalMax) * 100) : 0;

  const submission = await Submission.findOneAndUpdate(
    { teacherId, student: studentId, assessment: assessmentId },
    { answers: gradedAnswers, totalScore, totalMax, percentage, updatedAt: new Date() },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  return submission;
}

/**
 * Batch finalize and grade multiple students in parallel
 * POST /marking/assessment/:assessmentId/batch-finalize
 * body: { submissions: [{ studentId, answers: [...] }, ...] }
 */
router.post("/assessment/:assessmentId/batch-finalize", async (req, res) => {
  try {
    const { assessmentId } = req.params;
    const { submissions } = req.body;

    if (!Array.isArray(submissions) || submissions.length === 0) {
      return res.status(400).json({ error: "submissions array is required" });
    }

    const assessment = await Assessment.findOne({
      _id: assessmentId,
      teacherId: req.teacherId,
    });

    if (!assessment) {
      return res.status(404).json({ error: "Assessment not found" });
    }

    // Grade all students with controlled concurrency (4 at a time)
    const results = await runWithConcurrency(
      submissions,
      async (sub) => {
        try {
          if (!sub.studentId || !Array.isArray(sub.answers)) {
            return { studentId: sub.studentId, status: "error", error: "Invalid submission data" };
          }

          const submission = await gradeStudentAnswers(
            req.teacherId,
            assessmentId,
            sub.studentId,
            sub.answers,
            assessment
          );

          return {
            studentId: sub.studentId,
            status: "success",
            submissionId: submission._id,
            totalScore: submission.totalScore,
            totalMax: submission.totalMax,
            percentage: submission.percentage,
          };
        } catch (err) {
          console.error(`Error grading student ${sub.studentId}:`, err);
          return { studentId: sub.studentId, status: "error", error: err.message };
        }
      },
      GRADE_CONCURRENCY
    );

    const successCount = results.filter(r => r.status === "success").length;
    const errorCount = results.filter(r => r.status === "error").length;

    return res.json({
      results,
      summary: { total: results.length, success: successCount, errors: errorCount }
    });
  } catch (err) {
    console.error("Error in batch-finalize route:", err);
    return res.status(500).json({ error: "Batch grading failed" });
  }
});

/**
 * Batch process student papers
 * POST /marking/assessment/:assessmentId/batch
 * multipart/form-data:
 *   - papers: array of files (images/PDFs)
 */
router.post(
  "/assessment/:assessmentId/batch",
  upload.array("papers", 50),
  async (req, res) => {
    try {
      const { assessmentId } = req.params;
      const files = req.files;

      if (!files || files.length === 0) {
        return res.status(400).json({ error: "No files uploaded" });
      }

      const assessment = await Assessment.findOne({
        _id: assessmentId,
        teacherId: req.teacherId,
      });

      if (!assessment) {
        return res.status(404).json({ error: "Assessment not found" });
      }

      const students = await Student.find({
        teacherId: req.teacherId,
        classroomId: assessment.classroomId,
      });

      // Process files with controlled concurrency (2 at a time)
      const results = await runWithConcurrency(
        files,
        async (file) => {
          try {
            const buf = await fs.readFile(file.path);
            const extraction = await identifyAndExtract(buf, assessment, students, file.mimetype);

            // Cleanup
            await fs.unlink(file.path).catch(() => { });

            return {
              filename: file.originalname,
              extraction,
              status: "success",
            };
          } catch (fileErr) {
            console.error(`Error processing file ${file.originalname}:`, fileErr);
            // Cleanup on error too
            await fs.unlink(file.path).catch(() => { });
            return {
              filename: file.originalname,
              error: fileErr.message,
              status: "error",
            };
          }
        },
        BATCH_CONCURRENCY
      );

      return res.json({ results });
    } catch (err) {
      console.error("Error in batch marking route:", err);
      return res.status(500).json({ error: "Batch processing failed" });
    }
  }
);

export default router;
