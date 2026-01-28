// backend/routes/assessments.js
import express from "express";
import fs from "fs/promises";
import path from "path";
import os from "os";
import crypto from "crypto";
import multer from "multer";
import { spawn } from "child_process";
import Assessment from "../models/Assessment.js";
import Submission from "../models/Submission.js";
import { buildAssessmentHybrid } from "../ai/assessmentImport.js";
import { buildAssessmentDeterministic } from "../ai/hscDeterministicImport.js";

// ✅ Auth
import { requireAuth } from "./middleware.js";

const router = express.Router();

// ---------------------------
// Cloud Run safe upload dir
// ---------------------------
const TMP_UPLOADS = process.env.UPLOAD_DIR || path.join(os.tmpdir(), "uploads");

// Multer storing directly to /tmp
const upload = multer({ dest: path.join(os.tmpdir(), "uploads") });


// ---------------------------
// Deterministic pipeline paths
// ---------------------------
const ROUTES_DIR = path.dirname(new URL(import.meta.url).pathname);
const BACKEND_DIR = path.resolve(ROUTES_DIR, ".."); // backend/
const HSC_DIR = path.join(BACKEND_DIR, "hsc");

const HSC_PY = path.join(HSC_DIR, "python", "extract_pdf_text.py");
const HSC_PARSE_MG = path.join(HSC_DIR, "node", "parse_marking_guide.mjs");
const HSC_PARSE_EXAM = path.join(HSC_DIR, "node", "exam_questions.mjs");

const TMP_HSC = process.env.HSC_TMP_DIR || path.join(os.tmpdir(), "hsc");

// Prefer venv python if you set PYTHON_BIN, else python3
const PYTHON_BIN = process.env.PYTHON_BIN || "python3";

function runCmd(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      stdio: ["ignore", "pipe", "pipe"],
      ...opts,
    });

    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (d) => (stdout += d.toString()));
    child.stderr.on("data", (d) => (stderr += d.toString()));

    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else {
        const err = new Error(
          `Command failed: ${cmd} ${args.join(" ")} (exit ${code})\n${stderr}`
        );
        err.code = code;
        err.stdout = stdout;
        err.stderr = stderr;
        reject(err);
      }
    });
  });
}

function toQuestionFormat(examQuestions, rubricMap) {
  // Your DB expects:
  // { number, prompt, type, points, markingGuide: {criteriaText, sampleAnswer, alsoAccept} }
  return (examQuestions || []).map((q) => {
    const key = String(q.qNum); // basic mapping: "6", "7", etc
    const r = rubricMap?.[key] || null;

    return {
      number: q.qNum,
      section: q.section || null,
      prompt: q.text || "",
      type: "extended",
      points: r?.maxPoints ?? null,
      markingGuide: {
        criteriaText: r?.criteriaText ?? "",
        sampleAnswer: r?.sampleAnswer ?? "",
        alsoAccept: [],
      },
    };
  });
}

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
 *
 * Uses deterministic pipeline on deploy.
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

      const paperBuf = await fs.readFile(paperFile.path);
      const markingBuf = markingFile ? await fs.readFile(markingFile.path) : null;

      // 1) Try deterministic pipeline first
      try {
        console.log(`[Assessment Import] Trying deterministic HSC pipeline...`);

        const parsed = await buildAssessmentDeterministic({
          examPdfBuffer: paperBuf,
          markingPdfBuffer: markingBuf,
          title: title || "Imported exam",
          subject: subject || "",
        });

        // Must match schema expectations
        if (!parsed || !Array.isArray(parsed.questions) || parsed.questions.length === 0) {
          throw new Error("Deterministic pipeline returned empty questions[]");
        }

        const assessment = await Assessment.create({
          teacherId: req.teacherId,
          classroomId,
          title: parsed.title || title || "Imported exam",
          subject: parsed.subject || subject,
          questions: parsed.questions,
        });

        console.log(`[Assessment Import] Deterministic import succeeded.`);
        return res.json(assessment);
      } catch (detErr) {
        console.error(
          `Deterministic /import/pdf failed: ${detErr?.message || detErr}`
        );
        console.log(`[Assessment Import] Falling back to AI hybrid import...`);
      }

      // 2) Fallback to your existing AI hybrid
      const parsed = await buildAssessmentHybrid({
        examPdfBuffer: paperBuf,
        markingPdfBuffer: markingBuf,
        title: title || "Imported exam",
        subject,
      });

      if (!parsed || !Array.isArray(parsed.questions)) {
        return res
          .status(500)
          .json({ error: "AI did not return a valid questions[] array" });
      }

      const assessment = await Assessment.create({
        teacherId: req.teacherId,
        classroomId,
        title: parsed.title || title || "Imported exam",
        subject: parsed.subject || subject,
        questions: parsed.questions,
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
  if (req.query.classroomId) query.classroomId = req.query.classroomId;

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
      const normalized = questions.map((q) => {
        const qq = { ...q };

        if (typeof qq.type === "string") {
          const t = qq.type.trim().toLowerCase();
          qq.type = ["mcq", "short", "extended"].includes(t) ? t : "short";
        }

        if (qq.markingGuide && typeof qq.markingGuide === "object") {
          qq.markingGuide = {
            criteriaText: qq.markingGuide.criteriaText ?? "",
            sampleAnswer: qq.markingGuide.sampleAnswer ?? "",
            alsoAccept: Array.isArray(qq.markingGuide.alsoAccept) ? qq.markingGuide.alsoAccept : [],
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
    if (err?.name === "ValidationError") return res.status(400).json({ error: err.message });
    res.status(500).json({ error: "Failed to update assessment" });
  }
});

/**
 * GET /assessments/:id/results.csv
 */
router.get("/:id/results.csv", async (req, res) => {
  try {
    const assessmentId = req.params.id;

    const assessment = await Assessment.findOne({
      _id: assessmentId,
      teacherId: req.teacherId,
    });

    if (!assessment) return res.status(404).json({ error: "Not found" });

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
    res.setHeader("Content-Disposition", `attachment; filename="assessment-${assessmentId}-results.csv"`);
    res.send(lines.join("\n"));
  } catch (err) {
    console.error("Error exporting results CSV:", err);
    res.status(500).json({ error: "Failed to export results" });
  }
});

export default router;
