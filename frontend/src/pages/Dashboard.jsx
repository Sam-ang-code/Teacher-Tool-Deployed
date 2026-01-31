// frontend/src/pages/Dashboard.jsx
import React from "react";
import { Link } from "react-router-dom";
import { useClassroom } from "../context/ClassroomContext";

import { theme } from "../theme";

const styles = {
  grid: {
    display: "grid",
    gridTemplateColumns: "repeat(12, 1fr)",
    gap: 24, // increased gap
  },
  card: {
    border: `1px solid ${theme.colors.border}`,
    borderRadius: 16, // softer radius
    padding: 24,
    background: theme.colors.surface,
    boxShadow: theme.shadows.card,
  },
  h1: { margin: 0, fontSize: 24, fontWeight: 700, color: theme.colors.text, fontFamily: theme.fonts.heading },
  sub: { margin: "8px 0 0", color: theme.colors.textSecondary, lineHeight: 1.5 },
  ctaRow: { display: "flex", flexWrap: "wrap", gap: 12, marginTop: 24 },
  btn: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    padding: "10px 16px",
    borderRadius: 8,
    border: "none",
    background: theme.colors.primary,
    color: "#ffffff",
    fontWeight: 600,
    textDecoration: "none",
    fontSize: 14,
    transition: "background 0.2s",
    cursor: "pointer",
  },
  btnGhost: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    padding: "10px 16px",
    borderRadius: 8,
    border: `1px solid ${theme.colors.border}`,
    background: theme.colors.surface,
    color: theme.colors.text,
    fontWeight: 600,
    textDecoration: "none",
    fontSize: 14,
    cursor: "pointer",
  },
  statLabel: { fontSize: 13, color: theme.colors.textSecondary, margin: 0, fontWeight: 500, textTransform: "uppercase", letterSpacing: "0.5px" },
  statValue: { fontSize: 24, fontWeight: 700, margin: "8px 0 0", color: theme.colors.primary },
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
