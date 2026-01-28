// backend/server.js
console.log("🚀 Starting server initialization...");

import express from "express";
import mongoose from "mongoose";
import cors from "cors";
import dotenv from "dotenv";
import path from "path";
import fs from "fs/promises";
import { existsSync } from "fs";
import os from "os";
import multer from "multer";
import crypto from "crypto";
import { spawn } from "child_process";
import { fileURLToPath } from "url";

console.log("✅ Core modules imported");

// Import routes
import authRoutes from "./routes/auth.js";
console.log("✅ authRoutes imported");

import studentRoutes from "./routes/students.js";
console.log("✅ studentRoutes imported");

import noteRoutes from "./routes/notes.js";
console.log("✅ noteRoutes imported");

import markingRoutes from "./routes/marking.js";
console.log("✅ markingRoutes imported");

import reportRoutes from "./routes/reports.js";
console.log("✅ reportRoutes imported");

import assessmentRoutes from "./routes/assessments.js";
console.log("✅ assessmentRoutes imported");

import submissionsRouter from "./routes/submissions.js";
console.log("✅ submissionsRouter imported");

import blockGameRoutes from "./routes/blockgame.js";
console.log("✅ blockGameRoutes imported");

import classroomRoutes from "./routes/classrooms.js";
console.log("✅ classroomRoutes imported");

console.log("✅ All routes imported successfully");

dotenv.config();
console.log("✅ dotenv configured");

const app = express();
let mongoConnected = false;

// ---------- Middleware ----------
app.use(cors());
app.use(express.json({ limit: "25mb" }));
console.log("✅ Middleware configured");

// Health check endpoint for Cloud Run
app.get("/health", (req, res) => {
  res.status(200).json({
    status: "ok",
    mongoConnected,
    timestamp: new Date().toISOString(),
  });
});

// ✅ API prefix
app.use("/api/auth", authRoutes);
app.use("/api/students", studentRoutes);
app.use("/api/notes", noteRoutes);
app.use("/api/marking", markingRoutes);
app.use("/api/reports", reportRoutes);
app.use("/api/assessments", assessmentRoutes);
app.use("/api/submissions", submissionsRouter);
app.use("/api/blockgame", blockGameRoutes);
app.use("/api/classrooms", classroomRoutes);
console.log("✅ Routes registered");

// ============================================================================
// HSC deterministic pipeline endpoints (Python extractor + Node parsers)
// Cloud Run note: only /tmp is reliably writable.
// Folder layout expected:
//   backend/hsc/python/extract_pdf_text.py
//   backend/hsc/node/parse_marking_guide.mjs
//   backend/hsc/node/exam_questions.mjs
// ============================================================================

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// server.js directory is backend/
const PROJECT_ROOT = path.resolve(__dirname);
const HSC_DIR = path.join(PROJECT_ROOT, "hsc");
const HSC_PY = path.join(HSC_DIR, "python", "extract_pdf_text.py");
const HSC_PARSE_MG = path.join(HSC_DIR, "node", "parse_marking_guide.mjs");
const HSC_PARSE_EXAM = path.join(HSC_DIR, "node", "exam_questions.mjs");

// Cloud Run temp base dir
const TMP_BASE = process.env.HSC_TMP_DIR || path.join(os.tmpdir(), "hsc");

// Multer: store uploads directly in /tmp (diskStorage)
// NOTE: destination callback must not be async (multer isn't promise-aware).
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      fs.mkdir(TMP_BASE, { recursive: true })
        .then(() => cb(null, TMP_BASE))
        .catch(cb);
    },
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname || ".pdf") || ".pdf";
      const id = crypto.randomBytes(8).toString("hex");
      cb(null, `${Date.now()}_${id}${ext}`);
    },
  }),
  limits: {
    fileSize: 30 * 1024 * 1024,
  },
});

// Spawn helper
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

// Use python3 if available, else python
function pickPythonCmd() {
  return process.env.PYTHON_BIN || "python3";
}

// sanity checks endpoint
app.get("/api/hsc/health", async (req, res) => {
  res.json({
    ok: true,
    paths: {
      HSC_PY,
      HSC_PARSE_MG,
      HSC_PARSE_EXAM,
      TMP_BASE,
    },
    exists: {
      extract_pdf_text_py: existsSync(HSC_PY),
      parse_marking_guide_mjs: existsSync(HSC_PARSE_MG),
      exam_questions_mjs: existsSync(HSC_PARSE_EXAM),
    },
  });
});

/**
 * POST /api/hsc/parse
 * form-data:
 *   - mgPdf: marking guide PDF
 *   - examPdf: exam PDF
 * returns:
 *   { rubric, examQuestions, debug }
 */
