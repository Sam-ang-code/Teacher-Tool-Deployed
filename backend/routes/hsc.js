import express from "express";
import multer from "multer";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs/promises";
import { spawn } from "child_process";
import { requireAuth } from "./middleware.js";
import { assertPdf } from "../utils/validatePdf.js";

const router = express.Router();
router.use(requireAuth);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// backend/ directory
const BACKEND_DIR = path.join(__dirname, "..");

// Scripts (absolute paths)
const HSC_DIR = path.join(BACKEND_DIR, "hsc");
const PY_EXTRACTOR = path.join(HSC_DIR, "python", "extract_pdf_text.py");
const NODE_PARSE_MG = path.join(HSC_DIR, "node", "parse_marking_guide.mjs");
const NODE_PARSE_EXAM = path.join(HSC_DIR, "node", "exam_questions.mjs");

// Cloud Run writable temp dir
const TMP_DIR = process.env.HSC_TMP_DIR || "/tmp/hsc";

// Multer -> memory, then we write ourselves to TMP_DIR
const upload = multer({ storage: multer.memoryStorage() });

function runCmd(cmd, args, { cwd } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, stdio: ["ignore", "pipe", "pipe"] });

    let out = "";
    let err = "";

    child.stdout.on("data", (d) => (out += d.toString()));
    child.stderr.on("data", (d) => (err += d.toString()));

    child.on("close", (code) => {
      if (code === 0) return resolve({ out, err });
      reject(new Error(`Command failed (${code}): ${cmd} ${args.join(" ")}\n${err || out}`));
    });
  });
}

/**
 * POST /api/hsc/parse
 * form-data:
 * - mgPdf: marking guide PDF
 * - examPdf: exam PDF
 *
 * returns:
 * { mgExtract, examExtract, rubric, examQuestions }
 */
router.post(
  "/parse",
  upload.fields([
    { name: "mgPdf", maxCount: 1 },
    { name: "examPdf", maxCount: 1 },
  ]),
  async (req, res) => {
    try {
      await fs.mkdir(TMP_DIR, { recursive: true });

      const mg = req.files?.mgPdf?.[0];
      const exam = req.files?.examPdf?.[0];

      if (!mg || !exam) {
        return res.status(400).json({ error: "Missing mgPdf or examPdf" });
      }

      // Write uploaded PDFs
      const mgPdfPath = path.join(TMP_DIR, "mg.pdf");
      const examPdfPath = path.join(TMP_DIR, "exam.pdf");
      await fs.writeFile(mgPdfPath, mg.buffer);
      await fs.writeFile(examPdfPath, exam.buffer);

      // Validate files are actual PDFs (magic bytes)
      assertPdf(mg.buffer);
      assertPdf(exam.buffer);

      // Output JSON paths
      const mgJsonPath = path.join(TMP_DIR, "mg.json");
      const examJsonPath = path.join(TMP_DIR, "exam.json");
      const rubricJsonPath = path.join(TMP_DIR, "rubric.json");
      const examQsJsonPath = path.join(TMP_DIR, "exam_questions.json");

      // 1) Python deterministic extraction (OCR auto)
      await runCmd("python3", [PY_EXTRACTOR, "--pdf", mgPdfPath, "--out", mgJsonPath, "--ocr", "auto"], { cwd: BACKEND_DIR });
      await runCmd("python3", [PY_EXTRACTOR, "--pdf", examPdfPath, "--out", examJsonPath, "--ocr", "auto"], { cwd: BACKEND_DIR });

      // 2) Node parsers
      await runCmd("node", [NODE_PARSE_MG, "--mg", mgJsonPath, "--out", rubricJsonPath], { cwd: BACKEND_DIR });
      await runCmd("node", [NODE_PARSE_EXAM, "--in", examJsonPath, "--out", examQsJsonPath], { cwd: BACKEND_DIR });

      // Read results
      const [mgExtract, examExtract, rubric, examQuestions] = await Promise.all([
        fs.readFile(mgJsonPath, "utf-8").then(JSON.parse),
        fs.readFile(examJsonPath, "utf-8").then(JSON.parse),
        fs.readFile(rubricJsonPath, "utf-8").then(JSON.parse),
        fs.readFile(examQsJsonPath, "utf-8").then(JSON.parse),
      ]);

      return res.json({ mgExtract, examExtract, rubric, examQuestions });
    } catch (e) {
      console.error("HSC parse error:", e);
      return res.status(500).json({ error: "Failed to parse HSC documents" });
    }
  }
);

export default router;
