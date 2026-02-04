// frontend/src/pages/AssessmentDetailPage.jsx
import React, { useEffect, useMemo, useState } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import api from "../api.js";
import { theme, btnStyle } from "../theme.js";

// ─────────────────────────────────────────────────────────────
// Styles
// ─────────────────────────────────────────────────────────────
const styles = {
  container: {
    maxWidth: 900,
    margin: "0 auto",
    padding: "24px 32px 64px",
    fontFamily: theme.fonts.body,
    background: theme.colors.bg,
    minHeight: "100vh",
  },
  backLink: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    color: theme.colors.textSecondary,
    textDecoration: "none",
    fontSize: 14,
    fontWeight: 500,
    marginBottom: 16,
  },
  header: {
    display: "flex",
    alignItems: "center",
    gap: 16,
    marginBottom: 24,
    flexWrap: "wrap",
  },
  title: {
    fontSize: 28,
    fontWeight: 700,
    color: theme.colors.text,
    fontFamily: theme.fonts.heading,
    margin: 0,
  },
  headerActions: {
    display: "flex",
    gap: 10,
    marginLeft: "auto",
  },
  metaRow: {
    display: "flex",
    gap: 16,
    marginBottom: 24,
    flexWrap: "wrap",
  },
  metaInput: {
    flex: 1,
    minWidth: 200,
  },
  label: {
    display: "block",
    fontSize: 12,
    fontWeight: 600,
    color: theme.colors.textSecondary,
    marginBottom: 6,
    textTransform: "uppercase",
    letterSpacing: "0.5px",
  },
  input: {
    width: "100%",
    padding: "12px 14px",
    fontSize: 15,
    border: `1px solid ${theme.colors.border}`,
    borderRadius: theme.radius.sm,
    background: theme.colors.surface,
    color: theme.colors.text,
    outline: "none",
    transition: "border-color 150ms, box-shadow 150ms",
  },
  inputFocus: {
    borderColor: theme.colors.primary,
    boxShadow: `0 0 0 3px ${theme.colors.primary}33`,
  },
  questionsHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 16,
    marginTop: 8,
  },
  questionsTitle: {
    fontSize: 18,
    fontWeight: 700,
    color: theme.colors.text,
    margin: 0,
  },
  questionCount: {
    fontSize: 14,
    color: theme.colors.textSecondary,
    fontWeight: 500,
  },
  questionCard: {
    background: theme.colors.surface,
    border: `1px solid ${theme.colors.border}`,
    borderRadius: theme.radius.md,
    marginBottom: 16,
    overflow: "hidden",
    boxShadow: "0 2px 8px rgba(55,45,6,0.04)",
    transition: "box-shadow 150ms, border-color 150ms",
  },
  questionCardHover: {
    borderColor: theme.colors.borderStrong,
    boxShadow: "0 4px 16px rgba(55,45,6,0.08)",
  },
  questionCardAi: {
    background: "#F0F8FF", // Light blue tint
    borderColor: "#B3E5FC",
  },
  aiBadge: {
    display: "inline-flex",
    alignItems: "center",
    gap: 4,
    fontSize: 11,
    fontWeight: 700,
    color: "#0277BD",
    background: "#E1F5FE",
    padding: "2px 8px",
    borderRadius: 12,
    border: "1px solid #B3E5FC",
    marginLeft: 12,
  },
  questionHeader: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    padding: "14px 16px",
    background: theme.colors.muted,
    borderBottom: `1px solid ${theme.colors.border}`,
  },
  questionNumber: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: 40,
    height: 40,
    background: theme.colors.primary,
    color: theme.colors.text,
    borderRadius: theme.radius.sm,
    fontWeight: 700,
    fontSize: 14,
    flexShrink: 0,
  },
  questionHeaderInputs: {
    flex: 1,
    display: "flex",
    gap: 12,
    alignItems: "center",
    flexWrap: "wrap",
  },
  numberInput: {
    width: 80,
    padding: "8px 10px",
    fontSize: 14,
    fontWeight: 600,
    border: `1px solid ${theme.colors.border}`,
    borderRadius: theme.radius.sm,
    background: theme.colors.surface,
    textAlign: "center",
  },
  typeSelect: {
    padding: "8px 12px",
    fontSize: 14,
    border: `1px solid ${theme.colors.border}`,
    borderRadius: theme.radius.sm,
    background: theme.colors.surface,
    cursor: "pointer",
  },
  pointsInput: {
    width: 70,
    padding: "8px 10px",
    fontSize: 14,
    border: `1px solid ${theme.colors.border}`,
    borderRadius: theme.radius.sm,
    background: theme.colors.surface,
    textAlign: "center",
  },
  questionActions: {
    display: "flex",
    gap: 4,
    marginLeft: "auto",
  },
  iconBtn: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: 32,
    height: 32,
    border: "none",
    borderRadius: theme.radius.sm,
    background: "transparent",
    cursor: "pointer",
    color: theme.colors.textSecondary,
    fontSize: 16,
    transition: "background 120ms, color 120ms",
  },
  iconBtnHover: {
    background: "rgba(55,45,6,0.08)",
    color: theme.colors.text,
  },
  iconBtnDanger: {
    color: theme.colors.error,
  },
  questionBody: {
    padding: "16px",
  },
  promptLabel: {
    fontSize: 12,
    fontWeight: 600,
    color: theme.colors.textSecondary,
    marginBottom: 8,
    textTransform: "uppercase",
    letterSpacing: "0.5px",
  },
  textarea: {
    width: "100%",
    padding: "12px 14px",
    fontSize: 14,
    lineHeight: 1.6,
    border: `1px solid ${theme.colors.border}`,
    borderRadius: theme.radius.sm,
    background: theme.colors.surface,
    color: theme.colors.text,
    resize: "vertical",
    minHeight: 80,
    outline: "none",
    transition: "border-color 150ms, box-shadow 150ms",
    fontFamily: theme.fonts.body,
  },
  section: {
    marginTop: 16,
    paddingTop: 16,
    borderTop: `1px solid ${theme.colors.border}`,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: 700,
    color: theme.colors.text,
    marginBottom: 10,
    display: "flex",
    alignItems: "center",
    gap: 8,
  },
  choiceRow: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    marginBottom: 8,
  },
  choiceRadio: {
    width: 18,
    height: 18,
    cursor: "pointer",
    accentColor: theme.colors.primary,
  },
  choiceInput: {
    flex: 1,
    padding: "10px 12px",
    fontSize: 14,
    border: `1px solid ${theme.colors.border}`,
    borderRadius: theme.radius.sm,
    background: theme.colors.surface,
  },
  alsoAcceptRow: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    marginBottom: 8,
  },
  addBtn: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    padding: "8px 14px",
    fontSize: 13,
    fontWeight: 600,
    color: theme.colors.text,
    background: "transparent",
    border: `1px dashed ${theme.colors.border}`,
    borderRadius: theme.radius.sm,
    cursor: "pointer",
    transition: "background 120ms, border-color 120ms",
  },
  addBtnHover: {
    background: theme.colors.muted,
    borderColor: theme.colors.borderStrong,
  },
  addQuestionBtn: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    width: "100%",
    padding: "20px",
    fontSize: 15,
    fontWeight: 600,
    color: theme.colors.textSecondary,
    background: theme.colors.surface,
    border: `2px dashed ${theme.colors.border}`,
    borderRadius: theme.radius.md,
    cursor: "pointer",
    transition: "background 150ms, border-color 150ms, color 150ms",
    marginTop: 8,
  },
  addQuestionBtnHover: {
    background: theme.colors.muted,
    borderColor: theme.colors.primary,
    color: theme.colors.text,
  },
  savedMsg: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    padding: "8px 14px",
    background: "#E8F5E9",
    color: theme.colors.success,
    borderRadius: theme.radius.pill,
    fontSize: 13,
    fontWeight: 600,
  },
  errorMsg: {
    padding: "12px 16px",
    background: "#FFEBEE",
    color: theme.colors.error,
    borderRadius: theme.radius.sm,
    fontSize: 14,
    marginBottom: 16,
  },
  unsavedBadge: {
    display: "inline-flex",
    alignItems: "center",
    padding: "4px 10px",
    background: theme.colors.secondary,
    color: theme.colors.text,
    borderRadius: theme.radius.pill,
    fontSize: 12,
    fontWeight: 600,
  },
  emptyState: {
    textAlign: "center",
    padding: "48px 24px",
    color: theme.colors.textSecondary,
  },
  emptyIcon: {
    fontSize: 48,
    marginBottom: 12,
    opacity: 0.5,
  },
};

