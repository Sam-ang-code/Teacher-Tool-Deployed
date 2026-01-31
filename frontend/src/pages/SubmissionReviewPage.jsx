// frontend/src/pages/SubmissionReviewPage.jsx
import React, { useEffect, useMemo, useState } from "react";
import { useParams, Link } from "react-router-dom";
import api from "../api.js";

const styles = {
  page: { maxWidth: 980, margin: "0 auto" },
  back: { textDecoration: "none", color: "#4f46e5", fontWeight: 900, fontSize: 13 },
  h1: { margin: "10px 0 0", fontSize: 20, fontWeight: 900, color: "#111827" },
  sub: { margin: "6px 0 0", color: "#6b7280", lineHeight: 1.4, fontSize: 13 },

  card: { border: "1px solid #e6e8ef", borderRadius: 18, padding: 14, background: "#ffffff", marginTop: 12 },
  qHead: { display: "flex", gap: 10, justifyContent: "space-between", alignItems: "flex-start" },
  qTitle: { margin: 0, fontSize: 14, fontWeight: 900, color: "#111827" },
  meta: { fontSize: 12, color: "#6b7280" },

  pre: {
    background: "#f9fafb",
    border: "1px solid #eef0f6",
    borderRadius: 14,
    padding: 12,
    margin: "10px 0 0",
    whiteSpace: "pre-wrap",
    wordBreak: "break-word",
    fontSize: 13,
  },

  // ✅ Critical: prevent grid children from overflowing into each other
  row2: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)",
    gap: 10,
    marginTop: 10,
    alignItems: "start",
  },
  col: {
    minWidth: 0, // ✅ stops right column from overlapping left column
  },

  input: {
    width: "100%",
    boxSizing: "border-box",
    padding: "10px 12px",
    borderRadius: 12,
    border: "1px solid #e5e7eb",
    outline: "none",
    background: "#ffffff",
  },
  textarea: {
    width: "100%",
    boxSizing: "border-box",
    minHeight: 100,
    padding: 12,
    borderRadius: 12,
    border: "1px solid #e5e7eb",
    outline: "none",
    background: "#ffffff",
  },
  label: { fontSize: 12, fontWeight: 900, color: "#111827", display: "block", marginBottom: 6 },

  chip: (tone) => ({
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    padding: "4px 10px",
    borderRadius: 999,
    fontSize: 12,
    fontWeight: 900,
    border: "1px solid " + (tone === "ok" ? "#bbf7d0" : tone === "warn" ? "#fde68a" : "#fecaca"),
    background: tone === "ok" ? "#f0fdf4" : tone === "warn" ? "#fffbeb" : "#fef2f2",
    color: "#111827",
  }),

  btn: {
    padding: "10px 12px",
    borderRadius: 12,
    border: "1px solid #e5e7eb",
    background: "#111827",
    color: "#ffffff",
    fontWeight: 900,
    cursor: "pointer",
  },
  btnGhost: {
    padding: "10px 12px",
    borderRadius: 12,
    border: "1px solid #e5e7eb",
    background: "#ffffff",
    color: "#111827",
    fontWeight: 900,
    cursor: "pointer",
    boxSizing: "border-box",
  },

  // ✅ Wrap + width=100% prevents horizontal overlap into marks box
  ratingWrap: {
    display: "flex",
    gap: 10,
    flexWrap: "wrap",
    width: "100%",
    maxWidth: "100%",
  },
  ratingBtn: {
    flex: "1 1 180px",
    minWidth: 160,
    width: "100%",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    boxSizing: "border-box",
  },
  ratingBtnSelected: {
    background: "#eef2ff",
    border: "1px solid #c7d2fe",
    boxShadow: "0 0 0 2px rgba(99,102,241,0.15)",
  },

  hr: { border: "none", borderTop: "1px solid #eef0f6", margin: "12px 0" },
};

