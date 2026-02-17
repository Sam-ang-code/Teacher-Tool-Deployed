// frontend/src/pages/AssessmentsPage.jsx
import React, { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import api from "../api.js";
import { useClassroom } from "../context/ClassroomContext";
import { useTask } from "../context/TaskContext";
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
  const [importModel, setImportModel] = useState("gpt5"); // "regex" | "gpt5" | "finetuned"

  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(false);
  const [createdAssessment, setCreatedAssessment] = useState(null);

  const { selectedClassroom } = useClassroom();
  const { tasks, addTask, completeTask, failTask } = useTask();

  // Check if a PDF import is already running (survives navigation)
  const pdfImportRunning = tasks.some(
    (t) => t.type === "pdf-import" && t.status === "running"
  );
  const pdfImportTask = tasks.find(
    (t) => t.type === "pdf-import" && t.status === "running"
  );

  // Terms for dropdown
  const [terms, setTerms] = useState([]);
  const [termId, setTermId] = useState("");

  // Fetch terms when classroom changes
  useEffect(() => {
    async function fetchTerms() {
      if (!selectedClassroom?._id) {
        setTerms([]);
        return;
      }
      try {
        const data = await api.getTerms(selectedClassroom._id);
        setTerms(data || []);
      } catch (err) {
        console.error("Failed to fetch terms:", err);
        setTerms([]);
      }
    }
    fetchTerms();
  }, [selectedClassroom]);

  const [isTrashMode, setIsTrashMode] = useState(false);
  const [trashAssessments, setTrashAssessments] = useState([]);
  const [trashFolders, setTrashFolders] = useState([]);
  const [showConfirm, setShowConfirm] = useState(null); // { message, onConfirm, type: "delete"|"restore" }

  async function refreshList() {
    setLoadingList(true);
    setErr("");
    try {
      if (isTrashMode) {
        const [aList, fList] = await Promise.all([
          api.listTrash(selectedClassroom?._id),
          api.getFolderTrash(selectedClassroom?._id)
        ]);
        setTrashAssessments(Array.isArray(aList) ? aList : []);
        setTrashFolders(Array.isArray(fList) ? fList : []);
      } else {
        const list = await api.listAssessments({ classroomId: selectedClassroom?._id });
        setAssessments(Array.isArray(list) ? list : []);
        // Folders are fetched in their own useEffect, but we should reload them too if we deleted folders
        const fList = await api.getFolders(selectedClassroom?._id);
        setDbFolders(fList || []);
      }
    } catch (e) {
      console.error(e);
      setErr("Failed to load items.");
    } finally {
      setLoadingList(false);
    }
  }

  useEffect(() => {
    if (selectedClassroom) refreshList();
  }, [selectedClassroom, isTrashMode]);

  // File explorer: current path (empty = root)
  const [currentPath, setCurrentPath] = useState("");
  const [newFolderName, setNewFolderName] = useState("");
  const [showNewFolder, setShowNewFolder] = useState(false);

  // Persistent folders from database
  const [dbFolders, setDbFolders] = useState([]);

  // Move dialog state
  const [showMoveDialog, setShowMoveDialog] = useState(false);
  const [movingAssessment, setMovingAssessment] = useState(null);
  const [moveTargetPath, setMoveTargetPath] = useState("");

  // Multi-select state
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [isBulkMoving, setIsBulkMoving] = useState(false);

  // Add existing assessments to folder state
  const [showAddToFolder, setShowAddToFolder] = useState(false);
  const [addToFolderSearch, setAddToFolderSearch] = useState("");
  const [addToFolderSelected, setAddToFolderSelected] = useState(new Set());

  // Toggle selection of an assessment
  function toggleSelection(id) {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
  }

  // Toggle select all in current view
  function toggleSelectAll() {
    if (selectedIds.size === assessmentsAtPath.length) {
      setSelectedIds(new Set()); // Deselect all
    } else {
      const next = new Set();
      assessmentsAtPath.forEach((a) => next.add(a._id));
      setSelectedIds(next);
    }
  }

  // Bulk move selected assessments
  async function bulkMove(targetPath) {
    setIsBulkMoving(true);
    try {
      // Execute moves in parallel
      await Promise.all(
        Array.from(selectedIds).map((id) =>
          api.updateAssessment(id, { folderPath: targetPath })
        )
      );
      await refreshList();
      setSelectedIds(new Set());
      setStatus(`Moved ${selectedIds.size} assessments to "${targetPath || "Home"}"`);
    } catch (err) {
      console.error("Failed to bulk move:", err);
      setErr("Failed to move some assessments");
    } finally {
      setIsBulkMoving(false);
      setShowMoveDialog(false);
    }
  }

  // Add checked assessments to current folder
  async function addAssessmentsToFolder() {
    setIsBulkMoving(true);
    try {
      await Promise.all(
        Array.from(addToFolderSelected).map((id) =>
          api.updateAssessment(id, { folderPath: currentPath })
        )
      );
      await refreshList();
      setAddToFolderSelected(new Set());
      setShowAddToFolder(false);
      setStatus(`Added ${addToFolderSelected.size} assessments to "${currentPath}"`);
    } catch (err) {
      console.error("Failed to add assessments:", err);
      setErr("Failed to add assessments to folder");
    } finally {
      setIsBulkMoving(false);
    }
  }

  // Fetch persistent folders (only if not in trash mode)
  useEffect(() => {
    async function fetchFolders() {
      if (!selectedClassroom?._id || isTrashMode) {
        if (!isTrashMode) setDbFolders([]);
        return;
      }
      try {
        const data = await api.getFolders(selectedClassroom._id);
        setDbFolders(data || []);
      } catch (err) {
        console.error("Failed to fetch folders:", err);
        setDbFolders([]);
      }
    }
    fetchFolders();
  }, [selectedClassroom, isTrashMode]);

  // Extract subfolders at current path (merge DB folders + assessment-derived folders)
  const subfolders = useMemo(() => {
    const set = new Set();

    // From DB folders
    (dbFolders || []).forEach((f) => {
      const path = f.path || "";
      if (currentPath === "") {
        // At root, show top-level folders
        const parts = path.split("/").filter(Boolean);
        if (parts.length > 0) {
          set.add(parts[0]);
        }
      } else if (path.startsWith(currentPath + "/")) {
        // Inside a folder, show next level
        const rest = path.slice(currentPath.length + 1);
        const parts = rest.split("/").filter(Boolean);
        if (parts.length > 0) {
          set.add(parts[0]);
        }
      }
    });

    // From assessments (derive folders from assessment paths)
    (assessments || []).forEach((a) => {
      const path = a.folderPath || "";
      if (path.startsWith(currentPath)) {
        const startIdx = currentPath.length === 0 ? 0 : currentPath.length + 1;
        const rest = path.slice(startIdx);
        const parts = rest.split("/").filter(Boolean);
        if (parts.length > 0) {
          set.add(parts[0]);
        }
      }
    });

    return Array.from(set).sort();
  }, [assessments, currentPath, dbFolders]);

  // All folder paths for Move dialog
  const allFolderPaths = useMemo(() => {
    const set = new Set([""]);  // Include root

    // From DB folders
    (dbFolders || []).forEach((f) => {
      if (f.path) set.add(f.path);
    });

    // From assessments
    (assessments || []).forEach((a) => {
      if (a.folderPath) set.add(a.folderPath);
    });

    return Array.from(set).sort();
  }, [assessments, dbFolders]);

  // Get assessments at exactly this path (not in subfolders)
  const assessmentsAtPath = useMemo(() => {
    let arr = Array.isArray(assessments) ? [...assessments] : [];
    arr = arr.filter((a) => (a.folderPath || "") === currentPath);
    return arr.sort((a, b) => new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0));
  }, [assessments, currentPath]);

  // Breadcrumb parts
  const breadcrumbParts = useMemo(() => {
    const parts = currentPath.split("/").filter(Boolean);
    return parts;
  }, [currentPath]);

  // Navigate into a folder
  function navigateToFolder(folderName) {
    setCurrentPath(currentPath ? `${currentPath}/${folderName}` : folderName);
  }

  // Navigate to a breadcrumb
  function navigateToBreadcrumb(index) {
    if (index === -1) {
      setCurrentPath("");
    } else {
      const parts = currentPath.split("/").filter(Boolean);
      setCurrentPath(parts.slice(0, index + 1).join("/"));
    }
  }

  // Create new folder (persist to DB)
  async function createFolder() {
    if (!newFolderName.trim()) return;

    const newPath = currentPath ? `${currentPath}/${newFolderName.trim()}` : newFolderName.trim();

    try {
      await api.createFolder({
        classroomId: selectedClassroom?._id,
        path: newPath,
        name: newFolderName.trim(),
      });
      // Refresh folders
      const data = await api.getFolders(selectedClassroom._id);
      setDbFolders(data || []);
    } catch (err) {
      console.error("Failed to create folder:", err);
    }

    setShowNewFolder(false);
    setNewFolderName("");
    navigateToFolder(newFolderName.trim());
  }

  // Move assessment to folder
  async function moveAssessment(assessmentId, targetPath) {
    try {
      await api.updateAssessment(assessmentId, { folderPath: targetPath });
      await refreshList();
    } catch (err) {
      console.error("Failed to move assessment:", err);
    }
  }

  // Move folder
  async function moveFolder(folderId, targetPath, folderName) {
    try {
      // Validate: targetPath cannot be the folder itself or a subfolder
      // currentPath of folder is... matched by name?
      // We need to know the full path of the folder we are moving.
      // The 'folderName' passed here is just the name. 
      // If we are in root, folder path is name. If in A, path is A/name.
      const fullSourcePath = currentPath ? `${currentPath}/${folderName}` : folderName;

      if (targetPath === fullSourcePath || targetPath.startsWith(fullSourcePath + "/")) {
        alert("Cannot move a folder into itself or its own subfolder.");
        return;
      }

      // Calculate new full path
      // If targetPath is "", new path is folderName.
      // If targetPath is "A", new path is "A/folderName".
      const newPath = targetPath ? `${targetPath}/${folderName}` : folderName;

      await api.updateFolder(folderId, { path: newPath });
      await refreshList();
    } catch (err) {
      console.error("Failed to move folder:", err);
      alert("Failed to move folder. Check console.");
    }
  }

  // Delete / Restore functions
  function confirmAction(message, action) {
    setShowConfirm({ message, onConfirm: action });
  }

  async function handleDeleteFolder(id, name) {
    setShowConfirm({
      message: `Are you sure you want to delete folder "${name}"? It will be moved to Trash for 5 days.`,
      onConfirm: async () => {
        try {
          await api.deleteFolder(id);
          await refreshList();
        } catch (e) {
          console.error(e);
          setErr("Failed to delete folder");
        }
      }
    });
  }

  async function handleDeleteAssessment(id, title) {
    setShowConfirm({
      message: `Are you sure you want to delete assessment "${title}"? It will be moved to Trash for 5 days.`,
      onConfirm: async () => {
        try {
          await api.deleteAssessment(id);
          await refreshList();
        } catch (e) {
          console.error(e);
          setErr("Failed to delete assessment");
        }
      }
    });
  }

  async function handleRestore(type, id) {
    try {
      if (type === "folder") await api.restoreFolder(id);
      else await api.restoreAssessment(id);
      await refreshList();
    } catch (e) {
      console.error(e);
      setErr("Failed to restore item");
    }
  }

  function getDaysUsed(deletedAt) {
    if (!deletedAt) return "";
    const days = 5 - (new Date() - new Date(deletedAt)) / (1000 * 60 * 60 * 24);
    if (days <= 0) return "Deleting soon...";
    // If < 1 day, show hours
    if (days < 1) {
      const hours = Math.floor(days * 24);
      const mins = Math.floor((days * 24 - hours) * 60);
      return `${hours}h ${mins}m left`;
    }
    return `${Math.ceil(days)} days left`;
  }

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

  // Target folder for new assessment (defaults to currentPath)
  const [targetFolder, setTargetFolder] = useState(currentPath);

  // Update target folder when opening create panel
  useEffect(() => {
    if (showCreate) {
      setTargetFolder(currentPath);
    }
  }, [showCreate, currentPath]);

  async function uploadJson() {
    if (!jsonPreview) return;
    setLoading(true);
    setStatus("Uploading JSON assessment...");
    setCreatedAssessment(null);

    try {
      const res = await api.importAssessment({
        ...jsonPreview,
        folderPath: targetFolder, // Use selected folder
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

    // Prevent duplicate import
    if (pdfImportRunning) {
      setStatus("A PDF import is already in progress. Check the 🔔 bell for status.");
      return;
    }

    // Create background task
    const taskTitle = title.trim() || paperFile.name || "PDF Import";
    const taskId = addTask({
      type: "pdf-import",
      title: `Importing: ${taskTitle}`,
      message: "Uploading PDFs and asking AI to build assessment...",
      meta: { assessmentTitle: taskTitle },
    });

    setLoading(true);
    setStatus("Uploading... check the 🔔 bell for progress. You can navigate away safely.");
    try {
      const res = await api.importAssessmentFromPdf({
        paperFile,
        markingFile,
        title,
        subject,
        folder: targetFolder, // Use selected folder
        termId: termId || undefined,
        classroomId: selectedClassroom?._id,
        importModel,
      });
      setCreatedAssessment(res);
      setStatus("Assessment imported successfully.");
      await refreshList();

      // Complete the background task with navigation link
      const assessmentId = res?._id || res?.data?._id;
      const questionCount = res?.questions?.length || res?.data?.questions?.length || 0;
      completeTask(taskId, {
        result: res,
        message: `✓ Created "${taskTitle}" with ${questionCount} questions`,
        navigateTo: assessmentId ? `/assessments/${assessmentId}` : "/assessments",
      });
    } catch (e) {
      console.error(e);
      const errorMsg = e.response?.data?.error || "Failed to import PDFs. Check console / backend logs.";
      setStatus(errorMsg);
      failTask(taskId, {
        error: errorMsg,
        message: errorMsg,
      });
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
          {!isTrashMode && (
            <>
              <button style={btnStyle("ghost")} onClick={() => setShowAddToFolder(true)}>
                + Move Assessments Here
              </button>
              <button style={btnStyle("ghost")} onClick={() => setShowNewFolder(true)}>
                + New Folder
              </button>
              <button style={btnStyle("ghost")} onClick={() => setShowCreate((s) => !s)}>
                {showCreate ? "Cancel" : "+ Create Assessments"}
              </button>
            </>
          )}
          <button style={btnStyle("ghost")} onClick={refreshList} disabled={loadingList}>
            {loadingList ? "..." : "↻"}
          </button>
        </div>
      </div>

      {/* Bulk Action Bar */}
      {selectedIds.size > 0 && (
        <div style={{
          marginBottom: 16,
          padding: "10px 16px",
          background: theme.colors.primary + "15",
          border: `1px solid ${theme.colors.primary}`,
          borderRadius: 8,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        }}>
          <div style={{ fontWeight: 600, color: theme.colors.primary }}>
            {selectedIds.size} assessment{selectedIds.size !== 1 && "s"} selected
          </div>
          <div style={{ display: "flex", gap: 10 }}>
            <button
              style={{ ...btnStyle("primary"), padding: "6px 12px", fontSize: 13 }}
              onClick={() => {
                setMovingAssessment(null); // Null means bulk move
                setMoveTargetPath("");
                setShowMoveDialog(true);
              }}
            >
              Move to Folder...
            </button>
            <button
              style={{ ...btnStyle("ghost"), padding: "6px 12px", fontSize: 13 }}
              onClick={() => setSelectedIds(new Set())}
            >
              Clear Selection
            </button>
          </div>
        </div>
      )}

      {/* Breadcrumb Navigation */}
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 16, flexWrap: "wrap" }}>
        <button
          onClick={() => {
            setIsTrashMode(false);
            setCurrentPath("");
          }}
          style={{
            background: !isTrashMode && currentPath === "" ? theme.colors.primary + "15" : "transparent",
            border: `1px solid ${!isTrashMode && currentPath === "" ? theme.colors.primary : theme.colors.border}`,
            color: !isTrashMode && currentPath === "" ? theme.colors.primary : theme.colors.text,
            padding: "6px 12px",
            borderRadius: 6,
            cursor: "pointer",
            fontWeight: 600,
            fontSize: 13,
          }}
        >
          🏠 Home
        </button>

        {!isTrashMode && (
          <button
            onClick={() => {
              setIsTrashMode(true);
              setCurrentPath("");
              setAssessments([]);
              setDbFolders([]);
            }}
            style={{
              background: "transparent",
              border: `1px solid ${theme.colors.border}`,
              color: theme.colors.textSecondary,
              padding: "6px 12px",
              borderRadius: 6,
              cursor: "pointer",
              fontWeight: 600,
              fontSize: 13,
              display: "flex",
              alignItems: "center",
              gap: 6
            }}
          >
            🗑️ Trash
          </button>
        )}

        {isTrashMode ? (
          <>
            <span style={{ color: theme.colors.textSecondary }}>/</span>
            <button
              style={{
                background: theme.colors.error + "15",
                border: `1px solid ${theme.colors.error}`,
                color: theme.colors.error,
                padding: "6px 12px",
                borderRadius: 6,
                cursor: "default",
                fontWeight: 600,
                fontSize: 13,
              }}
            >
              🗑️ Trash
            </button>
          </>
        ) : (
          breadcrumbParts.map((part, idx) => (
            <React.Fragment key={idx}>
              <span style={{ color: theme.colors.textSecondary }}>/</span>
              <button
                onClick={() => navigateToBreadcrumb(idx)}
                style={{
                  background: idx === breadcrumbParts.length - 1 ? theme.colors.primary + "15" : "transparent",
                  border: `1px solid ${idx === breadcrumbParts.length - 1 ? theme.colors.primary : theme.colors.border}`,
                  color: idx === breadcrumbParts.length - 1 ? theme.colors.primary : theme.colors.text,
                  padding: "6px 12px",
                  borderRadius: 6,
                  cursor: "pointer",
                  fontWeight: 600,
                  fontSize: 13,
                }}
              >
                📁 {part}
              </button>
            </React.Fragment>
          )))}
      </div>

      {/* New folder prompt */}
      {showNewFolder && (
        <div style={{ display: "flex", gap: 12, marginBottom: 16, alignItems: "center", padding: 12, background: theme.colors.blueSoft, borderRadius: 8 }}>
          <span style={{ fontWeight: 600 }}>New folder name:</span>
          <input
            type="text"
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            placeholder="e.g., Term 1"
            style={{ ...styles.input, maxWidth: 200 }}
            autoFocus
            onKeyDown={(e) => { if (e.key === "Enter") createFolder(); }}
          />
          <button style={btnStyle("primary")} onClick={createFolder}>Create & Go</button>
          <button style={btnStyle("ghost")} onClick={() => setShowNewFolder(false)}>Cancel</button>
        </div>
      )}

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
              <div style={styles.row2}>
                <div>
                  <label style={{ fontSize: 12, fontWeight: 700, marginBottom: 4, display: 'block' }}>Assessment title</label>
                  <input style={styles.input} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g., Year 10 Maths – Algebra Test 1" />
                </div>
                <div>
                  <label style={{ fontSize: 12, fontWeight: 700, marginBottom: 4, display: 'block' }}>Subject</label>
                  <input style={styles.input} value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="e.g., Maths" />
                </div>
              </div>

              {/* Folder Selector */}
              <div style={{ marginTop: 12, padding: 10, background: theme.colors.blueSoft, borderRadius: 6 }}>
                <label style={{ fontSize: 12, fontWeight: 700, marginBottom: 4, display: 'block' }}>Save to Folder</label>
                <select
                  value={targetFolder}
                  onChange={(e) => setTargetFolder(e.target.value)}
                  style={{
                    width: "100%",
                    padding: "8px 10px",
                    borderRadius: 6,
                    border: `1px solid ${theme.colors.border}`,
                    fontSize: 13,
                    background: "#fff",
                    cursor: "pointer"
                  }}
                >
                  {allFolderPaths.map((path) => (
                    <option key={path} value={path}>
                      {path === "" ? "🏠 Home (root)" : `📁 ${path}`}
                    </option>
                  ))}
                </select>
              </div>

              {/* Term selector row */}
              <div style={{ marginTop: 16 }}>
                <label style={{ fontSize: 12, fontWeight: 700, marginBottom: 4, display: 'block' }}>Term (optional)</label>
                {terms.length > 0 ? (
                  <select
                    value={termId}
                    onChange={(e) => setTermId(e.target.value)}
                    style={{ ...styles.input, cursor: "pointer", maxWidth: 300 }}
                  >
                    <option value="">No term selected</option>
                    {terms.map((t) => (
                      <option key={t._id} value={t._id}>
                        {t.name} {t.isActive ? "(Current)" : ""}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div style={{ fontSize: 13, color: theme.colors.textSecondary, fontStyle: "italic" }}>
                    No terms set up yet. Assessments will not be assigned to a term.
                  </div>
                )}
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

              <div style={{ display: "flex", gap: 10, marginTop: 20, alignItems: "center" }}>
                <button style={{ ...btnStyle("primary"), opacity: (loading || pdfImportRunning) ? 0.6 : 1 }} onClick={uploadPdf} disabled={loading || pdfImportRunning}>
                  {pdfImportRunning
                    ? "⏳ Import in progress — check 🔔"
                    : loading
                      ? "Importing..."
                      : "Process with AI & Import"}
                </button>
                {pdfImportRunning && pdfImportTask && (
                  <span style={{ fontSize: 12, color: theme.colors.textSecondary }}>
                    {pdfImportTask.message}
                  </span>
                )}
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
        {/* Folder Cards Grid */}
        <div style={{ marginBottom: 24 }}>
          {/* Header */}
          {(subfolders.length > 0 || (!currentPath && !isTrashMode) || (isTrashMode && trashFolders.length > 0)) && (
            <h3 style={{ fontSize: 14, fontWeight: 600, color: theme.colors.textSecondary, marginBottom: 12, textTransform: "uppercase" }}>
              {isTrashMode ? `Deleted Folders (${trashFolders.length})` : `Folders (${subfolders.length})`}
            </h3>
          )}

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 12 }}>
            {/* Render Folders (Normal or Trash) - Trash Card removed as it is now in breadcrumb */}
            {(isTrashMode ? trashFolders : subfolders).map((f) => {
              const name = isTrashMode ? f.name : f; // Trash has objects, normal has strings
              const id = isTrashMode ? f._id : dbFolders.find(dbf => dbf.path === (currentPath ? `${currentPath}/${f}` : f))?._id;

              return (
                <div
                  key={isTrashMode ? f._id : name}
                  onClick={() => !isTrashMode && navigateToFolder(name)}
                  style={{
                    padding: 16,
                    border: `1px solid ${theme.colors.border}`,
                    borderRadius: 12,
                    background: isTrashMode ? theme.colors.error + "08" : theme.colors.surface,
                    cursor: isTrashMode ? "default" : "pointer",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between", // Spread content
                    gap: 12,
                    transition: "all 0.2s",
                    boxShadow: theme.shadows.card,
                    position: "relative"
                  }}
                  onMouseEnter={(e) => {
                    if (!isTrashMode) {
                      e.currentTarget.style.transform = "translateY(-2px)";
                      e.currentTarget.style.boxShadow = "0 4px 12px rgba(0,0,0,0.1)";
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (!isTrashMode) {
                      e.currentTarget.style.transform = "translateY(0)";
                      e.currentTarget.style.boxShadow = theme.shadows.card;
                    }
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 12, overflow: "hidden", flex: 1 }}>
                    <span style={{ fontSize: 28, flexShrink: 0 }}>{isTrashMode ? "📁" : "📁"}</span>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600, color: theme.colors.text, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} title={name}>{name}</div>
                      <div style={{ fontSize: 12, color: theme.colors.textSecondary }}>
                        {isTrashMode ? getDaysUsed(f.deletedAt) : "Folder"}
                      </div>
                    </div>
                  </div>

                  {/* Actions */}
                  <div onClick={(e) => e.stopPropagation()} style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                    {isTrashMode ? (
                      <button
                        title="Restore"
                        onClick={() => handleRestore("folder", id)}
                        style={{ ...btnStyle("ghost"), padding: 4, color: theme.colors.success }}
                      >
                        ♻️
                      </button>
                    ) : (
                      id && ( // Only show actions if mapped to a DB folder
                        <>
                          <button
                            title="Move Folder"
                            onClick={() => {
                              setMovingAssessment({ _id: id, type: "folder", name: name });
                              setMoveTargetPath(currentPath || "");
                              setShowMoveDialog(true);
                            }}
                            style={{
                              border: `1px solid ${theme.colors.border}`,
                              background: "white",
                              color: theme.colors.textSecondary,
                              cursor: "pointer",
                              fontSize: 10,
                              padding: "4px 8px",
                              borderRadius: 4,
                              fontWeight: 600
                            }}
                          >
                            Move
                          </button>
                          <button
                            title="Delete"
                            onClick={() => handleDeleteFolder(id, name)}
                            style={{
                              border: "none",
                              background: theme.colors.error,
                              color: "white", // White X
                              cursor: "pointer",
                              fontSize: 12,
                              width: 24,
                              height: 24,
                              borderRadius: 4, // Squarish
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                            }}
                          >
                            ✕
                          </button>
                        </>
                      )
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Assessments List */}
        <div>
          <h3 style={{ fontSize: 14, fontWeight: 600, color: theme.colors.textSecondary, marginBottom: 12, textTransform: "uppercase" }}>
            {isTrashMode ? `Deleted Assessments (${trashAssessments.length})` : `Assessments (${assessmentsAtPath.length})`}
          </h3>

          {(isTrashMode ? trashAssessments : assessmentsAtPath).length === 0 ? (
            <div style={{ padding: 40, textAlign: "center", border: `2px dashed ${theme.colors.border}`, borderRadius: 16, color: theme.colors.textSecondary }}>
              <h3>{isTrashMode ? "🗑️ Trash is empty" : "📂 Empty folder"}</h3>
              {!isTrashMode && <p>Use <strong>+ New Folder</strong> or <strong>+ Create Assessments</strong> to add content.</p>}
            </div>
          ) : (
            <div style={styles.tableCard}>
              <table style={styles.table}>
                <thead>
                  <tr>
                    <th style={{ ...styles.th, width: 40 }}>
                      {!isTrashMode && (
                        <input
                          type="checkbox"
                          checked={assessmentsAtPath.length > 0 && selectedIds.size === assessmentsAtPath.length}
                          onChange={toggleSelectAll}
                          style={{ cursor: "pointer" }}
                        />
                      )}
                    </th>
                    <th style={styles.th}>Title</th>
                    <th style={styles.th}>Subject</th>
                    <th style={styles.th}>Questions</th>
                    <th style={styles.th}>{isTrashMode ? "Deleted" : "Last Updated"}</th>
                    <th style={{ ...styles.th, textAlign: "right" }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {(isTrashMode ? trashAssessments : assessmentsAtPath).map((a) => (
                    <tr key={a._id} style={{ background: selectedIds.has(a._id) ? theme.colors.primary + "08" : "transparent" }}>
                      <td style={styles.td}>
                        {!isTrashMode && (
                          <input
                            type="checkbox"
                            checked={selectedIds.has(a._id)}
                            onChange={() => toggleSelection(a._id)}
                            style={{ cursor: "pointer" }}
                          />
                        )}
                      </td>
                      <td style={styles.td}>
                        <div style={{ fontWeight: 600, color: theme.colors.text }}>{a.title || "Untitled"}</div>
                        {isTrashMode && <div style={{ fontSize: 11, color: theme.colors.error }}>{getDaysUsed(a.deletedAt)}</div>}
                      </td>
                      <td style={styles.td}>{a.subject || "–"}</td>
                      <td style={styles.td}>{Array.isArray(a.questions) ? a.questions.length : "–"}</td>
                      <td style={styles.td}>
                        {isTrashMode ? safeDate(a.deletedAt) : safeDate(a.updatedAt || a.createdAt || a.date)}
                      </td>
                      <td style={{ ...styles.td, textAlign: "right" }}>
                        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                          {isTrashMode ? (
                            <button
                              style={{ ...btnStyle("primary"), padding: "4px 10px", fontSize: 12 }}
                              onClick={() => handleRestore("assessment", a._id)}
                            >
                              Restore
                            </button>
                          ) : (
                            <>
                              <button
                                style={{
                                  padding: "4px 10px",
                                  border: `1px solid ${theme.colors.border}`,
                                  borderRadius: 4,
                                  background: "transparent",
                                  color: theme.colors.textSecondary,
                                  fontSize: 12,
                                  fontWeight: 600,
                                  cursor: "pointer",
                                }}
                                onClick={() => {
                                  setMovingAssessment(a);
                                  setMoveTargetPath(a.folderPath || "");
                                  setShowMoveDialog(true);
                                }}
                              >
                                Move
                              </button>
                              <Link to={`/assessments/${a._id}`} style={{ fontWeight: 600, color: theme.colors.primary, textDecoration: "none", fontSize: 13, padding: "4px 8px" }}>
                                Open
                              </Link>
                              <button
                                title="Delete"
                                onClick={() => handleDeleteAssessment(a._id, a.title)}
                                style={{
                                  border: "none",
                                  background: theme.colors.error,
                                  color: "white",
                                  cursor: "pointer",
                                  fontSize: 12,
                                  width: 24,
                                  height: 24,
                                  borderRadius: 4,
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  marginLeft: 4
                                }}
                              >
                                ✕
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Confirmation Modal */}
      {showConfirm && (
        <div style={{
          position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)",
          display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000
        }}>
          <div style={{
            background: theme.colors.surface, borderRadius: 12, padding: 24,
            maxWidth: 400, boxShadow: "0 8px 32px rgba(0,0,0,0.2)"
          }}>
            <h3 style={{ marginTop: 0 }}>Confirm Action</h3>
            <p style={{ color: theme.colors.textSecondary }}>{showConfirm.message}</p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 20 }}>
              <button style={btnStyle("ghost")} onClick={() => setShowConfirm(null)}>Cancel</button>
              <button style={btnStyle("primary")} onClick={() => {
                showConfirm.onConfirm();
                setShowConfirm(null);
              }}>Confirm</button>
            </div>
          </div>
        </div>
      )}

      {/* Move Dialog Popup */}
      {showMoveDialog && (
        <div style={{
          position: "fixed",
          inset: 0,
          background: "rgba(0,0,0,0.5)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          zIndex: 999,
        }}>
          <div style={{
            background: theme.colors.surface,
            borderRadius: 12,
            padding: 24,
            minWidth: 400,
            maxWidth: 500,
            boxShadow: "0 8px 32px rgba(0,0,0,0.2)",
          }}>
            <h3 style={{ margin: 0, marginBottom: 16, color: theme.colors.text }}>
              {movingAssessment ? (movingAssessment.type === "folder" ? `Move Folder "${movingAssessment.name}"` : `Move "${movingAssessment.title}"`) : `Move ${selectedIds.size} Assessments`}
            </h3>

            <div style={{ marginBottom: 16 }}>
              <label style={{ fontSize: 13, fontWeight: 600, display: "block", marginBottom: 8 }}>Select destination folder:</label>
              <select
                value={moveTargetPath}
                onChange={(e) => setMoveTargetPath(e.target.value)}
                style={{
                  width: "100%",
                  padding: "10px 12px",
                  borderRadius: 6,
                  border: `1px solid ${theme.colors.border}`,
                  fontSize: 14,
                  background: "#fff",
                }}
              >
                {allFolderPaths.map((path) => (
                  <option key={path} value={path} disabled={movingAssessment?.type === "folder" && (path === (currentPath ? `${currentPath}/${movingAssessment.name}` : movingAssessment.name) || path.startsWith((currentPath ? `${currentPath}/${movingAssessment.name}` : movingAssessment.name) + "/"))}>
                    {path === "" ? "🏠 Home (root)" : `📁 ${path}`}
                  </option>
                ))}
              </select>
            </div>

            <div style={{ display: "flex", gap: 12, justifyContent: "flex-end" }}>
              <button
                style={btnStyle("ghost")}
                onClick={() => {
                  setShowMoveDialog(false);
                  setMovingAssessment(null);
                }}
              >
                Cancel
              </button>
              <button
                style={btnStyle("primary")}
                onClick={async () => {
                  if (movingAssessment) {
                    if (movingAssessment.type === "folder") {
                      await moveFolder(movingAssessment._id, moveTargetPath, movingAssessment.name);
                    } else {
                      await moveAssessment(movingAssessment._id, moveTargetPath);
                    }
                  } else {
                    await bulkMove(moveTargetPath);
                  }
                  setShowMoveDialog(false);
                  setMovingAssessment(null);
                }}
              >
                {isBulkMoving ? "Moving..." : "Move Here"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Assessments to Folder Modal */}
      {showAddToFolder && (
        <div style={{
          position: "fixed",
          inset: 0,
          background: "rgba(0,0,0,0.5)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          zIndex: 999,
        }}>
          <div style={{
            background: theme.colors.surface,
            borderRadius: 12,
            padding: 24,
            width: 600,
            maxHeight: "80vh",
            display: "flex",
            flexDirection: "column",
            boxShadow: "0 8px 32px rgba(0,0,0,0.2)",
          }}>
            <h3 style={{ margin: "0 0 16px", color: theme.colors.text }}>
              Add Assessments to "{currentPath || "Home"}"
            </h3>

            <input
              style={{ ...styles.input, marginBottom: 16 }}
              placeholder="Search assessments..."
              value={addToFolderSearch}
              onChange={(e) => setAddToFolderSearch(e.target.value)}
              autoFocus
            />

            <div style={{ flex: 1, overflowY: "auto", border: `1px solid ${theme.colors.border}`, borderRadius: 8, marginBottom: 16 }}>
              <table style={styles.table}>
                <thead>
                  <tr>
                    <th style={{ ...styles.th, width: 40 }}>
                      <input
                        type="checkbox"
                        onChange={() => {
                          // Toggle all visible
                          const visible = assessments
                            .filter(a => a.folderPath !== currentPath)
                            .filter(a => !addToFolderSearch || (a.title || "").toLowerCase().includes(addToFolderSearch.toLowerCase()));

                          if (addToFolderSelected.size === visible.length && visible.length > 0) {
                            setAddToFolderSelected(new Set());
                          } else {
                            const next = new Set();
                            visible.forEach(a => next.add(a._id));
                            setAddToFolderSelected(next);
                          }
                        }}
                        checked={addToFolderSelected.size > 0 && assessments.filter(a => a.folderPath !== currentPath).filter(a => !addToFolderSearch || (a.title || "").toLowerCase().includes(addToFolderSearch.toLowerCase())).length === addToFolderSelected.size}
                      />
                    </th>
                    <th style={styles.th}>Assessment</th>
                    <th style={styles.th}>Current Location</th>
                  </tr>
                </thead>
                <tbody>
                  {assessments
                    .filter(a => a.folderPath !== currentPath) // Hide ones already here
                    .filter(a => !addToFolderSearch || (a.title || "").toLowerCase().includes(addToFolderSearch.toLowerCase()))
                    .map(a => (
                      <tr key={a._id} style={{ background: addToFolderSelected.has(a._id) ? theme.colors.primary + "08" : "transparent" }}>
                        <td style={styles.td}>
                          <input
                            type="checkbox"
                            checked={addToFolderSelected.has(a._id)}
                            onChange={() => {
                              const next = new Set(addToFolderSelected);
                              if (next.has(a._id)) next.delete(a._id);
                              else next.add(a._id);
                              setAddToFolderSelected(next);
                            }}
                            style={{ cursor: "pointer" }}
                          />
                        </td>
                        <td style={styles.td}>
                          <div style={{ fontWeight: 600 }}>{a.title}</div>
                          <div style={{ fontSize: 12, color: theme.colors.textSecondary }}>{a.subject}</div>
                        </td>
                        <td style={styles.td}>
                          <div style={{ fontSize: 12, padding: "2px 6px", background: theme.colors.bg, borderRadius: 4, display: "inline-block" }}>
                            {a.folderPath ? `📁 ${a.folderPath}` : "🏠 Home"}
                          </div>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
              {assessments.filter(a => a.folderPath !== currentPath).length === 0 && (
                <div style={{ padding: 20, textAlign: "center", color: theme.colors.textSecondary }}>
                  No other assessments found to add.
                </div>
              )}
            </div>

            <div style={{ display: "flex", gap: 12, justifyContent: "flex-end", alignItems: "center" }}>
              <div style={{ marginRight: "auto", fontSize: 13, color: theme.colors.textSecondary }}>
                {addToFolderSelected.size} selected
              </div>
              <button
                style={btnStyle("ghost")}
                onClick={() => {
                  setShowAddToFolder(false);
                  setAddToFolderSelected(new Set());
                }}
              >
                Cancel
              </button>
              <button
                style={btnStyle("primary")}
                disabled={addToFolderSelected.size === 0 || isBulkMoving}
                onClick={addAssessmentsToFolder}
              >
                {isBulkMoving ? "Moving..." : "Move Selection Here"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
