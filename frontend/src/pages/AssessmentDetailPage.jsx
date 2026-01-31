import React, { useEffect, useMemo, useState } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import api from "../api.js";

export default function AssessmentDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [assessment, setAssessment] = useState(null);
  const [draft, setDraft] = useState(null);
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState("");

  useEffect(() => {
    (async () => {
      try {
        setErr("");
        const data = await api.getAssessment(id);

        // Ensure questions have required rubric fields (for old imported assessments)
        const normalized = {
          ...data,
          questions: (data.questions || []).map((q) => ({
            ...q,
            maxMarks: q.maxMarks ?? 1,
            markingGuide: {
              criteriaText: q.markingGuide?.criteriaText ?? "",
              sampleAnswer: q.markingGuide?.sampleAnswer ?? "",
              alsoAccept: Array.isArray(q.markingGuide?.alsoAccept)
                ? q.markingGuide.alsoAccept
                : [],
            },
          })),
        };

        setAssessment(normalized);
        setDraft(structuredClone(normalized)); // local editable copy
      } catch (e) {
        setErr(e?.response?.data?.error || "Failed to load assessment");
      }
    })();
  }, [id]);

  const questions = useMemo(() => draft?.questions || [], [draft]);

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

      // normalize again after save
      const normalized = {
        ...updated,
        questions: (updated.questions || []).map((q) => ({
          ...q,
          maxMarks: q.maxMarks ?? 1,
          markingGuide: {
            criteriaText: q.markingGuide?.criteriaText ?? "",
            sampleAnswer: q.markingGuide?.sampleAnswer ?? "",
            alsoAccept: Array.isArray(q.markingGuide?.alsoAccept)
              ? q.markingGuide.alsoAccept
              : [],
          },
        })),
      };

      setAssessment(normalized);
      setDraft(structuredClone(normalized));
      setSavedMsg("Saved.");
      setTimeout(() => setSavedMsg(""), 1500);
    } catch (e) {
      setErr(e?.response?.data?.error || "Failed to save changes");
    } finally {
      setSaving(false);
    }
  }

  if (err) return <p style={{ color: "crimson" }}>{err}</p>;
  if (!draft) return <p>Loading...</p>;

  return (
    <div>
      <Link to="/assessments">← Back to assessments</Link>

      <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 12 }}>
        <h2 style={{ margin: 0 }}>{draft.title || "(untitled)"}</h2>
        <button
          onClick={() => navigate(`/assessments/${id}/batch`)}
          style={{ marginLeft: "auto" }}
        >
          Batch Mark Students
        </button>
        <button
          onClick={save}
          disabled={saving}
          style={{ marginLeft: 12 }}
        >
          {saving ? "Saving..." : "Save changes"}
        </button>
      </div>

      {savedMsg && <p style={{ color: "green" }}>{savedMsg}</p>}

      <div style={{ display: "flex", gap: 12, marginTop: 8 }}>
        <div>
          <label>
            Title
            <input
              value={draft.title || ""}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
              style={{ display: "block", width: 320 }}
            />
          </label>
        </div>

        <div>
          <label>
            Subject
            <input
              value={draft.subject || ""}
              onChange={(e) => setDraft({ ...draft, subject: e.target.value })}
              style={{ display: "block", width: 240 }}
            />
          </label>
        </div>
      </div>

      <h3 style={{ marginTop: 18 }}>Questions</h3>

      {questions.length === 0 ? (
        <p>No questions.</p>
      ) : (
        <div>
          {questions.map((q, i) => (
            <div key={i} style={{ marginBottom: 18 }}>
              <div style={{ border: "1px solid #ddd", padding: 12 }}>
                <div style={{ marginBottom: 8 }}>
                  <div style={{ fontWeight: 600, fontSize: 16 }}>
                    Q{q.number || q.label || i + 1}. {q.prompt || q.questionText || "(no prompt)"}
                  </div>
                </div>

                <div style={{ display: "flex", gap: 12 }}>
                  <label>
                    Max marks
                    <input
                      type="number"
                      min={0}
                      value={q.maxMarks ?? 1}
                      onChange={(e) =>
                        updateQuestion(i, { maxMarks: Number(e.target.value) })
                      }
                      style={{ display: "block", width: 120 }}
                    />
                  </label>

                  <label>
                    Type
                    <select
                      value={q.type || "SHORT"}
                      onChange={(e) => updateQuestion(i, { type: e.target.value })}
                      style={{ display: "block", width: 160 }}
                    >
                      <option value="mcq">MCQ</option>
                      <option value="short">SHORT</option>
                      <option value="extended">EXTENDED</option>
                    </select>
                  </label>
                </div>

                <div style={{ marginTop: 12 }}>
                  <label style={{ display: "block" }}>
                    Criteria / marking notes
                    <textarea
                      rows={4}
                      value={q.markingGuide?.criteriaText ?? ""}
                      onChange={(e) =>
                        updateMarkingGuide(i, { criteriaText: e.target.value })
                      }
                      style={{ width: "100%", marginTop: 4 }}
                    />
                  </label>
                </div>

                <div style={{ marginTop: 12 }}>
                  <label style={{ display: "block" }}>
                    Sample answer
                    <textarea
                      rows={4}
                      value={q.markingGuide?.sampleAnswer ?? ""}
                      onChange={(e) =>
                        updateMarkingGuide(i, { sampleAnswer: e.target.value })
                      }
                      style={{ width: "100%", marginTop: 4 }}
                    />
                  </label>
                </div>

                <div style={{ marginTop: 12 }}>
                  <div style={{ fontWeight: 600, marginBottom: 6 }}>
                    Answers can also include
                  </div>

                  {(q.markingGuide?.alsoAccept || []).length === 0 ? (
                    <p style={{ marginTop: 0, color: "#555" }}>
                      No “also accept” items yet.
                    </p>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                      {(q.markingGuide?.alsoAccept || []).map((item, j) => (
                        <div key={j} style={{ display: "flex", gap: 8 }}>
                          <input
                            value={item}
                            onChange={(e) => updateAlsoAccept(i, j, e.target.value)}
                            placeholder="e.g. Mentions opportunity cost, even without formula"
                            style={{ flex: 1 }}
                          />
                          <button type="button" onClick={() => removeAlsoAccept(i, j)}>
                            Remove
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <button type="button" onClick={() => addAlsoAccept(i)} style={{ marginTop: 8 }}>
                    + Add also-accept
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {err && <p style={{ color: "crimson" }}>{err}</p>}
    </div>
  );
}

