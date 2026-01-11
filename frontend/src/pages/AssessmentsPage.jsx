// frontend/src/pages/AssessmentsPage.jsx
import React, { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import api from "../api.js";
import { useClassroom } from "../context/ClassroomContext";

const styles = {
  headerRow: { display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 },
  h1: { margin: 0, fontSize: 20, fontWeight: 900, color: "#111827" },
  sub: { margin: "6px 0 0", color: "#6b7280", lineHeight: 1.4, fontSize: 13 },
  btn: {
    padding: "10px 12px",
    borderRadius: 12,
    border: "1px solid #e5e7eb",
    background: "#111827",
    color: "#ffffff",
    fontWeight: 800,
    cursor: "pointer",
  },
  btnGhost: {
    padding: "10px 12px",
    borderRadius: 12,
    border: "1px solid #e5e7eb",
    background: "#ffffff",
    color: "#111827",
    fontWeight: 800,
    cursor: "pointer",
  },
  panel: {
    marginTop: 14,
    border: "1px solid #e6e8ef",
    borderRadius: 18,
    padding: 14,
    background: "#fbfcff",
  },
  tabsRow: { display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 },
  tab: (active) => ({
    padding: "8px 10px",
    borderRadius: 999,
    border: "1px solid " + (active ? "#c7d2fe" : "#e5e7eb"),
    background: active ? "#eef2ff" : "#ffffff",
    fontWeight: 800,
    cursor: "pointer",
    fontSize: 12,
  }),
  input: {
    width: "100%",
    padding: "10px 12px",
    borderRadius: 12,
    border: "1px solid #e5e7eb",
    outline: "none",
    background: "#ffffff",
  },
  textarea: {
    width: "100%",
    minHeight: 220,
    padding: 12,
    borderRadius: 14,
    border: "1px solid #e5e7eb",
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace",
    fontSize: 12,
    background: "#ffffff",
  },
  row2: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 },
  hr: { border: "none", borderTop: "1px solid #e6e8ef", margin: "12px 0" },
  table: { width: "100%", borderCollapse: "separate", borderSpacing: 0 },
  th: { textAlign: "left", fontSize: 12, color: "#6b7280", padding: "10px 10px", borderBottom: "1px solid #e6e8ef" },
  td: { padding: "10px 10px", borderBottom: "1px solid #f0f2f7", verticalAlign: "top" },
  pill: (tone) => ({
    display: "inline-flex",
    alignItems: "center",
    padding: "3px 8px",
    borderRadius: 999,
    fontSize: 12,
    fontWeight: 800,
    border: "1px solid " + (tone === "ok" ? "#bbf7d0" : tone === "warn" ? "#fde68a" : "#fecaca"),
    background: tone === "ok" ? "#f0fdf4" : tone === "warn" ? "#fffbeb" : "#fef2f2",
    color: "#111827",
  }),
};

const JSON_TEMPLATE = {
  title: "Year 9 English – Narrative Writing (Template)",
  subject: "English",
  date: new Date().toISOString().slice(0, 10),
  questions: [
    {
      prompt: "Write a short narrative (400–600 words) based on the opening line: “The door was already open.”",
      type: "long",
      maxPoints: 20,
      rubric:
        "Consider: structure, clarity, vocabulary, grammar, and creativity. Award points for strong narrative voice and coherence.",
    },
    {
      prompt: "Identify two techniques you used (e.g., imagery, dialogue, foreshadowing) and explain their effect.",
      type: "short",
      maxPoints: 10,
      rubric: "2 techniques + clear explanation of effect (purpose and impact).",
    },
    {
      prompt: "Multiple choice: Which option best describes the narrative point of view used?",
      type: "mcq",
      maxPoints: 5,
      choices: ["First person", "Second person", "Third person limited", "Third person omniscient"],
      correctChoiceIndex: 0,
      rubric: "Select the correct point of view based on the writing.",
    },
  ],
};

function safeDate(d) {
  try {
    return d ? new Date(d).toLocaleDateString() : "–";
  } catch {
    return "–";
  }
}

