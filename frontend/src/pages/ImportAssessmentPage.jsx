// frontend/src/pages/ImportAssessmentPage.jsx
import React, { useState, useEffect } from "react";
import { api } from "../api";
import { useClassroom } from "../context/ClassroomContext";
import { useTask } from "../context/TaskContext";
import { theme, btnStyle } from "../theme";

const styles = {
  container: {
    maxWidth: 800,
    margin: "0 auto",
    padding: 32,
    fontFamily: theme.fonts.body,
  },
  h1: { fontSize: 28, fontWeight: 700, color: theme.colors.text, marginBottom: 16, fontFamily: theme.fonts.heading },
  p: { fontSize: 15, lineHeight: 1.6, color: theme.colors.textSecondary, marginBottom: 24 },

  panel: {
    background: theme.colors.surface,
    padding: 24,
    borderRadius: 12,
    border: `1px solid ${theme.colors.border}`,
    boxShadow: theme.shadows.card,
    marginBottom: 24,
  },

  label: { display: "block", fontSize: 13, fontWeight: 700, color: theme.colors.text, marginBottom: 8 },
  input: {
    width: "100%",
    padding: "10px 12px",
    borderRadius: 8,
    border: `1px solid ${theme.colors.border}`,
    fontSize: 14,
    marginBottom: 16,
    boxSizing: "border-box",
  },
  textarea: {
    width: "100%",
    padding: 12,
    borderRadius: 8,
    border: `1px solid ${theme.colors.border}`,
    fontFamily: "monospace",
    fontSize: 13,
    minHeight: 300,
    boxSizing: "border-box",
    marginBottom: 16,
  },

  pre: {
    background: "#f8f9fa",
    padding: 16,
    borderRadius: 8,
    fontSize: 12,
    overflowX: "auto",
    border: `1px solid ${theme.colors.border}`,
    marginTop: 16,
  },

  status: {
    fontStyle: "italic",
    marginTop: 16,
    color: theme.colors.textSecondary,
  },
  successBox: {
    marginTop: 24,
    padding: 16,
    border: `1px solid ${theme.colors.success}`,
    background: theme.colors.success + "15",
    borderRadius: 8,
    color: "#0d5a28",
  },
  progressBar: {
    marginTop: 16,
    padding: 14,
    borderRadius: 10,
    background: theme.colors.muted,
    border: `1px solid ${theme.colors.border}`,
    display: "flex",
    alignItems: "center",
    gap: 12,
  },
  spinner: {
    width: 18,
    height: 18,
    border: `3px solid ${theme.colors.border}`,
    borderTopColor: theme.colors.primary,
    borderRadius: 999,
    animation: "bellSpin 0.8s linear infinite",
    flexShrink: 0,
  },
};

