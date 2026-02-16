// frontend/src/pages/BatchMarkingPage.jsx
import React, { useState, useEffect } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import api from "../api.js";
import { useTask } from "../context/TaskContext.jsx";
import { theme, btnStyle } from "../theme";

export default function BatchMarkingPage() {
    const { assessmentId } = useParams();
    const navigate = useNavigate();
    const { tasks, addTask, completeTask, failTask } = useTask();

    const [assessment, setAssessment] = useState(null);
    const [students, setStudents] = useState([]);
    const [files, setFiles] = useState([]);
    const [processing, setProcessing] = useState(false);
    const [results, setResults] = useState([]);
    const [status, setStatus] = useState("");

    const [reviewMode, setReviewMode] = useState(false);

    // Check for running background tasks for this assessment
    const batchUploadRunning = tasks.some(
        (t) => t.type === "batch-mark" && t.status === "running" && t.meta?.assessmentId === assessmentId
    );
    const batchGradeRunning = tasks.some(
        (t) => t.type === "batch-grade" && t.status === "running" && t.meta?.assessmentId === assessmentId
    );
    const batchGradeTask = tasks.find(
        (t) => t.type === "batch-grade" && t.status === "running" && t.meta?.assessmentId === assessmentId
    );

    useEffect(() => {
        (async () => {
            try {
                const data = await api.getAssessment(assessmentId);
                setAssessment(data);

                // Fetch students for manual assignment
                if (data.classroomId) {
                    const studentData = await api.getStudents({ classroomId: data.classroomId });
                    setStudents(studentData.data || studentData);
                }
            } catch (e) {
                console.error("Failed to load setup data", e);
            }
        })();
    }, [assessmentId]);

    const handleFileChange = (e) => {
        if (e.target.files) {
            setFiles(Array.from(e.target.files));
        }
    };

    const startBatchProcess = async () => {
        if (files.length === 0) return;
        if (batchUploadRunning) {
            setStatus("A batch process is already running. Please wait.");
            return;
        }

        const taskId = addTask({
            type: "batch-mark",
            title: `Batch scan: ${assessment?.title || "Assessment"}`,
            message: `Uploading ${files.length} papers and identifying students...`,
            meta: { assessmentId },
        });

        setProcessing(true);
        setStatus("Uploading and identifying students...");
        try {
            const res = await api.batchMarkAssessments(assessmentId, files);
            // Enrich results with a locally editable student ID
            const enriched = res.data.results.map(r => ({
                ...r,
                selectedStudentId: r.extraction?.identifiedStudent?.db_id || ""
            }));
            setResults(enriched);
            setReviewMode(true);
            setStatus("Identification complete. Please review the results below.");
            completeTask(taskId, {
                result: enriched,
                message: `Identified ${enriched.filter(r => r.selectedStudentId).length}/${enriched.length} students`,
            });
        } catch (e) {
            console.error(e);
            const errorMsg = e.response?.data?.error || "Batch processing failed.";
            setStatus(errorMsg);
            failTask(taskId, { error: errorMsg, message: errorMsg });
        } finally {
            setProcessing(false);
        }
    };

    const handleStudentChange = (resultIndex, studentId) => {
        const newResults = [...results];
        newResults[resultIndex].selectedStudentId = studentId;
        setResults(newResults);
    };

    const handleFinalize = async () => {
        if (batchGradeRunning) {
            setStatus("Grading is already in progress. Please wait.");
            return;
        }

        const taskId = addTask({
            type: "batch-grade",
            title: `Grading: ${assessment?.title || "Assessment"}`,
            message: "Grading submissions in parallel...",
            meta: { assessmentId },
        });

        setProcessing(true);
        setStatus("Grading submissions in parallel...");
        try {
            // Build submissions array with extracted answers
            const submissions = results
                .filter(res => res.status === "success" && res.selectedStudentId)
                .map(res => {
                    const answers = assessment.questions.map((q, idx) => {
                        const ext = res.extraction.answers.find(a => a.questionIndex === idx);
                        return ext ? ext.extractedText : "";
                    });
                    return { studentId: res.selectedStudentId, answers };
                });

            if (submissions.length === 0) {
                setStatus("No valid submissions to grade.");
                setProcessing(false);
                failTask(taskId, { error: "No submissions", message: "No valid submissions to grade." });
                return;
            }

            // Call batch-finalize endpoint (grades 4 students in parallel on server)
            const response = await api.batchFinalizeGrading(assessmentId, submissions);
            const { summary } = response.data;

            const successMsg = `Graded ${summary.success} submissions${summary.errors > 0 ? ` (${summary.errors} errors)` : ""}`;
            setStatus(successMsg);
            completeTask(taskId, {
                result: summary,
                message: successMsg,
            });
            setTimeout(() => navigate(`/assessments/${assessmentId}`), 2000);
        } catch (e) {
            console.error(e);
            const errorMsg = e.response?.data?.error || "Failed to grade submissions.";
            setStatus(errorMsg);
            failTask(taskId, { error: errorMsg, message: errorMsg });
        } finally {
            setProcessing(false);
        }
    };

    if (!assessment) return <p>Loading assessment...</p>;

    return (
        <div style={{ maxWidth: 800, margin: "0 auto", padding: 20 }}>
            <Link to={`/assessments/${assessmentId}`} style={{ color: theme.colors.primary, textDecoration: "none" }}>← Back to Assessment</Link>
            <h2 style={{ marginTop: 12, color: theme.colors.text }}>Batch Mark: {assessment.title}</h2>

            {/* Background task progress indicator */}
            {(batchUploadRunning || batchGradeRunning) && (
                <div style={{
                    marginBottom: 16,
                    padding: 14,
                    borderRadius: 10,
                    background: theme.colors.muted,
                    border: `1px solid ${theme.colors.border}`,
                    display: "flex",
                    alignItems: "center",
                    gap: 12,
                }}>
                    <div style={{
                        width: 18, height: 18,
                        border: `3px solid ${theme.colors.border}`,
                        borderTopColor: theme.colors.primary,
                        borderRadius: 999,
                        animation: "bellSpin 0.8s linear infinite",
                    }} />
                    <div style={{ fontSize: 13, color: theme.colors.textSecondary }}>
                        {batchGradeTask?.message || "Processing in background..."}
                        {" — "}you can navigate away, this will continue.
                    </div>
                </div>
            )}

            {!reviewMode ? (
                <div style={{ padding: 24, border: `1px solid ${theme.colors.border}`, borderRadius: 16, background: theme.colors.surface, boxShadow: "0 4px 12px rgba(0,0,0,0.05)" }}>
                    <h3 style={{ marginTop: 0 }}>Upload Student Papers</h3>
                    <p style={{ color: theme.colors.textSecondary, fontSize: 14, lineHeight: 1.5 }}>
                        Upload photos or PDF scans of student papers. AI will transcribe <strong>handwriting</strong>, identify the student, and extract answers.
                    </p>
                    <div style={{ margin: "20px 0", padding: 20, border: `2px dashed ${theme.colors.border}`, borderRadius: 12, textAlign: "center" }}>
                        <input
                            type="file"
                            multiple
                            accept="image/*,application/pdf"
                            onChange={handleFileChange}
                            style={{ cursor: "pointer" }}
                        />
                    </div>
                    {files.length > 0 && (
                        <div style={{ marginBottom: 20 }}>
                            <strong style={{ fontSize: 14 }}>{files.length} files selected</strong>
                            <ul style={{ fontSize: 12, maxHeight: 150, overflowY: "auto", marginTop: 8, paddingLeft: 20, color: theme.colors.textSecondary }}>
                                {files.map((f, i) => <li key={i}>{f.name}</li>)}
                            </ul>
                        </div>
                    )}
                    <button
                        style={{ ...btnStyle("primary"), width: "100%", padding: "12px" }}
                        onClick={startBatchProcess}
                        disabled={processing || files.length === 0 || batchUploadRunning}
                    >
                        {batchUploadRunning ? "Processing in background..." : processing ? "Processing Papers..." : "Start AI Recognition"}
                    </button>
                </div>
            ) : (
                <div>
                    <div style={{ marginBottom: 20, display: "flex", justifyContent: "space-between", alignItems: "center", background: theme.colors.surface, padding: 16, borderRadius: 12, border: `1px solid ${theme.colors.border}` }}>
                        <p style={{ margin: 0, fontWeight: 500, color: theme.colors.textSecondary }}>{status}</p>
                        <button
                            style={btnStyle("primary")}
                            onClick={handleFinalize}
                            disabled={processing || batchGradeRunning}
                        >
                            {batchGradeRunning ? "Grading in background..." : processing ? "Saving..." : "Finalize & Grade All"}
                        </button>
                    </div>

                    <div style={{ display: "grid", gap: 16 }}>
                        {results.map((res, i) => (
                            <div key={i} style={{ padding: 20, border: `1px solid ${theme.colors.border}`, borderRadius: 12, background: theme.colors.surface, boxShadow: "0 2px 8px rgba(0,0,0,0.02)" }}>
                                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 10 }}>
                                    <div style={{ flex: 1 }}>
                                        <strong style={{ display: "block", marginBottom: 4 }}>File: {res.filename}</strong>
                                        {res.status === "error" ? (
                                            <span style={{ color: theme.colors.error, fontSize: 13 }}>Error: {res.error}</span>
                                        ) : (
                                            <div style={{ marginTop: 8 }}>
                                                <label style={{ fontSize: 12, display: "block", marginBottom: 4, color: theme.colors.textSecondary }}>Assigned Student:</label>
                                                <select
                                                    value={res.selectedStudentId}
                                                    onChange={(e) => handleStudentChange(i, e.target.value)}
                                                    style={{
                                                        padding: "8px 12px",
                                                        borderRadius: 8,
                                                        border: `1px solid ${res.selectedStudentId ? theme.colors.success : theme.colors.error}`,
                                                        fontSize: 14,
                                                        width: "100%",
                                                        maxWidth: 300,
                                                        background: theme.colors.bg
                                                    }}
                                                >
                                                    <option value="">-- Select Student --</option>
                                                    {students.map(s => (
                                                        <option key={s._id} value={s._id}>{s.name} ({s.studentId})</option>
                                                    ))}
                                                </select>
                                                <div style={{ fontSize: 11, marginTop: 4, color: res.selectedStudentId ? theme.colors.success : theme.colors.error }}>
                                                    {res.extraction?.identifiedStudent?.db_id
                                                        ? `AI Suggestion: ${res.extraction.identifiedStudent.nameOnPaper} (${Math.round(res.extraction.identifiedStudent.matchConfidence * 100)}% match)`
                                                        : `AI could not identify this student (read name: "${res.extraction?.identifiedStudent?.nameOnPaper || "none"}")`}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                </div>

                                {res.status === "success" && (
                                    <div style={{ marginTop: 16, borderTop: `1px solid ${theme.colors.border}`, paddingTop: 16 }}>
                                        <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 8, color: theme.colors.textSecondary }}>EXTRACTED HANDWRITTEN ANSWERS:</div>
                                        <div style={{ maxHeight: 200, overflowY: "auto", background: theme.colors.bg, padding: 12, borderRadius: 8, fontSize: 13, border: `1px solid ${theme.colors.border}` }}>
                                            {res.extraction.answers.map((ans, j) => (
                                                <div key={j} style={{ marginBottom: 12 }}>
                                                    <div style={{ fontWeight: 600, color: theme.colors.primary, marginBottom: 2 }}>Question {ans.questionIndex}:</div>
                                                    <div style={{ whiteSpace: "pre-wrap", color: theme.colors.text }}>{ans.extractedText || <em style={{ color: theme.colors.textSecondary }}>No answer detected</em>}</div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {status && !reviewMode && !batchUploadRunning && (
                <div style={{ marginTop: 20, padding: 12, borderRadius: 8, background: theme.colors.bg, textAlign: "center", color: theme.colors.primary, fontWeight: 500 }}>
                    {status}
                </div>
            )}
        </div>
    );
}
