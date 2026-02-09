// frontend/src/pages/StudentDetailPage.jsx
import React, { useEffect, useMemo, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { api } from "../api";
import { jsPDF } from "jspdf";
import { theme, btnStyle } from "../theme";

// Styles using theme colors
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
  title: {
    fontSize: 28,
    fontWeight: 700,
    color: theme.colors.text,
    fontFamily: theme.fonts.heading,
    margin: "0 0 24px 0",
  },
  section: {
    background: theme.colors.surface,
    border: `1px solid ${theme.colors.border}`,
    borderRadius: 14,
    padding: 24,
    marginBottom: 24,
    boxShadow: "0 2px 8px rgba(55,45,6,0.04)",
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: 700,
    color: theme.colors.text,
    margin: "0 0 16px 0",
  },
  label: {
    display: "block",
    fontSize: 13,
    fontWeight: 600,
    color: theme.colors.textSecondary,
    marginBottom: 8,
  },
  textarea: {
    width: "100%",
    padding: "12px 14px",
    fontSize: 14,
    lineHeight: 1.6,
    border: `1px solid ${theme.colors.border}`,
    borderRadius: 10,
    background: theme.colors.surface,
    color: theme.colors.text,
    resize: "vertical",
    minHeight: 80,
    outline: "none",
    fontFamily: theme.fonts.body,
    boxSizing: "border-box",
  },
  input: {
    padding: "10px 12px",
    fontSize: 14,
    border: `1px solid ${theme.colors.border}`,
    borderRadius: 8,
    background: theme.colors.surface,
    color: theme.colors.text,
    outline: "none",
  },
  select: {
    padding: "12px 14px",
    fontSize: 14,
    border: `1px solid ${theme.colors.border}`,
    borderRadius: 10,
    background: theme.colors.surface,
    color: theme.colors.text,
    cursor: "pointer",
    minWidth: 300,
  },
  noteItem: {
    background: theme.colors.muted,
    borderRadius: 10,
    padding: 14,
    marginBottom: 10,
    borderLeft: `4px solid ${theme.colors.primary}`,
  },
  noteDate: {
    fontSize: 12,
    color: theme.colors.textSecondary,
    marginTop: 6,
  },
  emptyText: {
    fontSize: 14,
    color: theme.colors.textSecondary,
    fontStyle: "italic",
  },
  errorBox: {
    padding: "12px 16px",
    background: "#FFEBEE",
    color: theme.colors.error,
    borderRadius: 10,
    fontSize: 14,
    marginTop: 12,
  },
  reportCard: {
    marginTop: 16,
    background: theme.colors.yellowLight,
    border: `1px solid ${theme.colors.border}`,
    borderRadius: 12,
    padding: 20,
  },
  questionCard: {
    background: theme.colors.muted,
    border: `1px solid ${theme.colors.border}`,
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
  },
  questionLabel: {
    fontWeight: 700,
    color: theme.colors.text,
    marginBottom: 8,
  },
  table: {
    width: "100%",
    borderCollapse: "collapse",
    fontSize: 14,
    background: theme.colors.surface,
    borderRadius: 10,
    overflow: "hidden",
  },
  th: {
    background: theme.colors.muted,
    border: `1px solid ${theme.colors.border}`,
    padding: "10px 12px",
    textAlign: "left",
    fontWeight: 600,
    color: theme.colors.text,
  },
  td: {
    border: `1px solid ${theme.colors.border}`,
    padding: "10px 12px",
    color: theme.colors.text,
  },
  gradeSummary: {
    background: theme.colors.blueSoft,
    padding: "12px 16px",
    borderRadius: 10,
    marginTop: 16,
    fontWeight: 600,
    color: theme.colors.text,
  },
};

/**
 * Student detail page:
 * - shows student info + notes
 * - can generate AI report
 * - can grade whole assessment
 * - supports optional "choose one" sections (Option A)
 * - can download report as PDF in "Student Name / Mark / Rank / Comment" format
 */
