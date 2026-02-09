// frontend/src/pages/AssessmentsPage.jsx
import React, { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import api from "../api.js";
import { useClassroom } from "../context/ClassroomContext";
import { theme, btnStyle } from "../theme";

const styles = {
  headerRow: { display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, marginBottom: 24 },
  h1: { margin: 0, fontSize: 24, fontWeight: 700, color: theme.colors.text, fontFamily: theme.fonts.heading },
  sub: { margin: "6px 0 0", color: theme.colors.textSecondary, lineHeight: 1.4, fontSize: 13 },

  panel: {
    marginTop: 20,
    border: `1px solid ${theme.colors.border}`,
    borderRadius: 12,
    padding: 20,
    background: theme.colors.surface,
    boxShadow: theme.shadows.card,
  },
  tabsRow: { display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 },
  tab: (active) => ({
    padding: "8px 16px",
    borderRadius: 20,
    border: active ? `1px solid ${theme.colors.primary}` : `1px solid ${theme.colors.border}`,
    background: active ? theme.colors.primary + "15" : "transparent",
    color: active ? theme.colors.primary : theme.colors.textSecondary,
    fontWeight: 600,
    cursor: "pointer",
    fontSize: 13,
    transition: "all 0.2s",
  }),
  input: {
    width: "100%",
    padding: "10px 12px",
    borderRadius: 6,
    border: `1px solid ${theme.colors.border}`,
    outlineColor: theme.colors.primary,
    background: "#fff",
  },
  textarea: {
    width: "100%",
    minHeight: 220,
    padding: 12,
    borderRadius: 8,
    border: `1px solid ${theme.colors.border}`,
    fontFamily: "ui-monospace, monospace",
    fontSize: 12,
    background: "#fff",
    outlineColor: theme.colors.primary,
  },
  row2: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 },
  hr: { border: "none", borderTop: `1px solid ${theme.colors.border}`, margin: "20px 0" },

  tableCard: {
    border: `1px solid ${theme.colors.border}`,
    borderRadius: 12,
    overflow: "hidden",
    background: theme.colors.surface,
    boxShadow: theme.shadows.card,
  },
  table: { width: "100%", borderCollapse: "collapse" },
  th: { textAlign: "left", fontSize: 12, fontWeight: 700, color: theme.colors.textSecondary, padding: "12px 16px", background: theme.colors.bg, borderBottom: `1px solid ${theme.colors.border}`, textTransform: "uppercase" },
  td: { padding: "14px 16px", borderBottom: `1px solid ${theme.colors.border}`, verticalAlign: "middle", color: theme.colors.text },

  pill: (tone) => ({
    display: "inline-flex",
    alignItems: "center",
    padding: "4px 10px",
    borderRadius: 999,
    fontSize: 12,
    fontWeight: 600,
    background: tone === "ok" ? theme.colors.success + "20" : tone === "warn" ? theme.colors.secondary + "20" : theme.colors.error + "20",
    color: tone === "ok" ? theme.colors.success : tone === "warn" ? "#d97706" : theme.colors.error,
  }),
};

