// backend/routes/assessments.js
import express from "express";
import fs from "fs/promises";
import multer from "multer";

import Assessment from "../models/Assessment.js";
import Submission from "../models/Submission.js";
import { buildAssessmentFromText } from "../ai/assessmentImport.js";
import pdfParse from "pdf-parse";

// ✅ Auth (fix CJS->ESM mismatch by importing as ESM)
import { requireAuth } from "./middleware.js";

const router = express.Router();
const upload = multer({ dest: "uploads/" });

// Protect all routes
router.use(requireAuth);

/**
 * POST /assessments/import
 * JSON import
 */
router.post("/import", async (req, res) => {
  try {
    const { title, subject, date, questions } = req.body;

    if (!title || !Array.isArray(questions) || questions.length === 0) {
      return res
        .status(400)
        .json({ error: "title and non-empty questions[] are required" });
    }

    const assessment = await Assessment.create({
      teacherId: req.teacherId,
      classroomId: req.body.classroomId,
      title,
      subject,
      date,
      questions,
    });

    res.json(assessment);
  } catch (err) {
    console.error("Error importing assessment:", err);
    res.status(500).json({ error: "Failed to import assessment" });
  }
});

/**
 * POST /assessments/import/pdf
 * multipart/form-data:
 *   - paper   : exam paper PDF (required)
 *   - marking : marking guidelines PDF (optional)
 *   - title   : string
 *   - subject : string
 */
router.post(
  "/import/pdf",
  upload.fields([
    { name: "paper", maxCount: 1 },
    { name: "marking", maxCount: 1 },
  ]),
  async (req, res) => {
    try {
      const { title, subject, classroomId } = req.body;
      const paperFile = req.files?.paper?.[0];
      const markingFile = req.files?.marking?.[0];

      if (!paperFile) {
        return res.status(400).json({ error: "paper PDF is required" });
      }

      // Extract text from PDFs using pdf-parse (more reliable than vision)
      const paperBuf = await fs.readFile(paperFile.path);
      const paperParsed = await pdfParse(paperBuf);
      const paperText = paperParsed.text || "";

      // Extract marking guidelines text if provided
      let markingText = "";
      if (markingFile) {
        const markingBuf = await fs.readFile(markingFile.path);
        const markingParsed = await pdfParse(markingBuf);
        markingText = markingParsed.text || "";
      }

      console.log(`[Assessment Import] Paper: ${paperText.length} chars, Marking: ${markingText.length} chars`);

      // Use text-based AI import
      const aiAssessment = await buildAssessmentFromText({
        title: title || "Imported exam",
        subject,
        paperText,
        markingGuidelinesText: markingText,
      });

      if (!aiAssessment || !Array.isArray(aiAssessment.questions)) {
        return res
          .status(500)
          .json({ error: "AI did not return a valid questions[] array" });
      }

      const assessment = await Assessment.create({
        teacherId: req.teacherId,
        classroomId,
        title: aiAssessment.title || title || "Imported exam",
        subject: aiAssessment.subject || subject,
        questions: aiAssessment.questions,
      });

      res.json(assessment);
    } catch (err) {
      console.error("Error importing assessment from PDF:", err);
      res.status(500).json({ error: "Failed to import assessment from PDF" });
    }
  }
);

/**
 * GET /assessments
 */
router.get("/", async (req, res) => {
  const query = { teacherId: req.teacherId };
  if (req.query.classroomId) {
    query.classroomId = req.query.classroomId;
  }
  const assessments = await Assessment.find(query)
    .sort({ createdAt: -1 })
    .select("title subject date");
  res.json(assessments);
});


/**
 * GET /assessments/:id
 */
router.get("/:id", async (req, res) => {
  try {
    const assessment = await Assessment.findOne({
      _id: req.params.id,
      teacherId: req.teacherId,
    });

    if (!assessment) return res.status(404).json({ error: "Not found" });
    res.json(assessment);
  } catch (err) {
    console.error("Error fetching assessment:", err);
    res.status(500).json({ error: "Failed to fetch assessment" });
  }
});

// update (PATCH)
router.patch("/:id", async (req, res) => {
  try {
    const { title, subject, questions } = req.body;

    const assessment = await Assessment.findOne({
      _id: req.params.id,
      teacherId: req.teacherId,
    });

    if (!assessment) return res.status(404).json({ error: "Not found" });

    if (typeof title === "string") assessment.title = title;
    if (typeof subject === "string") assessment.subject = subject;

    if (Array.isArray(questions)) {
      // Normalize + harden against UI sending "MCQ"/"Short"/etc
      const normalized = questions.map((q) => {
        const qq = { ...q };

        if (typeof qq.type === "string") {
          const t = qq.type.trim().toLowerCase();
          // keep only allowed values
          qq.type = ["mcq", "short", "extended"].includes(t) ? t : "short";
        }

        // Ensure markingGuide shape exists (optional but helps avoid undefined issues)
        if (qq.markingGuide && typeof qq.markingGuide === "object") {
          qq.markingGuide = {
            criteriaText: qq.markingGuide.criteriaText ?? "",
            sampleAnswer: qq.markingGuide.sampleAnswer ?? "",
            alsoAccept: Array.isArray(qq.markingGuide.alsoAccept)
              ? qq.markingGuide.alsoAccept
              : [],
          };
        }

        return qq;
      });

      assessment.questions = normalized;
    }

    await assessment.save();
    res.json(assessment);
  } catch (err) {
    console.error("PATCH /assessments/:id failed:", err);

    // Return useful error instead of generic 500
    if (err?.name === "ValidationError") {
      return res.status(400).json({ error: err.message });
    }

    res.status(500).json({ error: "Failed to update assessment" });
  }
});



/**
 * GET /assessments/:id/results.csv
 * Export per-student totals for this assessment as CSV.
 */
router.get("/:id/results.csv", async (req, res) => {
  try {
    const assessmentId = req.params.id;

    // Ownership check
    const assessment = await Assessment.findOne({
      _id: assessmentId,
      teacherId: req.teacherId,
    });

    if (!assessment) {
      return res.status(404).json({ error: "Not found" });
    }

    const submissions = await Submission.find({
      assessment: assessmentId,
      teacherId: req.teacherId,
    })
      .populate("student")
      .sort({ createdAt: 1 })
      .lean();

    const header = ["StudentName", "StudentId", "TotalScore", "TotalMax", "Percentage"];

    const rows = submissions.map((s) => [
      (s.student?.name || "").replaceAll(",", " "),
      String(s.student?._id || ""),
      s.totalScore ?? 0,
      s.totalMax ?? 0,
      s.percentage ?? 0,
    ]);

    const lines = [header.join(","), ...rows.map((r) => r.join(","))];

    res.setHeader("Content-Type", "text/csv");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="assessment-${assessmentId}-results.csv"`
    );
    res.send(lines.join("\n"));
  } catch (err) {
    console.error("Error exporting results CSV:", err);
    res.status(500).json({ error: "Failed to export results" });
  }
});

export default router;