export default function ImportAssessmentPage() {
  const [mode, setMode] = useState("json"); // "json" or "pdf"

  // JSON mode state
  const [jsonText, setJsonText] = useState("");
  const [jsonPreview, setJsonPreview] = useState(null);

  // PDF mode state
  const [paperFile, setPaperFile] = useState(null);
  const [markingFile, setMarkingFile] = useState(null);
  const [title, setTitle] = useState("");
  const [subject, setSubject] = useState("");
  const [importModel, setImportModel] = useState("gpt5"); // "regex" | "gpt5" | "finetuned"

  // common
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState("");
  const [createdAssessment, setCreatedAssessment] = useState(null);

  const { selectedClassroom } = useClassroom();
  const { tasks, addTask, updateTask, completeTask, failTask, isRunning, getRunningTask } = useTask();

  // Check if a PDF import is already running (even from a previous page visit)
  const pdfImportRunning = tasks.some((t) => t.type === "pdf-import" && t.status === "running");
  const pdfImportTask = tasks.find((t) => t.type === "pdf-import" && t.status === "running");

  // Check for a recently completed PDF import task to show result
  const recentCompleted = tasks.find(
    (t) => t.type === "pdf-import" && t.status === "success" && !createdAssessment
  );

  useEffect(() => {
    // If user returns to this page and a PDF import just completed, show the result
    if (recentCompleted && recentCompleted.result) {
      setCreatedAssessment(recentCompleted.result);
      setStatus("Assessment imported from PDF successfully.");
    }
  }, [recentCompleted]);

  // ---- JSON IMPORT HANDLERS ----

  function handleJsonChange(e) {
    setJsonText(e.target.value);
    setJsonPreview(null);
    setStatus("");
    setCreatedAssessment(null);
  }

  function parseJson() {
    try {
      const parsed = JSON.parse(jsonText);
      if (!parsed.title || !Array.isArray(parsed.questions)) {
        setStatus(
          "JSON parsed but does not look like an assessment (missing title or questions[])."
        );
      } else {
        setStatus("JSON looks valid. You can upload it now.");
      }
      setJsonPreview(parsed);
    } catch (err) {
      console.error(err);
      setJsonPreview(null);
      setStatus("Failed to parse JSON: " + err.message);
    }
  }

  async function uploadJson() {
    if (!jsonPreview) {
      return setStatus("Parse JSON first before uploading.");
    }

    setLoading(true);
    setStatus("Uploading JSON assessment...");
    setCreatedAssessment(null);

    try {
      const res = await api.importAssessment({
        ...jsonPreview,
        classroomId: selectedClassroom?._id
      });
      setCreatedAssessment(res.data);
      setStatus("Assessment imported successfully.");
    } catch (err) {
      console.error(err);
      setStatus("Failed to upload assessment. Check console / backend logs.");
    } finally {
      setLoading(false);
    }
  }

  // ---- PDF IMPORT HANDLERS ----

  function handlePaperChange(e) {
    setPaperFile(e.target.files[0] || null);
    setStatus("");
    setCreatedAssessment(null);
  }

  function handleMarkingChange(e) {
    setMarkingFile(e.target.files[0] || null);
    setStatus("");
    setCreatedAssessment(null);
  }


  async function uploadPdf(e) {
    e.preventDefault();

    if (!paperFile) {
      return setStatus("Please choose an exam paper PDF (required).");
    }

    if (pdfImportRunning) {
      return setStatus("A PDF import is already in progress. Please wait for it to finish.");
    }

    // Create background task
    const taskTitle = title || paperFile.name || "PDF Import";
    const taskId = addTask({
      type: "pdf-import",
      title: `Importing: ${taskTitle}`,
      message: "Uploading PDFs and asking AI to build assessment...",
    });

    setLoading(true);
    setStatus("Uploading PDFs and asking AI to build assessment...");
    setCreatedAssessment(null);

    try {
      const res = await api.importAssessmentFromPdf({
        paperFile,
        markingFile,
        title,
        subject,
        classroomId: selectedClassroom?._id,
        importModel,
      });

      setCreatedAssessment(res.data);
      setStatus("Assessment imported from PDF successfully.");
      completeTask(taskId, {
        result: res.data,
        message: `Created "${res.data.title}" with ${res.data.questions?.length || 0} questions`,
      });
    } catch (err) {
      console.error(err);
      const errorMsg = err.response?.data?.error || "Import failed. Check backend logs.";
      setStatus(errorMsg);
      failTask(taskId, {
        error: errorMsg,
        message: errorMsg,
      });
    } finally {
      setLoading(false);
    }
  }

  // ---- RENDER ----

  return (
    <div style={styles.container}>
      <h1 style={styles.h1}>Import Assessment</h1>

      <p style={styles.p}>
        You can either paste <strong>JSON</strong> describing an assessment, or
        upload <strong>exam PDFs</strong> (paper + optional marking guidelines)
        and let the AI build the question list.
      </p>

      {/* Mode toggle */}
      <div style={{ marginBottom: 24, display: 'flex', gap: 12 }}>
        <button
          type="button"
          onClick={() => setMode("json")}
          style={btnStyle(mode === "json" ? "primary" : "ghost")}
        >
          JSON Import
        </button>
        <button
          type="button"
          onClick={() => setMode("pdf")}
          style={btnStyle(mode === "pdf" ? "primary" : "ghost")}
        >
          PDF Import (AI)
        </button>
      </div>

      {/* JSON MODE UI */}
      {mode === "json" && (
        <section style={styles.panel}>
          <h2 style={{ marginTop: 0, fontSize: 18, marginBottom: 16 }}>JSON Import</h2>
          <p style={styles.p}>
            Paste a JSON object with <code>title</code>, optional{" "}
            <code>subject</code>, and a <code>questions[]</code> array.
          </p>

          <textarea
            value={jsonText}
            onChange={handleJsonChange}
            style={styles.textarea}
            placeholder='{"title": "Test", "subject": "Maths", "questions": [...] }'
          />

          <div style={{ display: 'flex', gap: 12 }}>
            <button type="button" style={btnStyle("ghost")} onClick={parseJson} disabled={loading}>
              Parse JSON
            </button>
            <button
              type="button"
              onClick={uploadJson}
              disabled={loading || !jsonPreview}
              style={btnStyle("primary")}
            >
              Upload to server
            </button>
          </div>

          {jsonPreview && (
            <pre style={styles.pre}>
              {JSON.stringify(jsonPreview, null, 2)}
            </pre>
          )}
        </section>
      )}

      {/* PDF MODE UI */}
      {mode === "pdf" && (
        <section style={styles.panel}>
          <h2 style={{ marginTop: 0, fontSize: 18, marginBottom: 16 }}>PDF Import (AI)</h2>
          <p style={styles.p}>
            Upload the exam paper PDF, and optionally the marking guidelines PDF.
          </p>

          <form onSubmit={uploadPdf}>
            <div style={{ marginBottom: 16 }}>
              <label style={styles.label}>Title</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. 2025 HSC Maths Advanced"
                style={styles.input}
              />
            </div>

            <div style={{ marginBottom: 16 }}>
              <label style={styles.label}>Subject</label>
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="e.g. Mathematics"
                style={styles.input}
              />
            </div>

            <div style={{ marginBottom: 16 }}>
              <label style={styles.label}>Import Model</label>
              <select
                value={importModel}
                onChange={(e) => setImportModel(e.target.value)}
                style={{
                  ...styles.input,
                  cursor: "pointer",
                  background: "white",
                }}
              >
                <option value="regex">🚀 Regex (Fast, Free)</option>
                <option value="gpt5">🧠 GPT-5 (Slow, Most Accurate)</option>
                <option value="finetuned">⚡ Fine-tuned Model (Balanced)</option>
              </select>
              <div style={{ fontSize: 12, color: theme.colors.textSecondary, marginTop: -8 }}>
                {importModel === "regex" && "Uses pattern matching - fast and free, but may miss complex formatting."}
                {importModel === "gpt5" && "Uses GPT-5 AI - slowest but most accurate for complex exams."}
                {importModel === "finetuned" && "Uses a trained model optimized for exam papers."}
              </div>
            </div>

            <div style={{ marginBottom: 16 }}>
              <label style={styles.label}>Exam paper PDF (required)</label>
              <input type="file" accept="application/pdf" onChange={handlePaperChange} style={styles.input} />
              {paperFile && (
                <div style={{ fontSize: 13, color: theme.colors.primary, marginTop: -8, marginBottom: 12 }}>
                  Selected: {paperFile.name}
                </div>
              )}
            </div>

            <div style={{ marginBottom: 24 }}>
              <label style={styles.label}>Marking guidelines PDF (optional - AI will generate if missing)</label>
              <input
                type="file"
                accept="application/pdf"
                onChange={handleMarkingChange}
                style={styles.input}
              />
              {markingFile && (
                <div style={{ fontSize: 13, color: theme.colors.primary, marginTop: -8, marginBottom: 12 }}>
                  Selected: {markingFile.name}
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={loading || pdfImportRunning}
              style={btnStyle("primary")}
            >
              {pdfImportRunning ? "Import in progress..." : loading ? "Importing..." : "Import from PDFs"}
            </button>
          </form>
        </section>
      )}

      {/* In-progress indicator (visible when background task is running) */}
      {pdfImportRunning && pdfImportTask && (
        <div style={styles.progressBar}>
          <div style={styles.spinner} />
          <div>
            <div style={{ fontWeight: 700, fontSize: 14, color: theme.colors.text }}>
              {pdfImportTask.title}
            </div>
            <div style={{ fontSize: 13, color: theme.colors.textSecondary, marginTop: 2 }}>
              {pdfImportTask.message} — you can navigate away, this will continue in the background.
            </div>
          </div>
        </div>
      )}

      {/* STATUS + RESULT */}
      {status && !pdfImportRunning && (
        <p style={styles.status}>{status}</p>
      )}

      {createdAssessment && (
        <div style={styles.successBox}>
          <h3 style={{ margin: "0 0 12px", fontSize: 16 }}>Created assessment</h3>
          <p style={{ margin: "4px 0" }}><strong>Title:</strong> {createdAssessment.title}</p>
          <p style={{ margin: "4px 0" }}>
            <strong>Questions:</strong>{" "}
            {createdAssessment.questions ? createdAssessment.questions.length : 0}
          </p>
        </div>
      )}
    </div>
  );
}