export default function AssessmentsPage() {
  const navigate = useNavigate();

  const [assessments, setAssessments] = useState([]);
  const [err, setErr] = useState("");
  const [loadingList, setLoadingList] = useState(false);

  // Create/import panel
  const [showCreate, setShowCreate] = useState(true);
  const [tab, setTab] = useState("pdf"); // "pdf" | "json"

  // JSON import
  const [jsonText, setJsonText] = useState("");
  const [jsonPreview, setJsonPreview] = useState(null);

  // PDF import
  const [paperFile, setPaperFile] = useState(null);
  const [markingFile, setMarkingFile] = useState(null);
  const [title, setTitle] = useState("");
  const [subject, setSubject] = useState("");

  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(false);
  const [createdAssessment, setCreatedAssessment] = useState(null);

  const { selectedClassroom } = useClassroom();

  async function refreshList() {
    setLoadingList(true);
    setErr("");
    try {
      const list = await api.listAssessments({ classroomId: selectedClassroom?._id });
      setAssessments(Array.isArray(list) ? list : []);
    } catch (e) {
      console.error(e);
      setErr("Failed to load assessments.");
    } finally {
      setLoadingList(false);
    }
  }

  useEffect(() => {
    if (selectedClassroom) refreshList();
  }, [selectedClassroom]);

  const listSorted = useMemo(() => {
    const arr = Array.isArray(assessments) ? [...assessments] : [];
    return arr.sort((a, b) => new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0));
  }, [assessments]);

  function resetCreateState() {
    setStatus("");
    setCreatedAssessment(null);
    setLoading(false);
  }

  function loadTemplate() {
    const pretty = JSON.stringify(JSON_TEMPLATE, null, 2);
    setJsonText(pretty);
    setStatus("Template loaded. Edit it, then click “Validate JSON”.");
    setJsonPreview(null);
    setCreatedAssessment(null);
  }

  function validateJson() {
    resetCreateState();
    try {
      const parsed = JSON.parse(jsonText);
      if (!parsed || typeof parsed !== "object") throw new Error("Invalid JSON");
      if (!Array.isArray(parsed.questions) || parsed.questions.length === 0) {
        throw new Error("JSON must include a non-empty 'questions' array.");
      }
      setJsonPreview(parsed);
      setStatus("JSON looks valid. Ready to upload.");
    } catch (e) {
      setJsonPreview(null);
      setStatus(e?.message || "Invalid JSON.");
    }
  }

  async function uploadJson() {
    if (!jsonPreview) return;
    setLoading(true);
    setStatus("Uploading JSON assessment...");
    setCreatedAssessment(null);

    try {
      const res = await api.importAssessment({
        ...jsonPreview,
        classroomId: selectedClassroom?._id
      });
      setCreatedAssessment(res);
      setStatus("Assessment imported successfully.");
      await refreshList();
    } catch (e) {
      console.error(e);
      setStatus("Failed to upload assessment. Check console / backend logs.");
    } finally {
      setLoading(false);
    }
  }

  async function uploadPdf() {
    resetCreateState();
    if (!paperFile || !markingFile || !title.trim() || !subject.trim()) {
      setStatus("Please provide paper PDF, marking guide PDF, title, and subject.");
      return;
    }

    setLoading(true);
    setStatus("Uploading PDFs (paper + marking guide)...");
    try {
      const res = await api.importAssessmentFromPdf({
        paperFile,
        markingFile,
        title,
        subject,
        classroomId: selectedClassroom?._id
      });
      setCreatedAssessment(res);
      setStatus("Assessment imported successfully.");
      await refreshList();
    } catch (e) {
      console.error(e);
      setStatus("Failed to import PDFs. Check console / backend logs.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <div style={styles.headerRow}>
        <div>
          <h1 style={styles.h1}>Assessments {selectedClassroom ? `(${selectedClassroom.name})` : ""}</h1>
          <p style={styles.sub}>
            Import an assessment, edit questions, then assign it to students. If you’re just testing, use the JSON template below.
          </p>
        </div>

        <div style={{ display: "flex", gap: 10 }}>
          <button style={styles.btnGhost} onClick={() => setShowCreate((s) => !s)}>
            {showCreate ? "Hide create panel" : "Create / import"}
          </button>
          <button style={styles.btn} onClick={refreshList} disabled={loadingList}>
            {loadingList ? "Refreshing…" : "Refresh"}
          </button>
        </div>
      </div>

      {showCreate ? (
        <div style={styles.panel}>
          <div style={styles.tabsRow}>
            <button type="button" style={styles.tab(tab === "pdf")} onClick={() => setTab("pdf")}>
              Import from PDFs
            </button>
            <button type="button" style={styles.tab(tab === "json")} onClick={() => setTab("json")}>
              Import from JSON
            </button>
          </div>

          {tab === "pdf" ? (
            <div>
              <div style={styles.row2}>
                <div>
                  <label style={{ fontSize: 12, fontWeight: 800 }}>Assessment title</label>
                  <input style={styles.input} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g., Year 10 Maths – Algebra Test 1" />
                </div>
                <div>
                  <label style={{ fontSize: 12, fontWeight: 800 }}>Subject</label>
                  <input style={styles.input} value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="e.g., Maths" />
                </div>
              </div>

              <div style={{ ...styles.row2, marginTop: 10 }}>
                <div>
                  <label style={{ fontSize: 12, fontWeight: 800 }}>Paper PDF</label>
                  <input type="file" accept="application/pdf" style={styles.input} onChange={(e) => setPaperFile(e.target.files?.[0] || null)} />
                </div>
                <div>
                  <label style={{ fontSize: 12, fontWeight: 800 }}>Marking guide PDF</label>
                  <input type="file" accept="application/pdf" style={styles.input} onChange={(e) => setMarkingFile(e.target.files?.[0] || null)} />
                </div>
              </div>

              <div style={{ display: "flex", gap: 10, marginTop: 12 }}>
                <button style={styles.btn} onClick={uploadPdf} disabled={loading}>
                  {loading ? "Importing…" : "Import PDFs"}
                </button>
                <button style={styles.btnGhost} onClick={() => { setPaperFile(null); setMarkingFile(null); setTitle(""); setSubject(""); setStatus(""); setCreatedAssessment(null); }}>
                  Clear
                </button>
              </div>
            </div>
          ) : (
            <div>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <button style={styles.btnGhost} onClick={loadTemplate} disabled={loading}>
                  Load template
                </button>
                <button style={styles.btnGhost} onClick={validateJson} disabled={loading || !jsonText.trim()}>
                  Validate JSON
                </button>
                <button style={styles.btn} onClick={uploadJson} disabled={loading || !jsonPreview}>
                  {loading ? "Uploading…" : "Upload to server"}
                </button>
              </div>

              <div style={{ marginTop: 10 }}>
                <label style={{ fontSize: 12, fontWeight: 800 }}>Assessment JSON</label>
                <textarea
                  style={styles.textarea}
                  value={jsonText}
                  onChange={(e) => setJsonText(e.target.value)}
                  placeholder="Paste assessment JSON here…"
                />
              </div>

              {jsonPreview ? (
                <div style={{ marginTop: 10, fontSize: 12, color: "#111827" }}>
                  <span style={styles.pill("ok")}>Valid ✓</span>{" "}
                  <span style={{ color: "#6b7280" }}>
                    {jsonPreview?.title || "Untitled"} • {Array.isArray(jsonPreview?.questions) ? jsonPreview.questions.length : 0} questions
                  </span>
                </div>
              ) : null}
            </div>
          )}

          <hr style={styles.hr} />

          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            {status ? <span style={styles.pill(status.includes("success") ? "ok" : status.includes("Failed") ? "bad" : "warn")}>{status}</span> : null}
            {createdAssessment?._id ? (
              <button
                style={styles.btnGhost}
                onClick={() => navigate(`/assessments/${createdAssessment._id}`)}
              >
                Open imported assessment →
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {err ? <p style={{ color: "crimson", marginTop: 12 }}>{err}</p> : null}

      <div style={{ marginTop: 14 }}>
        {listSorted.length === 0 ? (
          <div style={{ padding: 12, border: "1px dashed #e6e8ef", borderRadius: 16, color: "#6b7280" }}>
            No assessments yet. Use the create panel above to import one.
          </div>
        ) : (
          <table style={styles.table}>
            <thead>
              <tr>
                <th style={styles.th}>Title</th>
                <th style={styles.th}>Subject</th>
                <th style={styles.th}>Questions</th>
                <th style={styles.th}>Updated</th>
                <th style={{ ...styles.th, textAlign: "right" }}>Open</th>
              </tr>
            </thead>
            <tbody>
              {listSorted.map((a) => (
                <tr key={a._id}>
                  <td style={styles.td}>
                    <div style={{ fontWeight: 900, color: "#111827" }}>{a.title || "Untitled"}</div>
                    <div style={{ fontSize: 12, color: "#6b7280" }}>{a.description || ""}</div>
                  </td>
                  <td style={styles.td}>{a.subject || "–"}</td>
                  <td style={styles.td}>{Array.isArray(a.questions) ? a.questions.length : "–"}</td>
                  <td style={styles.td}>{safeDate(a.updatedAt || a.createdAt || a.date)}</td>
                  <td style={{ ...styles.td, textAlign: "right" }}>
                    <Link to={`/assessments/${a._id}`} style={{ fontWeight: 900, color: "#4f46e5", textDecoration: "none" }}>
                      Open →
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
