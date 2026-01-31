import fs from "fs/promises";
import { existsSync } from "fs";
import os from "os";
import path from "path";
import crypto from "crypto";
import { spawn } from "child_process";

function runCmd(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"], ...opts });

    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (d) => (stdout += d.toString()));
    child.stderr.on("data", (d) => (stderr += d.toString()));

    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else {
        const err = new Error(`Command failed: ${cmd} ${args.join(" ")} (exit ${code})\n${stderr}`);
        err.code = code;
        err.stdout = stdout;
        err.stderr = stderr;
        reject(err);
      }
    });
  });
}

function guessType({ rubricEntry, maxMarks }) {
  if (rubricEntry?.correctChoiceIndex !== null && rubricEntry?.correctChoiceIndex !== undefined) return "mcq";
  const crit = String(rubricEntry?.criteriaText || "").toLowerCase();
  if (crit.includes("selects the correct option")) return "mcq";
  if ((maxMarks ?? 0) >= 8) return "extended";
  return "short";
}

export async function buildAssessmentDeterministic({
  examPdfBuffer,
  markingPdfBuffer,
  title = "Imported exam",
  subject = "",
}) {
  // Paths (Cloud Run: /tmp is writable)
  const jobId = `${Date.now()}_${crypto.randomBytes(8).toString("hex")}`;
  const workDir = path.join(os.tmpdir(), "hsc", `job_${jobId}`);
  await fs.mkdir(workDir, { recursive: true });

  // Where scripts live in your repo/container
  // server starts with: node backend/server.js and WORKDIR is /app
  const ROOT = process.cwd(); // /app
  const HSC_DIR = path.join(ROOT, "backend", "hsc");

  const HSC_PY = path.join(HSC_DIR, "python", "extract_pdf_text.py");
  const HSC_PARSE_MG = path.join(HSC_DIR, "node", "parse_marking_guide.mjs");
  const HSC_PARSE_EXAM = path.join(HSC_DIR, "node", "exam_questions.mjs");

  if (!existsSync(HSC_PY)) throw new Error(`Missing ${HSC_PY}`);
  if (!existsSync(HSC_PARSE_EXAM)) throw new Error(`Missing ${HSC_PARSE_EXAM}`);
  // marking guide is optional
  const hasMG = !!markingPdfBuffer && existsSync(HSC_PARSE_MG);

  const examPdfPath = path.join(workDir, "exam.pdf");
  const examJsonPath = path.join(workDir, "exam.json");
  const examQuestionsOutPath = path.join(workDir, "exam_questions.json");

  await fs.writeFile(examPdfPath, examPdfBuffer);

  const py = process.env.PYTHON_BIN || "python3";

  // Extract exam -> json
  await runCmd(py, [HSC_PY, "--pdf", examPdfPath, "--out", examJsonPath, "--ocr", "auto"]);

  // Parse exam questions
  await runCmd("node", [HSC_PARSE_EXAM, "--in", examJsonPath, "--out", examQuestionsOutPath]);

  const examQuestions = JSON.parse(await fs.readFile(examQuestionsOutPath, "utf-8"));

  // Optional rubric parse
  let rubricMap = {};
  if (hasMG) {
    const mgPdfPath = path.join(workDir, "mg.pdf");
    const mgJsonPath = path.join(workDir, "mg.json");
    const rubricOutPath = path.join(workDir, "rubric.json");

    await fs.writeFile(mgPdfPath, markingPdfBuffer);

    await runCmd(py, [HSC_PY, "--pdf", mgPdfPath, "--out", mgJsonPath, "--ocr", "auto"]);
    await runCmd("node", [HSC_PARSE_MG, "--mg", mgJsonPath, "--out", rubricOutPath]);

    rubricMap = JSON.parse(await fs.readFile(rubricOutPath, "utf-8"));
  }

  // IMPORTANT: Map into your Assessment schema shape
  // Your schema complained: questions.N.prompt required
  const questions = examQuestions.map((q) => {
    const qKey = String(q.qNum); // (you can extend later for parts like 11a)
    const rubricEntry = rubricMap[qKey] || null;

    const maxMarks =
      (rubricEntry && Number.isFinite(rubricEntry.maxPoints) ? rubricEntry.maxPoints : null) ?? 1;

    return {
      prompt: `Q${q.qNum}. ${String(q.text || "").trim()}`,
      type: guessType({ rubricEntry, maxMarks }),
      maxMarks,
      markingGuide: {
        criteriaText: rubricEntry?.criteriaText || "",
        sampleAnswer: rubricEntry?.sampleAnswer || "",
        alsoAccept: [],
      },
    };
  });

  // You can optionally clean up here; for now keep auto-clean external via env
  const keep = String(process.env.HSC_KEEP_TMP || "").toLowerCase() === "true";
  if (!keep) {
    try { await fs.rm(workDir, { recursive: true, force: true }); } catch { }
  }

  return { title, subject, questions };
}
