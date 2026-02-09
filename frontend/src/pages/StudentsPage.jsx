import React, { useEffect, useState } from "react";
import { api } from "../api.js";
import { Link } from "react-router-dom";
import { useClassroom } from "../context/ClassroomContext";
import { theme, btnStyle } from "../theme";

const styles = {
  container: {
    fontFamily: theme.fonts.body,
  },
  headerRow: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 24,
  },
  h2: {
    margin: 0,
    fontSize: 24,
    fontWeight: 700,
    color: theme.colors.text,
    fontFamily: theme.fonts.heading,
  },
  form: {
    background: theme.colors.surface,
    padding: 20,
    borderRadius: 12,
    border: `1px solid ${theme.colors.border}`,
    boxShadow: theme.shadows.card,
    display: "flex",
    alignItems: "flex-end",
    gap: 12,
    flexWrap: "wrap",
    marginBottom: 24,
  },
  inputGroup: {
    display: "flex",
    flexDirection: "column",
    gap: 6,
  },
  label: { fontSize: 12, fontWeight: 600, color: theme.colors.textSecondary, textTransform: "uppercase" },
  input: {
    padding: "10px 12px",
    borderRadius: 6,
    border: `1px solid ${theme.colors.border}`,
    fontSize: 14,
    minWidth: 140,
    outlineColor: theme.colors.primary,
  },
  cardList: {
    listStyle: "none",
    padding: 0,
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
    gap: 16,
  },
  card: {
    background: theme.colors.surface,
    border: `1px solid ${theme.colors.border}`,
    borderRadius: 8,
    padding: 16,
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    transition: "box-shadow 0.2s",
    textDecoration: "none",
    color: "inherit",
  },
  cardName: { fontWeight: 600, color: theme.colors.text, fontSize: 16 },
  cardMeta: { fontSize: 12, color: theme.colors.textSecondary, marginTop: 4 },
  arrow: { color: theme.colors.primary, fontWeight: 700 },
  error: { color: theme.colors.error, background: "#fdecea", padding: "8px 12px", borderRadius: 6, marginBottom: 16, display: "inline-block" }
};

export default function StudentsPage() {
  const [students, setStudents] = useState([]);

  const [name, setName] = useState("");
  const [year, setYear] = useState("");
  const [studentId, setStudentId] = useState("");
  const [nesaNumber, setNesaNumber] = useState("");
  const [isEALD, setIsEALD] = useState(false);

  const [error, setError] = useState("");

  const { selectedClassroom } = useClassroom();

  useEffect(() => {
    if (selectedClassroom) {
      api.getStudents({ classroomId: selectedClassroom._id }).then(res => setStudents(res.data));
    }
  }, [selectedClassroom]);

  async function addStudent(e) {
    e.preventDefault();
    setError("");

    if (!name.trim() || !studentId.trim()) {
      setError("Student name and Student ID are required.");
      return;
    }

    try {
      const res = await api.createStudent({
        classroomId: selectedClassroom?._id,
        name: name.trim(),
        yearLevel: year.trim(),
        studentId: studentId.trim(),
        nesaNumber: nesaNumber.trim() || undefined,
        isEALD,
      });

      setStudents(prev => [...prev, res.data]);
      setName("");
      setYear("");
      setStudentId("");
      setNesaNumber("");
      setIsEALD(false);
    } catch (err) {
      setError(err.response?.data?.error || "Failed to add student");
    }
  }

  return (
    <div style={styles.container}>
      <div style={styles.headerRow}>
        <h2 style={styles.h2}>Students {selectedClassroom ? `(${selectedClassroom.name})` : ""}</h2>
      </div>

      <form onSubmit={addStudent} style={styles.form}>
        <div style={styles.inputGroup}>
          <label style={styles.label}>Name</label>
          <input
            style={styles.input}
            placeholder="e.g. Alice Smith"
            value={name}
            onChange={e => setName(e.target.value)}
          />
        </div>

        <div style={styles.inputGroup}>
          <label style={styles.label}>Year</label>
          <input
            style={{ ...styles.input, width: 80, minWidth: 80 }}
            placeholder="e.g. 9"
            value={year}
            onChange={e => setYear(e.target.value)}
          />
        </div>

        <div style={styles.inputGroup}>
          <label style={styles.label}>Student ID</label>
          <input
            style={styles.input}
            placeholder="School ID"
            value={studentId}
            onChange={e => setStudentId(e.target.value)}
          />
        </div>

        <div style={styles.inputGroup}>
          <label style={styles.label}>NESA #</label>
          <input
            style={styles.input}
            placeholder="Optional"
            value={nesaNumber}
            onChange={e => setNesaNumber(e.target.value)}
          />
        </div>

        <div style={{ ...styles.inputGroup, justifyContent: "center" }}>
          <label style={{ ...styles.label, display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={isEALD}
              onChange={e => setIsEALD(e.target.checked)}
              style={{ width: 16, height: 16, cursor: "pointer" }}
            />
            EALD Support
          </label>
        </div>

        <button type="submit" style={btnStyle("primary")}>
          Add Student
        </button>
      </form>

      {error && <div style={styles.error}>{error}</div>}

      <div style={styles.cardList}>
        {students.map(s => (
          <Link to={`/students/${s._id}`} key={s._id} style={styles.card}>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={styles.cardName}>{s.name}</span>
                {s.isEALD && (
                  <span style={{
                    fontSize: 10,
                    fontWeight: 700,
                    background: theme.colors.blueSoft,
                    color: theme.colors.primary,
                    padding: "2px 6px",
                    borderRadius: 4,
                    textTransform: "uppercase",
                  }}>
                    EALD
                  </span>
                )}
              </div>
              <div style={styles.cardMeta}>ID: {s.studentId} {s.yearLevel && `• Year ${s.yearLevel}`}</div>
            </div>
            <div style={styles.arrow}>→</div>
          </Link>
        ))}
        {students.length === 0 && (
          <div style={{ gridColumn: "1/-1", color: theme.colors.textSecondary, fontStyle: "italic" }}>
            No students added yet. Use the form above to add one.
          </div>
        )}
      </div>
    </div>
  );
}