// ... JSON_TEMPLATE and helpers kept same ...
const JSON_TEMPLATE = {
  title: "Year 9 English – Narrative Writing (Template)",
  subject: "English",
  date: new Date().toISOString().slice(0, 10),
  questions: [
    {
      prompt: "Write a short narrative (400–600 words) based on the opening line: “The door was already open.”",
      type: "long",
      maxPoints: 20,
      rubric: "Consider: structure, clarity, vocabulary, grammar, and creativity.",
    },
    {
      prompt: "Identify two techniques you used (e.g., imagery, dialogue) and explain their effect.",
      type: "short",
      maxPoints: 10,
      rubric: "2 techniques + clear explanation of effect.",
    },
    {
      prompt: "Multiple choice: Which option best describes the narrative point of view used?",
      type: "mcq",
      maxPoints: 5,
      choices: ["First person", "Second person", "Third person limited", "Third person omniscient"],
      correctChoiceIndex: 0,
      rubric: "Select the correct point of view.",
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
  const [showCreate, setShowCreate] = useState(false); // Default hidden to keep UI clean
  const [tab, setTab] = useState("pdf"); // "pdf" | "json"

  // JSON import
  const [jsonText, setJsonText] = useState("");
  const [jsonPreview, setJsonPreview] = useState(null);

  // PDF import
  const [paperFile, setPaperFile] = useState(null);
  const [markingFile, setMarkingFile] = useState(null);
  const [title, setTitle] = useState("");
  const [subject, setSubject] = useState("");
  const [folder, setFolder] = useState("");
  const [importModel, setImportModel] = useState("gpt5"); // "regex" | "gpt5" | "finetuned"

  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(false);
  const [createdAssessment, setCreatedAssessment] = useState(null);

  const { selectedClassroom } = useClassroom();

  // Folder filter
  const [folderFilter, setFolderFilter] = useState("");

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

  // Extract unique folders for filter dropdown
  const folders = useMemo(() => {
    const set = new Set();
    (assessments || []).forEach((a) => {
      if (a.folder && a.folder.trim()) set.add(a.folder.trim());
    });
    return Array.from(set).sort();
  }, [assessments]);

  const listSorted = useMemo(() => {
    let arr = Array.isArray(assessments) ? [...assessments] : [];
    // Filter by folder
    if (folderFilter) {
      arr = arr.filter((a) => a.folder === folderFilter);
    }
    return arr.sort((a, b) => new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0));
  }, [assessments, folderFilter]);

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
    if (!paperFile || !title.trim() || !subject.trim()) {
      setStatus("Please provide paper PDF, title, and subject.");
      return;
    }

    setLoading(true);
    setStatus("Uploading PDFs and asking AI to build assessment...");
    try {
      const res = await api.importAssessmentFromPdf({
        paperFile,
        markingFile,
        title,
        subject,
        folder: folder.trim() || undefined,
        classroomId: selectedClassroom?._id,
        importModel,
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
          <h1 style={styles.h1}>Assessments</h1>
          <p style={styles.sub}>
            Manage and create assessments for <strong>{selectedClassroom?.name || "..."}</strong>.
          </p>
        </div>

        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          {folders.length > 0 && (
            <select
              value={folderFilter}
              onChange={(e) => setFolderFilter(e.target.value)}
              style={{
                padding: "8px 12px",
                fontSize: 13,
                border: `1px solid ${theme.colors.border}`,
                borderRadius: 6,
                background: theme.colors.surface,
                color: theme.colors.text,
                cursor: "pointer",
              }}
            >
              <option value="">All Folders</option>
              {folders.map((f) => (
                <option key={f} value={f}>{f}</option>
              ))}
            </select>
          )}
          <button style={btnStyle("ghost")} onClick={() => setShowCreate((s) => !s)}>
            {showCreate ? "Cancel" : "+ Create Assessment"}
          </button>
          <button style={btnStyle("ghost")} onClick={refreshList} disabled={loadingList}>
            {loadingList ? "..." : "↻"}
          </button>
        </div>
      </div>

      {showCreate && (
        <div style={styles.panel}>
          <h3 style={{ marginTop: 0, color: theme.colors.text }}>Import Assessment</h3>
          <div style={styles.tabsRow}>
            <button type="button" style={styles.tab(tab === "pdf")} onClick={() => setTab("pdf")}>
              Import from PDFs (AI)
            </button>
            <button type="button" style={styles.tab(tab === "json")} onClick={() => setTab("json")}>
              Import from JSON
            </button>
          </div>

          {tab === "pdf" ? (
            <div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 16 }}>
                <div>
                  <label style={{ fontSize: 12, fontWeight: 700, marginBottom: 4, display: 'block' }}>Assessment title</label>
                  <input style={styles.input} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g., Year 10 Maths – Algebra Test 1" />
                </div>
                <div>
                  <label style={{ fontSize: 12, fontWeight: 700, marginBottom: 4, display: 'block' }}>Subject</label>
                  <input style={styles.input} value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="e.g., Maths" />
                </div>
                <div>
                  <label style={{ fontSize: 12, fontWeight: 700, marginBottom: 4, display: 'block' }}>Folder (optional)</label>
                  <input
                    style={styles.input}
                    value={folder}
                    onChange={(e) => setFolder(e.target.value)}
                    placeholder="e.g., Term 1"
                    list="folder-suggestions"
                  />
                  <datalist id="folder-suggestions">
                    {folders.map((f) => (
                      <option key={f} value={f} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div style={{ ...styles.row2, marginTop: 16 }}>
                <div>
                  <label style={{ fontSize: 12, fontWeight: 700, marginBottom: 4, display: 'block' }}>Paper PDF</label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <label style={btnStyle("primary", { cursor: 'pointer', display: 'inline-block' })}>
                      Choose File
                      <input
                        type="file"
                        accept="application/pdf"
                        style={{ display: 'none' }}
                        onChange={(e) => setPaperFile(e.target.files?.[0] || null)}
                      />
                    </label>
                    <span style={{ fontSize: 13, color: paperFile ? theme.colors.text : theme.colors.textSecondary }}>
                      {paperFile ? paperFile.name : 'No file chosen'}
                    </span>
                  </div>
                </div>
                <div>
                  <label style={{ fontSize: 12, fontWeight: 700, marginBottom: 4, display: 'block' }}>Marking guide PDF (Optional)</label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <label style={btnStyle("primary", { cursor: 'pointer', display: 'inline-block' })}>
                      Choose File
                      <input
                        type="file"
                        accept="application/pdf"
                        style={{ display: 'none' }}
                        onChange={(e) => setMarkingFile(e.target.files?.[0] || null)}
                      />
                    </label>
                    <span style={{ fontSize: 13, color: markingFile ? theme.colors.text : theme.colors.textSecondary }}>
                      {markingFile ? markingFile.name : 'No file chosen'}
                    </span>
                  </div>
                </div>
              </div>

              <div style={{ marginTop: 16 }}>
                <label style={{ fontSize: 12, fontWeight: 700, marginBottom: 4, display: 'block' }}>Import Model</label>
                <select
                  value={importModel}
                  onChange={(e) => setImportModel(e.target.value)}
                  style={{ ...styles.input, cursor: "pointer", maxWidth: 300 }}
                >
                  <option value="regex">Regex (Fast, Free)</option>
                  <option value="gpt5">GPT-5 (Slow, Most Accurate)</option>
                  <option value="finetuned">Fine-tuned Model (Balanced)</option>
                </select>
                <div style={{ fontSize: 11, color: theme.colors.textSecondary, marginTop: 4 }}>
                  {importModel === "regex" && "Fast pattern matching - free but may miss complex formatting."}
                  {importModel === "gpt5" && "GPT-5 AI - slowest but most accurate."}
                  {importModel === "finetuned" && "Trained model optimized for exam papers."}
                </div>
              </div>

              <div style={{ display: "flex", gap: 10, marginTop: 20 }}>
                <button style={btnStyle("primary")} onClick={uploadPdf} disabled={loading}>
                  {loading ? "Importing..." : "Process with AI & Import"}
                </button>
              </div>
            </div>
          ) : (
            <div>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
                <button style={btnStyle("ghost")} onClick={loadTemplate} disabled={loading}>
                  Load template
                </button>
                <button style={btnStyle("ghost")} onClick={validateJson} disabled={loading || !jsonText.trim()}>
                  Validate JSON
                </button>
                <button style={btnStyle("primary")} onClick={uploadJson} disabled={loading || !jsonPreview}>
                  {loading ? "Uploading..." : "Upload Assessment"}
                </button>
              </div>

              <textarea
                style={styles.textarea}
                value={jsonText}
                onChange={(e) => setJsonText(e.target.value)}
                placeholder="Paste assessment JSON here..."
              />

              {jsonPreview && (
                <div style={{ marginTop: 10, fontSize: 12, color: theme.colors.text }}>
                  <span style={styles.pill("ok")}>Valid JSON</span>{" "}
                  <span style={{ color: theme.colors.textSecondary }}>
                    {jsonPreview?.title || "Untitled"} • {Array.isArray(jsonPreview?.questions) ? jsonPreview.questions.length : 0} questions
                  </span>
                </div>
              )}
            </div>
          )}

          <hr style={styles.hr} />

          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            {status && <span style={styles.pill(status.includes("success") ? "ok" : status.includes("Failed") ? "bad" : "warn")}>{status}</span>}
            {createdAssessment?._id && (
              <button
                style={{ ...btnStyle("ghost"), color: theme.colors.primary }}
                onClick={() => navigate(`/assessments/${createdAssessment._id}`)}
              >
                Open imported assessment →
              </button>
            )}
          </div>
        </div>
      )}

      {err && <p style={{ color: theme.colors.error, marginTop: 12 }}>{err}</p>}

      <div style={{ marginTop: 24 }}>
        {listSorted.length === 0 ? (
          <div style={{ padding: 40, textAlign: "center", border: `2px dashed ${theme.colors.border}`, borderRadius: 16, color: theme.colors.textSecondary }}>
            <h3>No assessments yet</h3>
            <p>Use the <strong>+ Create Assessment</strong> button to import one.</p>
          </div>
        ) : (
          <div style={styles.tableCard}>
            <table style={styles.table}>
              <thead>
                <tr>
                  <th style={styles.th}>Title</th>
                  <th style={styles.th}>Subject</th>
                  <th style={styles.th}>Questions</th>
                  <th style={styles.th}>Last Updated</th>
                  <th style={{ ...styles.th, textAlign: "right" }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {listSorted.map((a) => (
                  <tr key={a._id}>
                    <td style={styles.td}>
                      <div style={{ fontWeight: 600, color: theme.colors.text }}>{a.title || "Untitled"}</div>
                    </td>
                    <td style={styles.td}>{a.subject || "–"}</td>
                    <td style={styles.td}>{Array.isArray(a.questions) ? a.questions.length : "–"}</td>
                    <td style={styles.td}>{safeDate(a.updatedAt || a.createdAt || a.date)}</td>
                    <td style={{ ...styles.td, textAlign: "right" }}>
                      <Link to={`/assessments/${a._id}`} style={{ fontWeight: 600, color: theme.colors.primary, textDecoration: "none" }}>
                        Open
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
