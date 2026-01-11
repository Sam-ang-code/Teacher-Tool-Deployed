// frontend/src/pages/Dashboard.jsx
import React from "react";
import { Link } from "react-router-dom";
import { useClassroom } from "../context/ClassroomContext";

const styles = {
  grid: {
    display: "grid",
    gridTemplateColumns: "repeat(12, 1fr)",
    gap: 14,
  },
  card: {
    border: "1px solid #e6e8ef",
    borderRadius: 18,
    padding: 16,
    background: "#ffffff",
  },
  h1: { margin: 0, fontSize: 22, fontWeight: 900, color: "#111827" },
  sub: { margin: "6px 0 0", color: "#6b7280", lineHeight: 1.4 },
  ctaRow: { display: "flex", flexWrap: "wrap", gap: 10, marginTop: 14 },
  btn: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    padding: "10px 12px",
    borderRadius: 12,
    border: "1px solid #e5e7eb",
    background: "#111827",
    color: "#ffffff",
    fontWeight: 800,
    textDecoration: "none",
  },
  btnGhost: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    padding: "10px 12px",
    borderRadius: 12,
    border: "1px solid #e5e7eb",
    background: "#ffffff",
    color: "#111827",
    fontWeight: 800,
    textDecoration: "none",
  },
  statLabel: { fontSize: 12, color: "#6b7280", margin: 0 },
  statValue: { fontSize: 20, fontWeight: 900, margin: "6px 0 0" },
};

export default function Dashboard() {
  const { selectedClassroom } = useClassroom();
  return (
    <div style={styles.grid}>
      <section style={{ ...styles.card, gridColumn: "1 / -1" }}>
        <h1 style={styles.h1}>Teacher workspace {selectedClassroom ? `— ${selectedClassroom.name}` : ""}</h1>
        <p style={styles.sub}>
          A simple flow: <strong>Assessments → Students → Submissions</strong>. Import an assessment, assign it to a
          student, then review and export feedback.
        </p>

        <div style={styles.ctaRow}>
          <Link to="/assessments" style={styles.btn}>
            Create / Import an assessment
          </Link>
          <Link to="/students" style={styles.btnGhost}>
            View students
          </Link>
        </div>
      </section>

      <section style={{ ...styles.card, gridColumn: "1 / span 6" }}>
        <p style={styles.statLabel}>Next step</p>
        <p style={styles.statValue}>Import your first assessment</p>
        <p style={styles.sub}>
          Go to <strong>Assessments</strong>, paste the JSON template (or upload a PDF + marking guide), then click
          “Upload to server”.
        </p>
        <div style={styles.ctaRow}>
          <Link to="/assessments" style={styles.btnGhost}>
            Open Assessments
          </Link>
        </div>
      </section>

      <section style={{ ...styles.card, gridColumn: "7 / span 6" }}>
        <p style={styles.statLabel}>After importing</p>
        <p style={styles.statValue}>Assign + mark</p>
        <p style={styles.sub}>
          Open a student, assign an assessment, then use the submission review screen to adjust marks and feedback per
          question.
        </p>
        <div style={styles.ctaRow}>
          <Link to="/students" style={styles.btnGhost}>
            Open Students
          </Link>
        </div>
      </section>
    </div>
  );
}
