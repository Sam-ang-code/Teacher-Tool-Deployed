// frontend/src/pages/StudentDetailPage.jsx
import React, { useEffect, useMemo, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { api } from "../api";
import { jsPDF } from "jspdf";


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
    if (!Array.isArray(importedAnswers)) {
      alert("Import failed: backend did not return answers[]");
      return;
    }

    // Fill answersByQuestionId using question _id mapping
    const nextAnswersMap = {};
    const nextChosen = { ...chosenOptions };

    assessmentQuestions.forEach((q, idx) => {
      const qid = String(q._id);
      const ans = (importedAnswers[idx] || "").trim();
      if (ans) nextAnswersMap[qid] = ans;

      // If an optional choice question has text, auto-select it
      if (q.choiceGroupKey && ans) {
        nextChosen[q.choiceGroupKey] = qid;
      }
    });

    setAnswersByQuestionId((prev) => ({ ...prev, ...nextAnswersMap }));
    setChosenOptions(nextChosen);

    alert("Imported answers and filled the fields.");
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

  if (!student) return <p>Loading student...</p>;

  return (
    <div style={{ maxWidth: "900px", margin: "0 auto", padding: "1rem" }}>
      <Link to="/students">← Back to students</Link>
      <h1 style={{ marginTop: 12 }}>Student: {student.name}</h1>

      {/* Notes section */}
      <section style={{ marginTop: "1rem", marginBottom: "1.5rem" }}>
        <h2>Notes</h2>
        <form onSubmit={handleAddNote}>
          <textarea
            rows={3}
            style={{ width: "100%" }}
            placeholder="Add a note for this student..."
            value={newNote}
            onChange={(e) => setNewNote(e.target.value)}
          />
          <button type="submit" style={{ marginTop: 8 }}>
            Save note
          </button>
        </form>

        {notes.length > 0 ? (
          <ul style={{ listStyle: "disc", paddingLeft: "1.5rem" }}>
            {notes.map((n) => (
              <li key={n._id} style={{ marginBottom: "0.75rem" }}>
                <div>{n.content}</div>
                <div style={{ fontSize: "0.8em", color: "#555" }}>
                  {new Date(n.createdAt).toLocaleString()}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p style={{ fontSize: "0.9rem" }}>No notes yet.</p>
        )}
      </section>

      {/* Report section */}
      <section style={{ marginBottom: "1.5rem" }}>
        <h2>Create Report</h2>
        <button onClick={generateReport} disabled={loadingReport}>
          {loadingReport ? "Generating..." : "Generate report"}
        </button>

        {error && <p style={{ marginTop: "0.5rem", color: "red" }}>{error}</p>}

        {report && (
          <div
            style={{
              marginTop: "1rem",
              border: "1px solid #ccc",
              padding: "0.75rem",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                borderBottom: "1px solid #ccc",
                paddingBottom: "0.5rem",
                marginBottom: "0.5rem",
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
                    style={{ width: "60px" }}
                  />
                  %
                </div>
                <div style={{ marginTop: "0.25rem" }}>
                  <strong>Rank:</strong>{" "}
                  <input
                    type="text"
                    value={rankText}
                    onChange={(e) => setRankText(e.target.value)}
                    placeholder="e.g. 1/39"
                    style={{ width: "80px" }}
                  />
                </div>
              </div>
            </div>

            <div>
              <strong>Comment:</strong>
              <p style={{ whiteSpace: "pre-wrap", marginTop: "0.25rem" }}>
                {report}
              </p>
            </div>

            <button
              type="button"
              onClick={downloadReportPdf}
              style={{ marginTop: "0.5rem" }}
            >
              Download as PDF
            </button>
          </div>
        )}
      </section>

      {/* Whole assessment grading section (Option A UI) */}
      <section style={{ marginBottom: "2rem" }}>
        <h2>Grade whole assessment</h2>

        <div style={{ marginBottom: "0.75rem" }}>
          <label>
            Assessment:{" "}
            <select
              value={assessmentId}
              onChange={(e) => setAssessmentId(e.target.value)}
              style={{ width: "360px" }}
            >
              <option value="">-- Select an assessment --</option>
              {assessments.map((a) => (
                <option key={a._id} value={a._id}>
                  {a.title || "(Untitled assessment)"}
                  {a.subject ? ` – ${a.subject}` : ""}
                </option>
              ))}
            </select>
          </label>
        </div>
<div style={{ marginBottom: "0.75rem" }}>
  <label style={{ display: "block", marginBottom: 6 }}>
    Import student answers (PDF):
  </label>

  <input
    type="file"
    accept="application/pdf"
    onChange={(e) => setAnswersFile(e.target.files?.[0] || null)}
  />

  <button
    type="button"
    onClick={handleImportAnswersPdf}
    disabled={!assessmentId || !answersFile || importingAnswers}
    style={{ marginLeft: 10 }}
  >
    {importingAnswers ? "Importing…" : "Import answers"}
  </button>
</div>


        {!assessmentId ? (
          <p style={{ fontSize: "0.9rem" }}>
            Select an assessment to enter answers by question.
          </p>
        ) : !selectedAssessment ? (
          <p style={{ fontSize: "0.9rem" }}>Loading assessment…</p>
        ) : (
          <form onSubmit={handleGradeWholeAssessment}>
            {/* Required questions */}
            {requiredQuestions.length > 0 && (
              <div style={{ marginBottom: "1.5rem" }}>
                <h3>Required questions</h3>
                {requiredQuestions.map((q) => (
                  <div
                    key={q._id}
                    style={{
                      border: "1px solid #ddd",
                      padding: "0.75rem",
                      marginBottom: "0.75rem",
                    }}
                  >
                    <div style={{ fontWeight: "bold" }}>
                      {q.label || q.number || "Question"}
                      {q.maxPoints ? ` (${q.maxPoints} marks)` : ""}
                    </div>

                    <div style={{ marginTop: 6, whiteSpace: "pre-wrap" }}>
                      {q.prompt}
                    </div>

                    <textarea
                      rows={4}
                      style={{ width: "100%", marginTop: 8 }}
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
              <div style={{ marginBottom: "1.5rem" }}>
                <h3>Optional sections</h3>

                {choiceGroups.map((group) => {
                  const key = group?.key;
                  if (!key) return null;

                  const options = questionsForGroup(key);
                  const chosen = chosenOptions[key];

                  return (
                    <div
                      key={key}
                      style={{
                        border: "1px solid #ddd",
                        padding: "0.75rem",
                        marginBottom: "0.75rem",
                      }}
                    >
                      <div style={{ fontWeight: "bold" }}>
                        {group.title || "Choose one question"}
                        {typeof group.chooseCount === "number"
                          ? ` (Choose ${group.chooseCount})`
                          : " (Choose 1)"}
                      </div>

                      <div style={{ marginTop: 8 }}>
                        {options.map((q) => (
                          <label
                            key={q._id}
                            style={{
                              display: "block",
                              marginBottom: 6,
                              cursor: "pointer",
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
                            />{" "}
                            <strong>{q.label || q.number || "Option"}</strong>{" "}
                            {q.maxPoints ? `(${q.maxPoints} marks)` : ""}
                            <div
                              style={{
                                marginLeft: 22,
                                marginTop: 4,
                                fontSize: "0.95rem",
                                whiteSpace: "pre-wrap",
                              }}
                            >
                              {q.prompt}
                            </div>
                          </label>
                        ))}
                      </div>

                      {/* Answer box for chosen option */}
                      {chosen ? (
                        <div style={{ marginTop: 10 }}>
                          <textarea
                            rows={4}
                            style={{ width: "100%" }}
                            placeholder="Student answer for selected option"
                            value={answersByQuestionId[String(chosen)] || ""}
                            onChange={(e) => setAnswer(chosen, e.target.value)}
                          />
                          <div style={{ fontSize: "0.85rem", color: "#666" }}>
                            Leaving this blank means it will not be graded (once
                            backend skipping is added).
                          </div>
                        </div>
                      ) : (
                        <div style={{ marginTop: 10, color: "#666" }}>
                          Select an option to enter an answer.
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <button type="submit" disabled={grading}>
              {grading ? "Grading…" : "Grade assessment"}
            </button>

            {lastGradeSummary && (
              <p style={{ fontStyle: "italic", marginTop: "0.5rem" }}>
                {lastGradeSummary}
              </p>
            )}

            {lastGradeDetails.length > 0 && (
              <div style={{ marginTop: 12 }}>
                <h3>Question-by-question feedback</h3>
                <table
                  style={{
                    width: "100%",
                    borderCollapse: "collapse",
                    fontSize: "0.9rem",
                  }}
                >
                  <thead>
                    <tr>
                      <th style={{ border: "1px solid #ddd", padding: "4px" }}>
                        #
                      </th>
                      <th style={{ border: "1px solid #ddd", padding: "4px" }}>
                        Question
                      </th>
                      <th style={{ border: "1px solid #ddd", padding: "4px" }}>
                        Student answer
                      </th>
                      <th style={{ border: "1px solid #ddd", padding: "4px" }}>
                        Marks
                      </th>
                      <th style={{ border: "1px solid #ddd", padding: "4px" }}>
                        AI grade
                      </th>
                      <th style={{ border: "1px solid #ddd", padding: "4px" }}>
                        Feedback
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {lastGradeDetails.map((a, idx) => (
                      <tr key={idx}>
                        <td style={{ border: "1px solid #ddd", padding: "4px" }}>
                          {idx + 1}
                        </td>
                        <td style={{ border: "1px solid #ddd", padding: "4px" }}>
                          {a.prompt}
                        </td>
                        <td
                          style={{
                            border: "1px solid #ddd",
                            padding: "4px",
                            whiteSpace: "pre-wrap",
                          }}
                        >
                          {a.answer}
                        </td>
                        <td style={{ border: "1px solid #ddd", padding: "4px" }}>
                          {a.awardedPoints}/{a.maxPoints}
                        </td>
                        <td style={{ border: "1px solid #ddd", padding: "4px" }}>
                          {a.aiGrade ?? "-"}
                        </td>
                        <td
                          style={{
                            border: "1px solid #ddd",
                            padding: "4px",
                            whiteSpace: "pre-wrap",
                          }}
                        >
                          {a.aiFeedback}
                        </td>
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
      <section style={{ marginBottom: "2rem" }}>
        <h2>Previous submissions</h2>

        {submissions.length === 0 ? (
          <p>No submissions yet.</p>
        ) : (
          <table
            style={{
              width: "100%",
              borderCollapse: "collapse",
              fontSize: "0.9rem",
            }}
          >
            <thead>
              <tr>
                <th style={{ border: "1px solid #ddd", padding: "4px" }}>
                  Attempt
                </th>
                <th style={{ border: "1px solid #ddd", padding: "4px" }}>
                  Score
                </th>
                <th style={{ border: "1px solid #ddd", padding: "4px" }}>
                  Date
                </th>
                <th style={{ border: "1px solid #ddd", padding: "4px" }}>
                  Review
                </th>
              </tr>
            </thead>
            <tbody>
              {submissions.map((s, idx) => {
                const sid = s.submissionId || s.id;
                if (!sid) return null;

                return (
                  <tr key={sid}>
                    <td style={{ border: "1px solid #ddd", padding: "4px" }}>
                      #{idx + 1}
                    </td>
                    <td style={{ border: "1px solid #ddd", padding: "4px" }}>
                      {s.percentage ?? "-"}%
                    </td>
                    <td style={{ border: "1px solid #ddd", padding: "4px" }}>
                      {s.createdAt ? new Date(s.createdAt).toLocaleString() : "-"}
                    </td>
                    <td style={{ border: "1px solid #ddd", padding: "4px" }}>
                      <Link to={`/submissions/${sid}`}>Open review</Link>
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
