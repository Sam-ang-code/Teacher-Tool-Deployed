import React, { useEffect, useState } from "react";
import { api } from "../api.js";
import { Link } from "react-router-dom";
import { useClassroom } from "../context/ClassroomContext";

export default function StudentsPage() {
  const [students, setStudents] = useState([]);

  const [name, setName] = useState("");
  const [year, setYear] = useState("");
  const [studentId, setStudentId] = useState("");
  const [nesaNumber, setNesaNumber] = useState("");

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
      });

      setStudents(prev => [...prev, res.data]);
      setName("");
      setYear("");
      setStudentId("");
      setNesaNumber("");
    } catch (err) {
      setError(err.response?.data?.error || "Failed to add student");
    }
  }

  return (
    <div>
      <h2>Students {selectedClassroom ? `(${selectedClassroom.name})` : ""}</h2>

      <form onSubmit={addStudent} style={{ marginBottom: 16 }}>
        <input
          placeholder="Student name"
          value={name}
          onChange={e => setName(e.target.value)}
        />

        <input
          placeholder="Year level"
          value={year}
          onChange={e => setYear(e.target.value)}
          style={{ marginLeft: 8 }}
        />

        <input
          placeholder="Student ID (school)"
          value={studentId}
          onChange={e => setStudentId(e.target.value)}
          style={{ marginLeft: 8 }}
        />

        <input
          placeholder="NESA number (optional)"
          value={nesaNumber}
          onChange={e => setNesaNumber(e.target.value)}
          style={{ marginLeft: 8 }}
        />

        <button type="submit" style={{ marginLeft: 8 }}>
          Add
        </button>
      </form>

      {error && <p style={{ color: "crimson" }}>{error}</p>}

      <ul>
        {students.map(s => (
          <li key={s._id}>
            <Link to={`/students/${s._id}`}>
              {s.name} (ID: {s.studentId})
              {s.yearLevel && ` – Year ${s.yearLevel}`}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