app.post(
  "/api/hsc/parse",
  upload.fields([
    { name: "mgPdf", maxCount: 1 },
    { name: "examPdf", maxCount: 1 },
  ]),
  async (req, res) => {
    const id = crypto.randomBytes(8).toString("hex");
    const workDir = path.join(TMP_BASE, `job_${Date.now()}_${id}`);

    // for cleanup
    const mgFile = req.files?.mgPdf?.[0];
    const examFile = req.files?.examPdf?.[0];

    try {
      await fs.mkdir(workDir, { recursive: true });

      if (!mgFile || !examFile) {
        return res.status(400).json({
          error: "Both mgPdf and examPdf must be provided (multipart/form-data).",
        });
      }

      const mgPdfPath = path.join(workDir, "mg.pdf");
      const examPdfPath = path.join(workDir, "exam.pdf");

      await fs.copyFile(mgFile.path, mgPdfPath);
      await fs.copyFile(examFile.path, examPdfPath);

      const mgJsonPath = path.join(workDir, "mg.json");
      const examJsonPath = path.join(workDir, "exam.json");
      const rubricOutPath = path.join(workDir, "rubric.json");
      const examQuestionsOutPath = path.join(workDir, "exam_questions.json");

      const py = pickPythonCmd();

      // 1) Deterministic extraction (+ OCR auto fallback)
      await runCmd(py, [HSC_PY, "--pdf", mgPdfPath, "--out", mgJsonPath, "--ocr", "auto"]);
      await runCmd(py, [HSC_PY, "--pdf", examPdfPath, "--out", examJsonPath, "--ocr", "auto"]);

      // 2) Deterministic parsing (Node regex parsers)
      await runCmd("node", [HSC_PARSE_MG, "--mg", mgJsonPath, "--out", rubricOutPath]);
      await runCmd("node", [HSC_PARSE_EXAM, "--in", examJsonPath, "--out", examQuestionsOutPath]);

      // 3) Read outputs
      const [rubricRaw, examQRaw] = await Promise.all([
        fs.readFile(rubricOutPath, "utf-8"),
        fs.readFile(examQuestionsOutPath, "utf-8"),
      ]);

      res.json({
        rubric: JSON.parse(rubricRaw),
        examQuestions: JSON.parse(examQRaw),
        debug: {
          workDir,
          mgPdfPath,
          examPdfPath,
          mgJsonPath,
          examJsonPath,
          rubricOutPath,
          examQuestionsOutPath,
        },
      });
    } catch (err) {
      console.error("❌ HSC parse error:", err?.message || err);
      res.status(500).json({
        error: "HSC parse failed",
        message: err?.message || String(err),
        stderr: err?.stderr,
      });
    } finally {
      const keep = String(process.env.HSC_KEEP_TMP || "").toLowerCase() === "true";
      if (!keep) {
        try {
          await fs.rm(workDir, { recursive: true, force: true });
        } catch (_) { }

        // also delete the originally uploaded files created by multer in TMP_BASE
        try {
          if (mgFile?.path) await fs.rm(mgFile.path, { force: true });
        } catch (_) { }
        try {
          if (examFile?.path) await fs.rm(examFile.path, { force: true });
        } catch (_) { }
      }
    }
  }
);

// ---------- Serve frontend (React build) ----------
app.use(express.static(path.join(__dirname, "../frontend/dist")));
app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "../frontend/dist/index.html"));
});
console.log("✅ Static file serving configured");

// ---------- Start HTTP server FIRST ----------
const PORT = process.env.PORT || 8080;
console.log(`🔊 Attempting to listen on port ${PORT}...`);

const server = app.listen(PORT, "0.0.0.0", () => {
  console.log(`✅ ✅ ✅ Server listening on port ${PORT} ✅ ✅ ✅`);
  console.log(`⏳ Connecting to MongoDB...`);

  if (!process.env.MONGO_URI) {
    console.error("❌ MONGO_URI is not set");
    return;
  }

  mongoose
    .connect(process.env.MONGO_URI)
    .then(() => {
      mongoConnected = true;
      console.log("✅ MongoDB connected");
    })
    .catch((err) => {
      console.error("❌ MongoDB connection error:", err.message);
    });
});

// Handle graceful shutdown
process.on("SIGTERM", async () => {
  console.log("SIGTERM signal received: closing HTTP server");
  server.close(async () => {
    console.log("HTTP server closed");
    try {
      await mongoose.connection.close();
      console.log("MongoDB connection closed");
    } catch (err) {
      console.error("Error closing MongoDB:", err);
    }
    process.exit(0);
  });
});

// Catch any unhandled errors
process.on("uncaughtException", (err) => {
  console.error("❌ UNCAUGHT EXCEPTION:", err);
  console.error(err.stack);
  process.exit(1);
});

process.on("unhandledRejection", (reason, promise) => {
  console.error("❌ UNHANDLED REJECTION at:", promise, "reason:", reason);
  process.exit(1);
});

console.log("✅ Server script finished executing");