export default function SubmissionReviewPage() {
  const { id } = useParams(); // submissionId

  const [submission, setSubmission] = useState(null);
  const [error, setError] = useState("");

  const [saving, setSaving] = useState({});
  const [savedMsg, setSavedMsg] = useState({});
  const [saveErr, setSaveErr] = useState({});

  const [aiLoading, setAiLoading] = useState({});
  const [aiResult, setAiResult] = useState({});
  const [aiRubric, setAiRubric] = useState({});

  useEffect(() => {
    (async () => {
      try {
        const data = await api.getSubmission(id);
        setSubmission(data);
      } catch (e) {
        console.error(e);
        setError("Failed to load submission.");
      }
    })();
  }, [id]);

  const answers = useMemo(() => {
    return Array.isArray(submission?.answers) ? submission.answers : [];
  }, [submission]);

  const progress = useMemo(() => {
    const total = answers.length || 1;
    const reviewed = answers.filter((a) => {
      const rating = a.teacherRating || a.teacherVote || "";
      return (
        !!rating ||
        (a.teacherFeedback && String(a.teacherFeedback).trim().length > 0) ||
        typeof a.teacherAwardedPoints === "number"
      );
    }).length;
    return { reviewed, total };
  }, [answers]);

  async function saveReview(qIdx, patch) {
    setSaving((m) => ({ ...m, [qIdx]: true }));
    setSavedMsg((m) => ({ ...m, [qIdx]: "" }));
    setSaveErr((m) => ({ ...m, [qIdx]: "" }));

    // ✅ optimistic update so highlight changes immediately
    setSubmission((prev) => {
      if (!prev) return prev;
      const nextAnswers = Array.isArray(prev.answers) ? [...prev.answers] : [];
      nextAnswers[qIdx] = { ...nextAnswers[qIdx], ...patch };
      return { ...prev, answers: nextAnswers };
    });

    try {
      const updated = await api.reviewSubmissionAnswer(id, qIdx, patch);

      // ✅ merge backend response if it returns fields (teacherVote/teacherRating/etc)
      setSubmission((prev) => {
        if (!prev) return prev;
        const nextAnswers = Array.isArray(prev.answers) ? [...prev.answers] : [];
        nextAnswers[qIdx] = { ...nextAnswers[qIdx], ...(updated || {}) };
        return { ...prev, answers: nextAnswers };
      });

      setSavedMsg((m) => ({ ...m, [qIdx]: "Saved ✓" }));
      setTimeout(() => setSavedMsg((m) => ({ ...m, [qIdx]: "" })), 1200);
    } catch (e) {
      console.error(e);
      setSaveErr((m) => ({ ...m, [qIdx]: "Failed to save" }));
    } finally {
      setSaving((m) => ({ ...m, [qIdx]: false }));
    }
  }

  async function runAiHelper(qIdx, prompt, answer) {
    setAiLoading((m) => ({ ...m, [qIdx]: true }));
    try {
      const rubric = aiRubric[qIdx] || "";
      const res = await api.markAnswer({ question: prompt, answer, rubric });
      setAiResult((m) => ({ ...m, [qIdx]: res.data }));
    } catch (e) {
      console.error(e);
      setAiResult((m) => ({
        ...m,
        [qIdx]: { score: 0, grade: "Error", feedback: "AI helper failed. Check backend logs." },
      }));
    } finally {
      setAiLoading((m) => ({ ...m, [qIdx]: false }));
    }
  }

  if (error) return <p style={{ color: "crimson" }}>{error}</p>;
  if (!submission) return <p>Loading...</p>;

  const studentId = submission.student?._id || submission.student;
  const studentName = submission.student?.name || "Student";
  const assessmentTitle = submission.assessment?.title || "Assessment";

  return (
    <div style={styles.page}>
      <Link to={`/students/${studentId}`} style={styles.back}>
        ← Back to student
      </Link>

      <h1 style={styles.h1}>
        Review: {studentName} – {assessmentTitle}
      </h1>
      <p style={styles.sub}>
        {progress.reviewed}/{progress.total} questions reviewed
      </p>

      {answers.map((a, idx) => {
        // ✅ support either field name returned by backend
        const rating = a.teacherVote || a.teacherRating || ""; // "up" | "down" | ""
        const reviewed =
          !!rating ||
          (a.teacherFeedback && String(a.teacherFeedback).trim().length > 0) ||
          typeof a.teacherAwardedPoints === "number";

        const ai = aiResult[idx];

        const upSelected = rating === "up";
        const downSelected = rating === "down";

        const upStyle = {
          ...styles.btnGhost,
          ...styles.ratingBtn,
          ...(upSelected ? styles.ratingBtnSelected : null),
          opacity: saving[idx] ? 0.6 : 1,
        };

        const downStyle = {
          ...styles.btnGhost,
          ...styles.ratingBtn,
          ...(downSelected ? styles.ratingBtnSelected : null),
          opacity: saving[idx] ? 0.6 : 1,
        };

        return (
          <div key={idx} style={styles.card}>
            <div style={styles.qHead}>
              <div>
                <p style={styles.qTitle}>
                  Q{idx + 1}: {a.prompt || "Question"}
                </p>
                <div style={styles.meta}>
                  Max points: <strong>{a.maxPoints ?? "–"}</strong>{" "}
                  {reviewed ? (
                    <span style={{ marginLeft: 8, ...styles.chip("ok") }}>Reviewed</span>
                  ) : (
                    <span style={{ marginLeft: 8, ...styles.chip("warn") }}>Needs review</span>
                  )}
                </div>
              </div>
              <div style={{ textAlign: "right" }}>
                {saving[idx] ? (
                  <span style={styles.chip("warn")}>Saving…</span>
                ) : savedMsg[idx] ? (
                  <span style={styles.chip("ok")}>{savedMsg[idx]}</span>
                ) : saveErr[idx] ? (
                  <span style={styles.chip("bad")}>{saveErr[idx]}</span>
                ) : null}
              </div>
            </div>

            <pre style={styles.pre}>{a.answer || "– (no answer) –"}</pre>

            <div style={{ marginTop: 10, fontSize: 13 }}>
              <div>
                <strong>AI feedback:</strong> <span style={{ color: "#111827" }}>{a.aiFeedback || "–"}</span>
              </div>
              <div style={{ marginTop: 6 }}>
                <strong>AI confidence:</strong>{" "}
                {a.aiConfidence !== undefined ? Math.round(a.aiConfidence * 100) + "%" : "–"}
              </div>
            </div>

            <hr style={styles.hr} />

            <div style={styles.row2}>
              <div style={styles.col}>
                <label style={styles.label}>Teacher marks</label>
                <input
                  type="number"
                  style={styles.input}
                  defaultValue={a.teacherAwardedPoints ?? a.awardedPoints ?? ""}
                  min={0}
                  max={a.maxPoints}
                  disabled={!!saving[idx]}
                  onBlur={(e) =>
                    saveReview(idx, {
                      teacherAwardedPoints: Number(e.target.value),
                    })
                  }
                />
              </div>

              <div style={styles.col}>
                <label style={styles.label}>Quick rating</label>
                <div style={styles.ratingWrap}>
                  <button
                    type="button"
                    style={upStyle}
                    disabled={!!saving[idx]}
                    // ✅ write both keys so highlight works no matter which the backend uses
                    onClick={() => saveReview(idx, { teacherVote: "up", teacherRating: "up" })}
                    aria-pressed={upSelected}
                    title="Agree with AI"
                  >
                    👍 {upSelected ? "Agreed" : "Agree"}
                  </button>

                  <button
                    type="button"
                    style={downStyle}
                    disabled={!!saving[idx]}
                    onClick={() => saveReview(idx, { teacherVote: "down", teacherRating: "down" })}
                    aria-pressed={downSelected}
                    title="Disagree with AI"
                  >
                    👎 {downSelected ? "Disagreed" : "Disagree"}
                  </button>
                </div>

                {/* Optional clarity */}
                {rating ? (
                  <div style={{ marginTop: 8, fontSize: 12, color: "#6b7280" }}>
                    Selected: <strong>{rating === "up" ? "Agree" : "Disagree"}</strong>
                  </div>
                ) : null}
              </div>
            </div>

            <div style={{ marginTop: 10 }}>
              <label style={styles.label}>Teacher feedback</label>
              <textarea
                style={styles.textarea}
                defaultValue={a.teacherFeedback || ""}
                disabled={!!saving[idx]}
                onBlur={(e) => saveReview(idx, { teacherFeedback: e.target.value })}
                placeholder="Add feedback the student will see…"
              />
            </div>

            <div style={{ marginTop: 10 }}>
              <details>
                <summary style={{ cursor: "pointer", fontWeight: 900, color: "#111827" }}>
                  AI helper (optional)
                </summary>
                <div style={{ marginTop: 10 }}>
                  <label style={styles.label}>Rubric / marking notes (optional)</label>
                  <textarea
                    style={styles.textarea}
                    value={aiRubric[idx] || ""}
                    onChange={(e) => setAiRubric((m) => ({ ...m, [idx]: e.target.value }))}
                    placeholder="Paste rubric notes here to guide the AI (optional)…"
                  />

                  <div style={{ display: "flex", gap: 10, marginTop: 10, flexWrap: "wrap" }}>
                    <button
                      type="button"
                      style={styles.btn}
                      onClick={() => runAiHelper(idx, a.prompt || "", a.answer || "")}
                      disabled={!!aiLoading[idx]}
                    >
                      {aiLoading[idx] ? "Running…" : "Get AI suggestion"}
                    </button>
                    {ai ? (
                      <span style={styles.chip("ok")}>
                        Suggested: {Math.round(ai.score)}% ({ai.grade})
                      </span>
                    ) : null}
                  </div>

                  {ai ? (
                    <div style={{ marginTop: 10 }}>
                      <div style={{ fontSize: 13, color: "#111827" }}>
                        <strong>AI suggestion:</strong>
                      </div>
                      <div style={{ marginTop: 6, color: "#111827", lineHeight: 1.45 }}>
                        {ai.feedback}
                      </div>
                    </div>
                  ) : null}
                </div>
              </details>
            </div>

            {a.reviewedAt ? (
              <div style={{ marginTop: 10, fontSize: 12, color: "#6b7280" }}>
                Last updated: {new Date(a.reviewedAt).toLocaleString()}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
