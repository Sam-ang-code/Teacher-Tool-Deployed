// frontend/src/pages/ImportAssessmentPage.jsx
import React, { useState } from "react";
import { api } from "../api";
import { useClassroom } from "../context/ClassroomContext";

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

  // common
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState("");
  const [createdAssessment, setCreatedAssessment] = useState(null);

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

  const { selectedClassroom } = useClassroom();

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
    <div style={{ maxWidth: "800px", margin: "0 auto", padding: "1rem" }}>
      <h1>Import Assessment</h1>

      <p>
        You can either paste <strong>JSON</strong> describing an assessment, or
        upload <strong>exam PDFs</strong> (paper + optional marking guidelines)
        and let the AI build the question list.
      </p>

      {/* Mode toggle */}
      <div style={{ margin: "1rem 0" }}>
        <button
          type="button"
          onClick={() => setMode("json")}
          disabled={mode === "json"}
          style={{ marginRight: "0.5rem" }}
        >
          JSON import
        </button>
        <button
          type="button"
          onClick={() => setMode("pdf")}
          disabled={mode === "pdf"}
        >
          PDF import (AI)
        </button>
      </div>

      {/* JSON MODE UI */}
      {mode === "json" && (
        <section style={{ border: "1px solid #ccc", padding: "1rem" }}>
          <h2>JSON import</h2>
          <p>
            Paste a JSON object with <code>title</code>, optional{" "}
            <code>subject</code>, and a <code>questions[]</code> array. This is
            basically the Assessment document you want to create.
          </p>

          <textarea
            value={jsonText}
            onChange={handleJsonChange}
            rows={12}
            style={{ width: "100%", fontFamily: "monospace" }}
            placeholder='{"title": "Test", "subject": "Maths", "questions": [...] }'
          />

          <div style={{ marginTop: "0.5rem" }}>
            <button type="button" onClick={parseJson} disabled={loading}>
              Parse JSON
            </button>
            <button
              type="button"
              onClick={uploadJson}
              disabled={loading || !jsonPreview}
              style={{ marginLeft: "0.5rem" }}
            >
              Upload to server
            </button>
          </div>

          {jsonPreview && (
            <pre
              style={{
                marginTop: "1rem",
                padding: "0.5rem",
                background: "#f7f7f7",
                maxHeight: "250px",
                overflow: "auto",
                fontSize: "0.9rem",
              }}
            >
              {JSON.stringify(jsonPreview, null, 2)}
            </pre>
          )}
        </section>
      )}

      {/* PDF MODE UI */}
      {mode === "pdf" && (
        <section style={{ border: "1px solid #ccc", padding: "1rem" }}>
          <h2>PDF import (AI)</h2>
          <p>
            Upload the exam paper PDF, and optionally the marking guidelines
            PDF. The server will extract text and ask the AI to build an
            assessment with question types (MCQ / short / extended) and
            rubrics.
          </p>

          <form onSubmit={uploadPdf}>
            <div style={{ marginBottom: "0.5rem" }}>
              <label>
                Title:{" "}
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. 2025 HSC Maths Advanced"
                  style={{ width: "100%" }}
                />
              </label>
            </div>

            <div style={{ marginBottom: "0.5rem" }}>
              <label>
                Subject:{" "}
                <input
                  type="text"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="e.g. Mathematics"
                  style={{ width: "100%" }}
                />
              </label>
            </div>

            <div style={{ marginBottom: "0.5rem" }}>
              <label>
                Exam paper PDF (required):{" "}
                <input type="file" accept="application/pdf" onChange={handlePaperChange} />
              </label>
              {paperFile && (
                <div style={{ fontSize: "0.85rem" }}>
                  Selected: {paperFile.name}
                </div>
              )}
            </div>

            <div style={{ marginBottom: "0.5rem" }}>
              <label>
                Marking guidelines PDF (optional):{" "}
                <input
                  type="file"
                  accept="application/pdf"
                  onChange={handleMarkingChange}
                />
              </label>
              {markingFile && (
                <div style={{ fontSize: "0.85rem" }}>
                  Selected: {markingFile.name}
                </div>
              )}
            </div>

            <button type="submit" disabled={loading}>
              {loading ? "Importing..." : "Import from PDFs"}
            </button>
          </form>
        </section>
      )}

      {/* STATUS + RESULT */}
      {status && (
        <p style={{ marginTop: "1rem", fontStyle: "italic" }}>{status}</p>
      )}

      {createdAssessment && (
        <div
          style={{
            marginTop: "1rem",
            padding: "0.75rem",
            border: "1px solid #4caf50",
            background: "#e8f5e9",
          }}
        >
          <h3>Created assessment</h3>
          <p>
            <strong>ID:</strong> {createdAssessment._id}
          </p>
          <p>
            <strong>Title:</strong> {createdAssessment.title}
          </p>
          <p>
            <strong>Subject:</strong> {createdAssessment.subject || "—"}
          </p>
          <p>
            <strong>Questions:</strong>{" "}
            {createdAssessment.questions
              ? createdAssessment.questions.length
              : 0}
          </p>
        </div>
      )}
    </div>
  );
}
