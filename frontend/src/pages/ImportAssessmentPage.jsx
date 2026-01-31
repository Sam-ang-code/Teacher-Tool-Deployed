// frontend/src/pages/ImportAssessmentPage.jsx
import React, { useState } from "react";
import { api } from "../api";
import { useClassroom } from "../context/ClassroomContext";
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
  }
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
  const [aiMode, setAiMode] = useState("gpt5"); // "regex" | "gpt5" | "finetuned"

  // common
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState("");
  const [createdAssessment, setCreatedAssessment] = useState(null);

  const { selectedClassroom } = useClassroom();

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
        mode: aiMode,
      });

      setCreatedAssessment(res.data);
      setStatus("Assessment imported from PDF successfully.");
    } catch (err) {
      console.error(err);
      setStatus(
        "Failed to import from PDF. Check backend logs and OpenAI/API key config."
      );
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

          {/* AI Mode Selector */}
          <div style={{ marginBottom: 24 }}>
            <label style={styles.label}>AI Processing Mode</label>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => setAiMode("regex")}
                style={{
                  ...btnStyle(aiMode === "regex" ? "primary" : "ghost"),
                  flex: 1,
                  minWidth: 100,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  padding: '10px 12px',
                  background: aiMode === "regex" ? '#11998e' : undefined,
                }}
              >
                <span style={{ fontSize: 14, fontWeight: 700 }}>⚡ Regex</span>
                <span style={{ fontSize: 10, opacity: 0.8, marginTop: 2 }}>Fast • Free</span>
              </button>
              <button
                type="button"
                onClick={() => setAiMode("gpt5")}
                style={{
                  ...btnStyle(aiMode === "gpt5" ? "primary" : "ghost"),
                  flex: 1,
                  minWidth: 100,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  padding: '10px 12px',
                  background: aiMode === "gpt5" ? theme.colors.primary : undefined,
                }}
              >
                <span style={{ fontSize: 14, fontWeight: 700 }}>🧠 GPT-5</span>
                <span style={{ fontSize: 10, opacity: 0.8, marginTop: 2 }}>Slow • Accurate</span>
              </button>
              <button
                type="button"
                onClick={() => setAiMode("finetuned")}
                style={{
                  ...btnStyle(aiMode === "finetuned" ? "primary" : "ghost"),
                  flex: 1,
                  minWidth: 100,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  padding: '10px 12px',
                  background: aiMode === "finetuned" ? '#f5576c' : undefined,
                }}
              >
                <span style={{ fontSize: 14, fontWeight: 700 }}>🎯 Trained</span>
                <span style={{ fontSize: 10, opacity: 0.8, marginTop: 2 }}>Fast • Smart</span>
              </button>
            </div>
          </div>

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
              <label style={styles.label}>Exam paper PDF (required)</label>
              <input type="file" accept="application/pdf" onChange={handlePaperChange} style={styles.input} />
              {paperFile && (
                <div style={{ fontSize: 13, color: theme.colors.primary, marginTop: -8, marginBottom: 12 }}>
                  Selected: {paperFile.name}
                </div>
              )}
            </div>

            <div style={{ marginBottom: 24 }}>
              <label style={styles.label}>Marking guidelines PDF (optional)</label>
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

            <button type="submit" disabled={loading} style={btnStyle("primary")}>
              {loading ? "Importing..." : "Import from PDFs"}
            </button>
          </form>
        </section>
      )}

      {/* STATUS + RESULT */}
      {status && (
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