export default function StudentDetailPage() {
  const { id } = useParams(); // student id from URL

  const [student, setStudent] = useState(null);

  // Notes
  const [notes, setNotes] = useState([]);
  const [newNote, setNewNote] = useState("");

  // AI report
  const [report, setReport] = useState("");
  const [loadingReport, setLoadingReport] = useState(false);
  const [error, setError] = useState("");

  // Mark + rank
  const [markPercent, setMarkPercent] = useState("");
  const [rankText, setRankText] = useState("");

  // Previous submissions
  const [submissions, setSubmissions] = useState([]);

  // Assessments list for dropdown
  const [assessments, setAssessments] = useState([]);

  // Selected assessment + question answering (Option A)
  const [assessmentId, setAssessmentId] = useState("");
  const [selectedAssessment, setSelectedAssessment] = useState(null);

  // answersByQuestionId: { [questionId]: "answer text" }
  const [answersByQuestionId, setAnswersByQuestionId] = useState({});

  // chosenOptions: { [choiceGroupKey]: questionId }
  const [chosenOptions, setChosenOptions] = useState({});


  const [answersFile, setAnswersFile] = useState(null);
  const [importingAnswers, setImportingAnswers] = useState(false);

  // Grade result
  const [grading, setGrading] = useState(false);
  const [lastGradeSummary, setLastGradeSummary] = useState("");
  const [lastGradeDetails, setLastGradeDetails] = useState([]);

  // Load student + notes + summary + assessments on mount / id change
  useEffect(() => {
    let alive = true;

    async function fetchData() {
      setError("");

      const results = await Promise.allSettled([
        api.getStudent(id),
        api.getNotes(id),
        api.getStudentSummary(id),
        api.listAssessments(),
      ]);

      if (!alive) return;

      const [studentRes, notesRes, summaryRes, assessmentsRes] = results;

      // Student (required)
      if (studentRes.status === "fulfilled") {
        // axios response
        setStudent(studentRes.value?.data ?? studentRes.value);
      } else {
        console.error("getStudent failed:", studentRes.reason);
        setError("Failed to load student.");
        return;
      }

      // Notes (optional)
      if (notesRes.status === "fulfilled") {
        setNotes(notesRes.value?.data ?? notesRes.value ?? []);
      } else {
        console.warn("getNotes failed:", notesRes.reason);
      }

      // Summary (optional)
      if (summaryRes.status === "fulfilled") {
        const summary = summaryRes.value?.data ?? summaryRes.value;

        if (summary && typeof summary.overallPercentage === "number") {
          setMarkPercent(String(summary.overallPercentage));
        }

        if (Array.isArray(summary?.results)) {
          setSubmissions(summary.results);
        }
      } else {
        console.warn("getStudentSummary failed:", summaryRes.reason);
      }

      // Assessments list (optional)
      if (assessmentsRes.status === "fulfilled") {
        // api.listAssessments() returns data directly in your api.js
        const list = assessmentsRes.value?.data ?? assessmentsRes.value ?? [];
        setAssessments(Array.isArray(list) ? list : []);
      } else {
        console.warn("listAssessments failed:", assessmentsRes.reason);
      }
    }

    fetchData();
    return () => {
      alive = false;
    };
  }, [id]);

  // Load selected assessment details when assessmentId changes
  useEffect(() => {
    let alive = true;

    async function loadAssessment() {
      setSelectedAssessment(null);
      setAnswersByQuestionId({});
      setChosenOptions({});
      setLastGradeSummary("");
      setLastGradeDetails([]);

      if (!assessmentId) return;

      try {
        const data = await api.getAssessment(assessmentId); // returns .data already
        if (!alive) return;

        setSelectedAssessment(data);

        // Preselect first option in each choice group (nice UX)
        const groups = Array.isArray(data?.choiceGroups) ? data.choiceGroups : [];
        const qs = Array.isArray(data?.questions) ? data.questions : [];
        const initialChoices = {};
        for (const g of groups) {
          const key = g?.key;
          if (!key) continue;
          const options = qs.filter((q) => q.choiceGroupKey === key);
          if (options.length > 0) initialChoices[key] = String(options[0]._id);
        }
        setChosenOptions(initialChoices);
      } catch (e) {
        console.error("Failed to load assessment:", e);
        // keep page usable
        setSelectedAssessment(null);
      }
    }

    loadAssessment();
    return () => {
      alive = false;
    };
  }, [assessmentId]);

  const assessmentQuestions = useMemo(() => {
    return Array.isArray(selectedAssessment?.questions)
      ? selectedAssessment.questions
      : [];
  }, [selectedAssessment]);

  const choiceGroups = useMemo(() => {
    return Array.isArray(selectedAssessment?.choiceGroups)
      ? selectedAssessment.choiceGroups
      : [];
  }, [selectedAssessment]);

  const requiredQuestions = useMemo(() => {
    // required = questions not tied to any choiceGroupKey
    return assessmentQuestions.filter((q) => !q.choiceGroupKey);
  }, [assessmentQuestions]);

  function questionsForGroup(groupKey) {
    return assessmentQuestions.filter((q) => q.choiceGroupKey === groupKey);
  }

  function setAnswer(questionId, text) {
    setAnswersByQuestionId((m) => ({ ...m, [String(questionId)]: text }));
  }

  async function handleAddNote(e) {
    e.preventDefault();
    if (!newNote.trim()) return;

    try {
      const res = await api.addNote({
        studentId: id,
        text: newNote.trim(),
      });

      setNotes((prev) => [res.data, ...prev]);
      setNewNote("");
    } catch (err) {
      console.error("Error saving note:", err);
      alert("Failed to save note");
    }
  }

  async function handleImportAnswersPdf() {
    if (!assessmentId || !selectedAssessment) {
      alert("Select an assessment first.");
      return;
    }
    if (!answersFile) {
      alert("Choose a student answers PDF first.");
      return;
    }

    try {
      setImportingAnswers(true);

      const res = await api.importStudentAnswersFromPdf(
        assessmentId,
        id,
        answersFile
      );

      const importedAnswers = res.data?.answers;
      const answersByNumber = res.data?.answersByNumber || {};

      if (!Array.isArray(importedAnswers) && Object.keys(answersByNumber).length === 0) {
        alert("Import failed: backend did not return answers");
        return;
      }

      // Helper: normalize question number for matching (e.g., "11(a)" -> "11a")
      const normalizeNumber = (n) => String(n || "")
        .trim()
        .replace(/\s+/g, "")
        .replace(/[()]/g, "")
        .toLowerCase();

      // Fill answersByQuestionId using question number matching (preferred) or fallback to index
      const nextAnswersMap = {};
      const nextChosen = { ...chosenOptions };
      const hasNumberMapping = Object.keys(answersByNumber).length > 0;

      assessmentQuestions.forEach((q, idx) => {
        const qid = String(q._id);
        let ans = "";

        if (hasNumberMapping) {
          // Smart matching by question number/label
          const key = normalizeNumber(q.number);
          const labelKey = normalizeNumber(q.label);
          ans = (answersByNumber[key] || answersByNumber[labelKey] || "").trim();
        } else {
          // Fallback to positional matching
          ans = (importedAnswers[idx] || "").trim();
        }

        if (ans) nextAnswersMap[qid] = ans;

        // If an optional choice question has text, auto-select it
        if (q.choiceGroupKey && ans) {
          nextChosen[q.choiceGroupKey] = qid;
        }
      });

      setAnswersByQuestionId((prev) => ({ ...prev, ...nextAnswersMap }));
      setChosenOptions(nextChosen);

      const matchedCount = Object.keys(nextAnswersMap).length;
      alert(`Imported ${matchedCount} answers and filled the fields.`);
    } catch (e) {
      console.error(e);
      alert("Failed to import answers PDF. Check backend logs.");
    } finally {
      setImportingAnswers(false);
    }
  }

  async function generateReport() {
    try {
      setLoadingReport(true);
      setReport("");
      setError("");

      const res = await api.generateReport(id);

      if (!res.data || !res.data.report) {
        setError("No report text returned from backend.");
        return;
      }

      setReport(res.data.report);
    } catch (err) {
      console.error("Error generating report (frontend):", err);
      if (err.response) {
        console.error("Status:", err.response.status, "Data:", err.response.data);
      }
      setError("Failed to generate report – check backend logs.");
    } finally {
      setLoadingReport(false);
    }
  }

  // PDF export using jsPDF
  function downloadReportPdf() {
    if (!student) return;
    if (!report) {
      alert("Generate a report first.");
      return;
    }

    const doc = new jsPDF();
    const left = 10;
    const right = 10;
    const top = 20;
    const pageWidth = doc.internal.pageSize.getWidth();
    const maxWidth = pageWidth - left - right;

    doc.setFontSize(12);

    // Left: Student name
    const nameLine = `Student Name: ${student.name || ""}`;
    doc.text(nameLine, left, top);

    // Right: Mark + Rank
    const pieces = [];
    if (markPercent) pieces.push(`Mark: ${markPercent}%`);
    if (rankText) pieces.push(`Rank: ${rankText}`);
    const rightText = pieces.join("   ");
    if (rightText) {
      const textWidth = doc.getTextWidth(rightText);
      doc.text(rightText, pageWidth - right - textWidth, top);
    }

    // Comment label
    let y = top + 10;
    doc.setFontSize(11);
    doc.text("Comment:", left, y);
    y += 7;

    // Wrap comment text
    const comment = report || "";
    const wrapped = doc.splitTextToSize(comment, maxWidth);
    doc.text(wrapped, left, y);

    const safeName =
      (student.name || "report").replace(/[^a-z0-9_\-]/gi, "_") + "_report.pdf";
    doc.save(safeName);
  }

  // Grade whole assessment (Option A aligned)
  async function handleGradeWholeAssessment(e) {
    e.preventDefault();

    if (!assessmentId) {
      alert("Please select an assessment.");
      return;
    }

    if (!selectedAssessment) {
      alert("Assessment details not loaded yet. Try again in a moment.");
      return;
    }

    // Build answers array aligned with assessment.questions order.
    // For now (until backend patch), blanks are sent for unanswered.
    // Next step: backend patch will truly SKIP unselected questions.
    const answers = assessmentQuestions.map((q) => {
      const qid = String(q._id);

      // if this question is in a choice group, only include if it's the chosen option
      if (q.choiceGroupKey) {
        const chosen = chosenOptions[q.choiceGroupKey];
        if (!chosen || String(chosen) !== qid) return "";
      }

      return (answersByQuestionId[qid] || "").trim();
    });

    const hasAny = answers.some((a) => a && a.length > 0);
    if (!hasAny) {
      alert("Please enter at least one answer before grading.");
      return;
    }

    try {
      setGrading(true);
      setLastGradeSummary("");
      setLastGradeDetails([]);

      const res = await api.gradeAssessment(assessmentId, id, answers);
      const submission = res.data;

      setLastGradeSummary(
        `Graded! Score: ${submission.totalScore}/${submission.totalMax} (${submission.percentage}%).`
      );
      setLastGradeDetails(submission.answers || []);

      alert("Assessment graded and saved for this student.");
    } catch (err) {
      console.error("Error grading assessment:", err);
      alert("Failed to grade assessment. Check backend logs.");
    } finally {
      setGrading(false);
    }
  }

  if (!student) return <p style={{ color: theme.colors.textSecondary, padding: 24 }}>Loading student...</p>;

  return (
    <div style={styles.container}>
      <Link to="/students" style={styles.backLink}>← Back to students</Link>
      <h1 style={styles.title}>Student: {student.name}</h1>

      {/* Notes section */}
      <section style={styles.section}>
        <h2 style={styles.sectionTitle}>Notes</h2>
        <form onSubmit={handleAddNote}>
          <textarea
            rows={3}
            style={styles.textarea}
            placeholder="Add a note for this student..."
            value={newNote}
            onChange={(e) => setNewNote(e.target.value)}
          />
          <button type="submit" style={btnStyle("primary", { marginTop: 12 })}>
            Save note
          </button>
        </form>

        {notes.length > 0 ? (
          <div style={{ marginTop: 16 }}>
            {notes.map((n) => (
              <div key={n._id} style={styles.noteItem}>
                <div>{n.content}</div>
                <div style={styles.noteDate}>
                  {new Date(n.createdAt).toLocaleString()}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p style={styles.emptyText}>No notes yet.</p>
        )}
      </section>

      {/* Report section */}
      <section style={styles.section}>
        <h2 style={styles.sectionTitle}>Create Report</h2>
        <button onClick={generateReport} disabled={loadingReport} style={btnStyle("blue", { opacity: loadingReport ? 0.6 : 1 })}>
          {loadingReport ? "Generating..." : "Generate report"}
        </button>

        {error && <div style={styles.errorBox}>{error}</div>}

        {report && (
          <div style={styles.reportCard}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                borderBottom: `1px solid ${theme.colors.border}`,
                paddingBottom: 12,
                marginBottom: 12,
              }}
            >
              <div>
                <strong>Student Name:</strong> {student.name}
              </div>
              <div style={{ textAlign: "right" }}>
                <div>
                  <strong>Mark:</strong>{" "}
                  <input
                    type="text"
                    value={markPercent}
                    onChange={(e) => setMarkPercent(e.target.value)}
                    placeholder="e.g. 87"
                    style={{ ...styles.input, width: 60 }}
                  />
                  %
                </div>
                <div style={{ marginTop: 4 }}>
                  <strong>Rank:</strong>{" "}
                  <input
                    type="text"
                    value={rankText}
                    onChange={(e) => setRankText(e.target.value)}
                    placeholder="e.g. 1/39"
                    style={{ ...styles.input, width: 80 }}
                  />
                </div>
              </div>
            </div>

            <div>
              <strong>Comment:</strong>
              <p style={{ whiteSpace: "pre-wrap", marginTop: 8, lineHeight: 1.6 }}>
                {report}
              </p>
            </div>

            <button
              type="button"
              onClick={downloadReportPdf}
              style={btnStyle("primary", { marginTop: 12 })}
            >
              Download as PDF
            </button>
          </div>
        )}
      </section>

      {/* Whole assessment grading section (Option A UI) */}
      <section style={styles.section}>
        <h2 style={styles.sectionTitle}>Grade Whole Assessment</h2>

        <div style={{ marginBottom: 16 }}>
          <label style={styles.label}>Assessment</label>
          <select
            value={assessmentId}
            onChange={(e) => setAssessmentId(e.target.value)}
            style={styles.select}
          >
            <option value="">-- Select an assessment --</option>
            {assessments.map((a) => (
              <option key={a._id} value={a._id}>
                {a.title || "(Untitled assessment)"}
                {a.subject ? ` – ${a.subject}` : ""}
              </option>
            ))}
          </select>
        </div>

        <div style={{ marginBottom: 16 }}>
          <label style={styles.label}>Import student answers (PDF)</label>
          <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <label style={btnStyle("primary", { cursor: 'pointer', display: 'inline-block' })}>
              Choose File
              <input
                type="file"
                accept="application/pdf"
                onChange={(e) => setAnswersFile(e.target.files?.[0] || null)}
                style={{ display: 'none' }}
              />
            </label>
            <span style={{ fontSize: 13, color: answersFile ? theme.colors.text : theme.colors.textSecondary }}>
              {answersFile ? answersFile.name : 'No file chosen'}
            </span>
            <button
              type="button"
              onClick={handleImportAnswersPdf}
              disabled={!assessmentId || !answersFile || importingAnswers}
              style={btnStyle("blue", { opacity: (!assessmentId || !answersFile || importingAnswers) ? 0.6 : 1 })}
            >
              {importingAnswers ? "Importing…" : "Import answers"}
            </button>
          </div>
        </div>


        {!assessmentId ? (
          <p style={{ fontSize: "0.9rem" }}>
            Select an assessment to enter answers by question.
          </p>
        ) : !selectedAssessment ? (
          <p style={styles.emptyText}>Loading assessment…</p>
        ) : (
          <form onSubmit={handleGradeWholeAssessment}>
            {/* Required questions */}
            {requiredQuestions.length > 0 && (
              <div style={{ marginBottom: 24 }}>
                <h3 style={{ fontSize: 16, fontWeight: 700, color: theme.colors.text, marginBottom: 12 }}>Required questions</h3>
                {requiredQuestions.map((q) => (
                  <div key={q._id} style={styles.questionCard}>
                    <div style={styles.questionLabel}>
                      {q.label || q.number || "Question"}
                      {q.maxPoints ? ` (${q.maxPoints} marks)` : ""}
                    </div>

                    <div style={{ marginTop: 6, whiteSpace: "pre-wrap", color: theme.colors.textSecondary, fontSize: 14 }}>
                      {q.prompt}
                    </div>

                    <textarea
                      rows={4}
                      style={{ ...styles.textarea, marginTop: 12 }}
                      placeholder="Student answer"
                      value={answersByQuestionId[String(q._id)] || ""}
                      onChange={(e) => setAnswer(q._id, e.target.value)}
                    />
                  </div>
                ))}
              </div>
            )}

            {/* Choice groups (optional sections) */}
            {choiceGroups.length > 0 && (
              <div style={{ marginBottom: 24 }}>
                <h3 style={{ fontSize: 16, fontWeight: 700, color: theme.colors.text, marginBottom: 12 }}>Optional sections</h3>

                {choiceGroups.map((group) => {
                  const key = group?.key;
                  if (!key) return null;

                  const options = questionsForGroup(key);
                  const chosen = chosenOptions[key];

                  return (
                    <div key={key} style={styles.questionCard}>
                      <div style={styles.questionLabel}>
                        {group.title || "Choose one question"}
                        {typeof group.chooseCount === "number"
                          ? ` (Choose ${group.chooseCount})`
                          : " (Choose 1)"}
                      </div>

                      <div style={{ marginTop: 12 }}>
                        {options.map((q) => (
                          <label
                            key={q._id}
                            style={{
                              display: "block",
                              marginBottom: 10,
                              cursor: "pointer",
                              padding: 10,
                              borderRadius: 8,
                              background: String(chosen) === String(q._id) ? theme.colors.yellowLight : "transparent",
                              border: `1px solid ${String(chosen) === String(q._id) ? theme.colors.primary : theme.colors.border}`,
                            }}
                          >
                            <input
                              type="radio"
                              name={`choice_${key}`}
                              value={String(q._id)}
                              checked={String(chosen) === String(q._id)}
                              onChange={() =>
                                setChosenOptions((m) => ({
                                  ...m,
                                  [key]: String(q._id),
                                }))
                              }
                              style={{ accentColor: theme.colors.primary }}
                            />{" "}
                            <strong>{q.label || q.number || "Option"}</strong>{" "}
                            {q.maxPoints ? `(${q.maxPoints} marks)` : ""}
                            <div
                              style={{
                                marginLeft: 22,
                                marginTop: 4,
                                fontSize: 14,
                                whiteSpace: "pre-wrap",
                                color: theme.colors.textSecondary,
                              }}
                            >
                              {q.prompt}
                            </div>
                          </label>
                        ))}
                      </div>

                      {/* Answer box for chosen option */}
                      {chosen ? (
                        <div style={{ marginTop: 12 }}>
                          <textarea
                            rows={4}
                            style={styles.textarea}
                            placeholder="Student answer for selected option"
                            value={answersByQuestionId[String(chosen)] || ""}
                            onChange={(e) => setAnswer(chosen, e.target.value)}
                          />
                          <div style={{ fontSize: 13, color: theme.colors.textSecondary, marginTop: 6 }}>
                            Leaving this blank means it will not be graded.
                          </div>
                        </div>
                      ) : (
                        <div style={{ marginTop: 10, color: theme.colors.textSecondary, fontStyle: "italic" }}>
                          Select an option to enter an answer.
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <button type="submit" disabled={grading} style={btnStyle("primary", { opacity: grading ? 0.6 : 1 })}>
              {grading ? "Grading…" : "Grade assessment"}
            </button>

            {lastGradeSummary && (
              <div style={styles.gradeSummary}>
                {lastGradeSummary}
              </div>
            )}

            {lastGradeDetails.length > 0 && (
              <div style={{ marginTop: 20 }}>
                <h3 style={{ fontSize: 16, fontWeight: 700, color: theme.colors.text, marginBottom: 12 }}>Question-by-question feedback</h3>
                <table style={styles.table}>
                  <thead>
                    <tr>
                      <th style={styles.th}>#</th>
                      <th style={styles.th}>Question</th>
                      <th style={styles.th}>Student answer</th>
                      <th style={styles.th}>Marks</th>
                      <th style={styles.th}>AI grade</th>
                      <th style={styles.th}>Feedback</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lastGradeDetails.map((a, idx) => (
                      <tr key={idx}>
                        <td style={styles.td}>{idx + 1}</td>
                        <td style={styles.td}>{a.prompt}</td>
                        <td style={{ ...styles.td, whiteSpace: "pre-wrap" }}>{a.answer}</td>
                        <td style={styles.td}>{a.awardedPoints}/{a.maxPoints}</td>
                        <td style={styles.td}>{a.aiGrade ?? "-"}</td>
                        <td style={{ ...styles.td, whiteSpace: "pre-wrap" }}>{a.aiFeedback}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </form>
        )}
      </section>

      {/* Previous submissions / attempts */}
      <section style={styles.section}>
        <h2 style={styles.sectionTitle}>Previous Submissions</h2>

        {/* Individual Student Stats */}
        {submissions.length > 0 && (
          <div style={{
            display: "grid",
            gridTemplateColumns: "repeat(4, 1fr)",
            gap: 12,
            marginBottom: 20,
          }}>
            <div style={{
              background: theme.colors.muted,
              borderRadius: 10,
              padding: 14,
              textAlign: "center",
            }}>
              <p style={{ fontSize: 24, fontWeight: 700, color: theme.colors.primary, margin: 0 }}>
                {submissions.length}
              </p>
              <p style={{ fontSize: 11, color: theme.colors.textSecondary, margin: "4px 0 0", textTransform: "uppercase", fontWeight: 600 }}>
                Submissions
              </p>
            </div>
            <div style={{
              background: theme.colors.muted,
              borderRadius: 10,
              padding: 14,
              textAlign: "center",
            }}>
              <p style={{
                fontSize: 24,
                fontWeight: 700,
                color: (() => {
                  const avg = Math.round(submissions.reduce((a, s) => a + (s.percentage || 0), 0) / submissions.length);
                  return avg >= 80 ? theme.colors.success : avg >= 50 ? theme.colors.primary : theme.colors.error;
                })(),
                margin: 0
              }}>
                {Math.round(submissions.reduce((a, s) => a + (s.percentage || 0), 0) / submissions.length)}%
              </p>
              <p style={{ fontSize: 11, color: theme.colors.textSecondary, margin: "4px 0 0", textTransform: "uppercase", fontWeight: 600 }}>
                Avg Score
              </p>
            </div>
            <div style={{
              background: theme.colors.muted,
              borderRadius: 10,
              padding: 14,
              textAlign: "center",
            }}>
              <p style={{ fontSize: 24, fontWeight: 700, color: theme.colors.success, margin: 0 }}>
                {Math.max(...submissions.map(s => s.percentage || 0))}%
              </p>
              <p style={{ fontSize: 11, color: theme.colors.textSecondary, margin: "4px 0 0", textTransform: "uppercase", fontWeight: 600 }}>
                Best Score
              </p>
            </div>
            <div style={{
              background: theme.colors.muted,
              borderRadius: 10,
              padding: 14,
              textAlign: "center",
            }}>
              <p style={{ fontSize: 24, fontWeight: 700, color: theme.colors.error, margin: 0 }}>
                {Math.min(...submissions.map(s => s.percentage || 0))}%
              </p>
              <p style={{ fontSize: 11, color: theme.colors.textSecondary, margin: "4px 0 0", textTransform: "uppercase", fontWeight: 600 }}>
                Lowest Score
              </p>
            </div>
          </div>
        )}

        {submissions.length === 0 ? (
          <p style={styles.emptyText}>No submissions yet.</p>
        ) : (
          <table style={styles.table}>
            <thead>
              <tr>
                <th style={styles.th}>Attempt</th>
                <th style={styles.th}>Score</th>
                <th style={styles.th}>Date</th>
                <th style={styles.th}>Review</th>
              </tr>
            </thead>
            <tbody>
              {submissions.map((s, idx) => {
                const sid = s.submissionId || s.id;
                if (!sid) return null;

                return (
                  <tr key={sid}>
                    <td style={styles.td}>#{idx + 1}</td>
                    <td style={styles.td}>{s.percentage ?? "-"}%</td>
                    <td style={styles.td}>{s.createdAt ? new Date(s.createdAt).toLocaleString() : "-"}</td>
                    <td style={styles.td}>
                      <Link to={`/submissions/${sid}`} style={{ color: theme.colors.primary, fontWeight: 600 }}>Open review</Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
