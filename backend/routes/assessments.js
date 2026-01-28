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

// ✅ Auth
import { requireAuth } from "./middleware.js";

const router = express.Router();

// ---------------------------
// Cloud Run safe upload dir
// ---------------------------
const TMP_UPLOADS = process.env.UPLOAD_DIR || path.join(os.tmpdir(), "uploads");

// Multer storing directly to /tmp
const upload = multer({
  storage: multer.diskStorage({
    destination: async (req, file, cb) => {
      try {
        await fs.mkdir(TMP_UPLOADS, { recursive: true });
        cb(null, TMP_UPLOADS);
      } catch (e) {
        cb(e);
      }
    },
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname || ".pdf") || ".pdf";
      const id = crypto.randomBytes(8).toString("hex");
      cb(null, `${Date.now()}_${id}${ext}`);
    },
  }),
  limits: { fileSize: 30 * 1024 * 1024 },
});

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
    const { title, subject, classroomId } = req.body;
    const paperFile = req.files?.paper?.[0];
    const markingFile = req.files?.marking?.[0];

    if (!paperFile) {
      return res.status(400).json({ error: "paper PDF is required" });
    }

    const jobId = crypto.randomBytes(8).toString("hex");
    const workDir = path.join(TMP_HSC, `job_${Date.now()}_${jobId}`);

    const keepTmp = String(process.env.HSC_KEEP_TMP || "").toLowerCase() === "true";

    try {
      await fs.mkdir(workDir, { recursive: true });

      // Copy uploads into isolated job dir
      const examPdfPath = path.join(workDir, "exam.pdf");
      const mgPdfPath = path.join(workDir, "mg.pdf");

      await fs.copyFile(paperFile.path, examPdfPath);
      if (markingFile) await fs.copyFile(markingFile.path, mgPdfPath);

      const examJsonPath = path.join(workDir, "exam.json");
      const mgJsonPath = path.join(workDir, "mg.json");
      const examQuestionsOutPath = path.join(workDir, "exam_questions.json");
      const rubricOutPath = path.join(workDir, "rubric.json");

      // 1) Extract exam -> JSON
      await runCmd(PYTHON_BIN, [
        HSC_PY,
        "--pdf",
        examPdfPath,
        "--out",
        examJsonPath,
        "--ocr",
        "auto",
      ]);

      // 2) Parse exam questions
      await runCmd("node", [
        HSC_PARSE_EXAM,
        "--in",
        examJsonPath,
        "--out",
        examQuestionsOutPath,
      ]);

      // 3) Extract & parse marking guide if provided
      let rubricMap = {};
      if (markingFile) {
        await runCmd(PYTHON_BIN, [
          HSC_PY,
          "--pdf",
          mgPdfPath,
          "--out",
          mgJsonPath,
          "--ocr",
          "auto",
        ]);

        await runCmd("node", [
          HSC_PARSE_MG,
          "--mg",
          mgJsonPath,
          "--out",
          rubricOutPath,
        ]);

        rubricMap = JSON.parse(await fs.readFile(rubricOutPath, "utf-8"));
      }

      const examQuestions = JSON.parse(await fs.readFile(examQuestionsOutPath, "utf-8"));

      const questions = toQuestionFormat(examQuestions, rubricMap);

      if (!Array.isArray(questions) || questions.length === 0) {
        return res.status(500).json({ error: "Deterministic parser returned no questions." });
      }

      const assessment = await Assessment.create({
        teacherId: req.teacherId,
        classroomId,
        title: title || "Imported exam",
        subject,
        questions,
      });

      res.json({
        ...assessment.toObject(),
        debug: {
          usedDeterministic: true,
          workDir,
          hasMarking: !!markingFile,
        },
      });
    } catch (err) {
      console.error("Deterministic /import/pdf failed:", err?.message || err);

      // Optional fallback to AI hybrid so you don't block the feature entirely.
      // Remove this block if you want "deterministic-only".
      try {
        const paperBuf = await fs.readFile(paperFile.path);
        const markingBuf = markingFile ? await fs.readFile(markingFile.path) : null;

        console.log(`[Assessment Import] Falling back to AI hybrid import...`);
        const parsed = await buildAssessmentHybrid({
          examPdfBuffer: paperBuf,
          markingPdfBuffer: markingBuf,
          title: title || "Imported exam",
          subject,
        });

        if (!parsed || !Array.isArray(parsed.questions)) {
          return res.status(500).json({
            error: "Import failed",
            message: err?.message || String(err),
          });
        }

        const assessment = await Assessment.create({
          teacherId: req.teacherId,
          classroomId,
          title: parsed.title || title || "Imported exam",
          subject: parsed.subject || subject,
          questions: parsed.questions,
        });

        return res.json({
          ...assessment.toObject(),
          debug: {
            usedDeterministic: false,
            deterministicError: err?.message || String(err),
          },
        });
      } catch (fallbackErr) {
        return res.status(500).json({
          error: "Failed to import assessment from PDF",
          message: err?.message || String(err),
          stderr: err?.stderr,
          fallbackMessage: fallbackErr?.message || String(fallbackErr),
        });
      }
    } finally {
      if (!keepTmp) {
        try {
          await fs.rm(workDir, { recursive: true, force: true });
        } catch (_) { }
      }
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
