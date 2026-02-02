// backend/routes/marking.js
import express from "express";
import { gradeAnswer } from "../ai/marking.js";
import { identifyAndExtract } from "../ai/batchMarking.js";
import { extractStudentAnswers, validateFileSize, MAX_FILE_SIZE } from "../ai/pdfVision.js";
import Assessment from "../models/Assessment.js";
import Student from "../models/Student.js";
import Submission from "../models/Submission.js";
import { requireAuth } from "./middleware.js";

// File handling deps
import fs from "fs/promises";
import fsSync from "fs";
import multer from "multer";

const router = express.Router();
router.use(requireAuth);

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

      const results = [];

      for (const file of files) {
        try {
          const buf = await fs.readFile(file.path);
          // For now assuming image/jpeg, but could detect from file.mimetype
          const extraction = await identifyAndExtract(buf, assessment, students, file.mimetype);

          results.push({
            filename: file.originalname,
            extraction,
            status: "success",
          });

          // Cleanup
          await fs.unlink(file.path).catch(() => { });
        } catch (fileErr) {
          console.error(`Error processing file ${file.originalname}:`, fileErr);
          results.push({
            filename: file.originalname,
            error: fileErr.message,
            status: "error",
          });
        }
      }

      return res.json({ results });
    } catch (err) {
      console.error("Error in batch marking route:", err);
      return res.status(500).json({ error: "Batch processing failed" });
    }
  }
);

export default router;