export default function AssessmentDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [assessment, setAssessment] = useState(null);
  const [draft, setDraft] = useState(null);
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState("");
  const [hoveredCard, setHoveredCard] = useState(null);
  const [hoveredBtn, setHoveredBtn] = useState(null);

  // Check if there are unsaved changes
  const hasChanges = useMemo(() => {
    if (!assessment || !draft) return false;
    return JSON.stringify(assessment) !== JSON.stringify(draft);
  }, [assessment, draft]);

  useEffect(() => {
    (async () => {
      try {
        setErr("");
        const data = await api.getAssessment(id);

        const normalized = {
          ...data,
          questions: (data.questions || []).map((q) => ({
            ...q,
            maxPoints: q.maxPoints ?? q.maxMarks ?? 1,
            markingGuide: {
              criteriaText: q.markingGuide?.criteriaText ?? "",
              sampleAnswer: q.markingGuide?.sampleAnswer ?? "",
              alsoAccept: Array.isArray(q.markingGuide?.alsoAccept)
                ? q.markingGuide.alsoAccept
                : [],
            },
            choices: Array.isArray(q.choices) ? q.choices : [],
            correctChoiceIndex: q.correctChoiceIndex ?? null,
          })),
        };

        setAssessment(normalized);
        setDraft(structuredClone(normalized));
      } catch (e) {
        setErr(e?.response?.data?.error || "Failed to load assessment");
      }
    })();
  }, [id]);

  const questions = useMemo(() => draft?.questions || [], [draft]);

  // ─────────────────────────────────────────────────────────────
  // Question CRUD operations
  // ─────────────────────────────────────────────────────────────
  function updateQuestion(i, patch) {
    setDraft((prev) => {
      const next = structuredClone(prev);
      next.questions[i] = { ...next.questions[i], ...patch };
      return next;
    });
  }

  function updateMarkingGuide(i, patch) {
    setDraft((prev) => {
      const next = structuredClone(prev);
      next.questions[i].markingGuide = {
        ...(next.questions[i].markingGuide || {}),
        ...patch,
      };
      return next;
    });
  }

  function addQuestion() {
    setDraft((prev) => {
      const next = structuredClone(prev);
      const newNum = next.questions.length + 1;
      next.questions.push({
        number: String(newNum),
        prompt: "",
        type: "short",
        maxPoints: 1,
        markingGuide: {
          criteriaText: "",
          sampleAnswer: "",
          alsoAccept: [],
        },
        choices: [],
        correctChoiceIndex: null,
      });
      return next;
    });
    // Scroll to bottom after adding
    setTimeout(() => {
      window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" });
    }, 100);
  }

  function deleteQuestion(i) {
    if (!window.confirm(`Delete question ${questions[i]?.number || i + 1}? This cannot be undone.`)) {
      return;
    }
    setDraft((prev) => {
      const next = structuredClone(prev);
      next.questions.splice(i, 1);
      return next;
    });
  }

  function moveQuestion(i, direction) {
    const newIndex = i + direction;
    if (newIndex < 0 || newIndex >= questions.length) return;

    setDraft((prev) => {
      const next = structuredClone(prev);
      const [removed] = next.questions.splice(i, 1);
      next.questions.splice(newIndex, 0, removed);
      return next;
    });
  }

  // ─────────────────────────────────────────────────────────────
  // MCQ Choices
  // ─────────────────────────────────────────────────────────────
  function addChoice(i) {
    setDraft((prev) => {
      const next = structuredClone(prev);
      next.questions[i].choices = [...(next.questions[i].choices || []), ""];
      return next;
    });
  }

  function updateChoice(i, j, value) {
    setDraft((prev) => {
      const next = structuredClone(prev);
      next.questions[i].choices[j] = value;
      return next;
    });
  }

  function removeChoice(i, j) {
    setDraft((prev) => {
      const next = structuredClone(prev);
      next.questions[i].choices.splice(j, 1);
      // Adjust correctChoiceIndex if needed
      const correct = next.questions[i].correctChoiceIndex;
      if (correct === j) {
        next.questions[i].correctChoiceIndex = null;
      } else if (correct > j) {
        next.questions[i].correctChoiceIndex = correct - 1;
      }
      return next;
    });
  }

  function setCorrectChoice(i, j) {
    setDraft((prev) => {
      const next = structuredClone(prev);
      next.questions[i].correctChoiceIndex = j;
      return next;
    });
  }

  // ─────────────────────────────────────────────────────────────
  // Also Accept
  // ─────────────────────────────────────────────────────────────
  function addAlsoAccept(i) {
    setDraft((prev) => {
      const next = structuredClone(prev);
      const list = next.questions[i].markingGuide.alsoAccept || [];
      list.push("");
      next.questions[i].markingGuide.alsoAccept = list;
      return next;
    });
  }

  function updateAlsoAccept(i, j, value) {
    setDraft((prev) => {
      const next = structuredClone(prev);
      next.questions[i].markingGuide.alsoAccept[j] = value;
      return next;
    });
  }

  function removeAlsoAccept(i, j) {
    setDraft((prev) => {
      const next = structuredClone(prev);
      next.questions[i].markingGuide.alsoAccept.splice(j, 1);
      return next;
    });
  }

  // ─────────────────────────────────────────────────────────────
  // Save
  // ─────────────────────────────────────────────────────────────
  async function save() {
    try {
      setSaving(true);
      setSavedMsg("");
      setErr("");

      const updated = await api.updateAssessment(id, {
        title: draft.title,
        subject: draft.subject,
        date: draft.date,
        questions: draft.questions,
      });

      const normalized = {
        ...updated,
        questions: (updated.questions || []).map((q) => ({
          ...q,
          maxPoints: q.maxPoints ?? q.maxMarks ?? 1,
          markingGuide: {
            criteriaText: q.markingGuide?.criteriaText ?? "",
            sampleAnswer: q.markingGuide?.sampleAnswer ?? "",
            alsoAccept: Array.isArray(q.markingGuide?.alsoAccept)
              ? q.markingGuide.alsoAccept
              : [],
          },
          choices: Array.isArray(q.choices) ? q.choices : [],
          correctChoiceIndex: q.correctChoiceIndex ?? null,
        })),
      };

      setAssessment(normalized);
      setDraft(structuredClone(normalized));
      setSavedMsg("Changes saved!");
      setTimeout(() => setSavedMsg(""), 2500);
    } catch (e) {
      setErr(e?.response?.data?.error || "Failed to save changes");
    } finally {
      setSaving(false);
    }
  }

  // ─────────────────────────────────────────────────────────────
  // Render
  // ─────────────────────────────────────────────────────────────
  if (err && !draft) {
    return (
      <div style={styles.container}>
        <div style={styles.errorMsg}>{err}</div>
      </div>
    );
  }

  if (!draft) {
    return (
      <div style={styles.container}>
        <p style={{ color: theme.colors.textSecondary }}>Loading assessment...</p>
      </div>
    );
  }

  return (
    <div style={styles.container}>
      {/* Back link */}
      <Link to="/assessments" style={styles.backLink}>
        ← Back to Assessments
      </Link>

      {/* Header */}
      <div style={styles.header}>
        <h1 style={styles.title}>{draft.title || "(Untitled Assessment)"}</h1>
        {hasChanges && <span style={styles.unsavedBadge}>Unsaved changes</span>}
        <div style={styles.headerActions}>
          <button
            onClick={() => navigate(`/assessments/${id}/batch`)}
            style={btnStyle("ghost")}
          >
            📋 Batch Mark
          </button>
          <button
            onClick={save}
            disabled={saving || !hasChanges}
            style={btnStyle("primary", { opacity: saving || !hasChanges ? 0.6 : 1 })}
          >
            {saving ? "Saving..." : "💾 Save Changes"}
          </button>
        </div>
      </div>

      {savedMsg && <div style={styles.savedMsg}>✓ {savedMsg}</div>}
      {err && <div style={styles.errorMsg}>{err}</div>}

      {/* Meta fields */}
      <div style={styles.metaRow}>
        <div style={styles.metaInput}>
          <label style={styles.label}>Assessment Title</label>
          <input
            value={draft.title || ""}
            onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            style={styles.input}
            placeholder="e.g., Year 11 Chemistry Term 1 Exam"
          />
        </div>
        <div style={styles.metaInput}>
          <label style={styles.label}>Subject</label>
          <input
            value={draft.subject || ""}
            onChange={(e) => setDraft({ ...draft, subject: e.target.value })}
            style={styles.input}
            placeholder="e.g., Chemistry"
          />
        </div>
      </div>

      {/* Questions header */}
      <div style={styles.questionsHeader}>
        <h2 style={styles.questionsTitle}>Questions</h2>
        <span style={styles.questionCount}>{questions.length} question{questions.length !== 1 ? "s" : ""}</span>
      </div>

      {/* Questions list */}
      {questions.length === 0 ? (
        <div style={styles.emptyState}>
          <div style={styles.emptyIcon}>📝</div>
          <p>No questions yet. Add your first question below!</p>
        </div>
      ) : (
        <div>
          {questions.map((q, i) => (
            <div
              key={q._id || i}
              style={{
                ...styles.questionCard,
                ...(q.aiGenerated ? styles.questionCardAi : {}),
                ...(hoveredCard === i ? styles.questionCardHover : {}),
              }}
              onMouseEnter={() => setHoveredCard(i)}
              onMouseLeave={() => setHoveredCard(null)}
            >
              {/* Question header */}
              <div style={styles.questionHeader}>
                <div style={styles.questionNumber}>Q</div>
                <div style={styles.questionHeaderInputs}>
                  <input
                    value={q.number || ""}
                    onChange={(e) => updateQuestion(i, { number: e.target.value })}
                    style={styles.numberInput}
                    placeholder="#"
                    title="Question number (e.g., 1a, 2b)"
                  />
                  <select
                    value={q.type || "short"}
                    onChange={(e) => updateQuestion(i, { type: e.target.value })}
                    style={styles.typeSelect}
                  >
                    <option value="mcq">Multiple Choice</option>
                    <option value="short">Short Answer</option>
                    <option value="extended">Extended Response</option>
                  </select>
                  <input
                    type="number"
                    min={0}
                    value={q.maxPoints ?? 1}
                    onChange={(e) => updateQuestion(i, { maxPoints: Number(e.target.value) })}
                    style={styles.pointsInput}
                    title="Max points"
                  />
                  <span style={{ fontSize: 13, color: theme.colors.textSecondary }}>pts</span>
                  {q.aiGenerated && (
                    <span style={styles.aiBadge} title="This question's rubric/answer was generated by AI">
                      ✨ AI Generated
                    </span>
                  )}
                </div>
                <div style={styles.questionActions}>
                  <button
                    onClick={() => moveQuestion(i, -1)}
                    disabled={i === 0}
                    style={{
                      ...styles.iconBtn,
                      opacity: i === 0 ? 0.3 : 1,
                      cursor: i === 0 ? "not-allowed" : "pointer",
                    }}
                    title="Move up"
                  >
                    ⬆️
                  </button>
                  <button
                    onClick={() => moveQuestion(i, 1)}
                    disabled={i === questions.length - 1}
                    style={{
                      ...styles.iconBtn,
                      opacity: i === questions.length - 1 ? 0.3 : 1,
                      cursor: i === questions.length - 1 ? "not-allowed" : "pointer",
                    }}
                    title="Move down"
                  >
                    ⬇️
                  </button>
                  <button
                    onClick={() => deleteQuestion(i)}
                    style={{ ...styles.iconBtn, ...styles.iconBtnDanger }}
                    title="Delete question"
                  >
                    🗑️
                  </button>
                </div>
              </div>

              {/* Question body */}
              <div style={styles.questionBody}>
                {/* Prompt */}
                <div>
                  <div style={styles.promptLabel}>Question Text</div>
                  <textarea
                    value={q.prompt || ""}
                    onChange={(e) => updateQuestion(i, { prompt: e.target.value })}
                    style={styles.textarea}
                    placeholder="Enter the question text here..."
                    rows={3}
                  />
                </div>

                {/* MCQ Choices (only show if type is mcq) */}
                {q.type === "mcq" && (
                  <div style={styles.section}>
                    <div style={styles.sectionTitle}>
                      📋 Answer Choices
                      <span style={{ fontWeight: 400, fontSize: 12, color: theme.colors.textSecondary, marginLeft: 8 }}>
                        (select the correct answer)
                      </span>
                    </div>
                    {(q.choices || []).map((choice, j) => (
                      <div key={j} style={styles.choiceRow}>
                        <input
                          type="radio"
                          name={`correct-${i}`}
                          checked={q.correctChoiceIndex === j}
                          onChange={() => setCorrectChoice(i, j)}
                          style={styles.choiceRadio}
                          title="Mark as correct answer"
                        />
                        <span style={{ fontSize: 14, fontWeight: 600, color: theme.colors.textSecondary, width: 24 }}>
                          {String.fromCharCode(65 + j)}.
                        </span>
                        <input
                          value={choice}
                          onChange={(e) => updateChoice(i, j, e.target.value)}
                          style={styles.choiceInput}
                          placeholder={`Choice ${String.fromCharCode(65 + j)}`}
                        />
                        <button
                          onClick={() => removeChoice(i, j)}
                          style={{ ...styles.iconBtn, ...styles.iconBtnDanger }}
                          title="Remove choice"
                        >
                          ✕
                        </button>
                      </div>
                    ))}
                    <button
                      onClick={() => addChoice(i)}
                      style={{
                        ...styles.addBtn,
                        ...(hoveredBtn === `choice-${i}` ? styles.addBtnHover : {}),
                      }}
                      onMouseEnter={() => setHoveredBtn(`choice-${i}`)}
                      onMouseLeave={() => setHoveredBtn(null)}
                    >
                      + Add Choice
                    </button>
                  </div>
                )}

                {/* Marking Guide */}
                <div style={styles.section}>
                  <div style={styles.sectionTitle}>📝 Marking Guide</div>
                  <div style={{ marginBottom: 12 }}>
                    <div style={styles.promptLabel}>Marking Criteria</div>
                    <textarea
                      value={q.markingGuide?.criteriaText ?? ""}
                      onChange={(e) => updateMarkingGuide(i, { criteriaText: e.target.value })}
                      style={styles.textarea}
                      placeholder="Describe what the student should include for full marks..."
                      rows={3}
                    />
                  </div>
                  <div>
                    <div style={styles.promptLabel}>Sample Answer</div>
                    <textarea
                      value={q.markingGuide?.sampleAnswer ?? ""}
                      onChange={(e) => updateMarkingGuide(i, { sampleAnswer: e.target.value })}
                      style={styles.textarea}
                      placeholder="An example of a perfect answer..."
                      rows={3}
                    />
                  </div>
                </div>

                {/* Also Accept */}
                <div style={styles.section}>
                  <div style={styles.sectionTitle}>✓ Also Accept</div>
                  {(q.markingGuide?.alsoAccept || []).length === 0 ? (
                    <p style={{ margin: 0, fontSize: 13, color: theme.colors.textSecondary }}>
                      No alternative answers specified.
                    </p>
                  ) : (
                    <div>
                      {(q.markingGuide?.alsoAccept || []).map((item, j) => (
                        <div key={j} style={styles.alsoAcceptRow}>
                          <input
                            value={item}
                            onChange={(e) => updateAlsoAccept(i, j, e.target.value)}
                            style={{ ...styles.choiceInput }}
                            placeholder="Alternative acceptable answer..."
                          />
                          <button
                            onClick={() => removeAlsoAccept(i, j)}
                            style={{ ...styles.iconBtn, ...styles.iconBtnDanger }}
                            title="Remove"
                          >
                            ✕
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  <button
                    onClick={() => addAlsoAccept(i)}
                    style={{
                      ...styles.addBtn,
                      marginTop: 8,
                      ...(hoveredBtn === `also-${i}` ? styles.addBtnHover : {}),
                    }}
                    onMouseEnter={() => setHoveredBtn(`also-${i}`)}
                    onMouseLeave={() => setHoveredBtn(null)}
                  >
                    + Add Alternative Answer
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add Question button */}
      <button
        onClick={addQuestion}
        style={{
          ...styles.addQuestionBtn,
          ...(hoveredBtn === "add-question" ? styles.addQuestionBtnHover : {}),
        }}
        onMouseEnter={() => setHoveredBtn("add-question")}
        onMouseLeave={() => setHoveredBtn(null)}
      >
        ➕ Add New Question
      </button>
    </div>
  );
}
