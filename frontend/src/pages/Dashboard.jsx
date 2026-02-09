// frontend/src/pages/Dashboard.jsx
import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useClassroom } from "../context/ClassroomContext";
import api from "../api.js";
import { theme, btnStyle } from "../theme";

const styles = {
  grid: {
    display: "grid",
    gridTemplateColumns: "repeat(12, 1fr)",
    gap: 20,
  },
  card: {
    border: `1px solid ${theme.colors.border}`,
    borderRadius: 16,
    padding: 24,
    background: theme.colors.surface,
    boxShadow: theme.shadows.card,
  },
  h1: {
    margin: 0,
    fontSize: 24,
    fontWeight: 700,
    color: theme.colors.text,
    fontFamily: theme.fonts.heading,
  },
  sub: {
    margin: "8px 0 0",
    color: theme.colors.textSecondary,
    lineHeight: 1.5,
  },
  statsRow: {
    display: "grid",
    gridTemplateColumns: "repeat(4, 1fr)",
    gap: 16,
    marginTop: 20,
  },
  statCard: {
    background: theme.colors.muted,
    borderRadius: 12,
    padding: 16,
    textAlign: "center",
  },
  statValue: {
    fontSize: 28,
    fontWeight: 700,
    color: theme.colors.primary,
    margin: 0,
  },
  statLabel: {
    fontSize: 12,
    color: theme.colors.textSecondary,
    margin: "4px 0 0",
    textTransform: "uppercase",
    fontWeight: 600,
    letterSpacing: "0.5px",
  },
  ctaRow: { display: "flex", flexWrap: "wrap", gap: 12, marginTop: 20 },
  sectionTitle: {
    fontSize: 16,
    fontWeight: 600,
    color: theme.colors.text,
    margin: "0 0 16px",
  },
  barContainer: {
    display: "flex",
    flexDirection: "column",
    gap: 10,
  },
  barRow: {
    display: "flex",
    alignItems: "center",
    gap: 12,
  },
  barLabel: {
    fontSize: 13,
    color: theme.colors.text,
    minWidth: 100,
    maxWidth: 100,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  barTrack: {
    flex: 1,
    height: 18,
    background: theme.colors.muted,
    borderRadius: 9,
    overflow: "hidden",
  },
  barFill: {
    height: "100%",
    borderRadius: 9,
    transition: "width 0.4s ease",
  },
  barValue: {
    fontSize: 13,
    fontWeight: 600,
    color: theme.colors.text,
    minWidth: 40,
    textAlign: "right",
  },
  emptyState: {
    color: theme.colors.textSecondary,
    fontStyle: "italic",
    textAlign: "center",
    padding: "24px 0",
  },
  loading: {
    color: theme.colors.textSecondary,
    textAlign: "center",
    padding: "24px 0",
  },
};

// Get color based on percentage
function getBarColor(pct) {
  if (pct >= 80) return theme.colors.success;
  if (pct >= 50) return theme.colors.primary;
  return theme.colors.error;
}

export default function Dashboard() {
  const { selectedClassroom } = useClassroom();
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    async function fetchAnalytics() {
      setLoading(true);
      setError("");
      try {
        const data = await api.getDashboardAnalytics(selectedClassroom?._id);
        setAnalytics(data);
      } catch (err) {
        console.error("Failed to fetch analytics:", err);
        setError("Could not load analytics");
      } finally {
        setLoading(false);
      }
    }

    fetchAnalytics();
  }, [selectedClassroom]);

  const stats = analytics?.stats || {};
  const studentScores = analytics?.studentScores || [];
  const questionBreakdown = analytics?.questionBreakdown || [];

  return (
    <div style={styles.grid}>
      {/* Header */}
      <section style={{ ...styles.card, gridColumn: "1 / -1" }}>
        <h1 style={styles.h1}>
          Dashboard {selectedClassroom ? `— ${selectedClassroom.name}` : ""}
        </h1>
        <p style={styles.sub}>
          Overview of student performance and assessment insights.
        </p>

        {/* Quick Stats */}
        {!loading && !error && (
          <div style={styles.statsRow}>
            <div style={styles.statCard}>
              <p style={styles.statValue}>{stats.totalStudents || 0}</p>
              <p style={styles.statLabel}>Students</p>
            </div>
            <div style={styles.statCard}>
              <p style={styles.statValue}>{stats.totalAssessments || 0}</p>
              <p style={styles.statLabel}>Assessments</p>
            </div>
            <div style={styles.statCard}>
              <p style={styles.statValue}>{stats.totalSubmissions || 0}</p>
              <p style={styles.statLabel}>Submissions</p>
            </div>
            <div style={styles.statCard}>
              <p style={{ ...styles.statValue, color: getBarColor(stats.overallAverage || 0) }}>
                {stats.overallAverage || 0}%
              </p>
              <p style={styles.statLabel}>Avg Score</p>
            </div>
          </div>
        )}

        <div style={styles.ctaRow}>
          <Link to="/assessments" style={btnStyle("primary")}>
            Create Assessment
          </Link>
          <Link to="/students" style={btnStyle("ghost")}>
            Manage Students
          </Link>
        </div>
      </section>

      {/* Student Performance Chart */}
      <section style={{ ...styles.card, gridColumn: "1 / span 6" }}>
        <h3 style={styles.sectionTitle}>Student Performance</h3>

        {loading && <p style={styles.loading}>Loading...</p>}
        {error && <p style={styles.emptyState}>{error}</p>}

        {!loading && !error && studentScores.length === 0 && (
          <p style={styles.emptyState}>
            No submissions yet. Mark some assessments to see analytics.
          </p>
        )}

        {!loading && !error && studentScores.length > 0 && (
          <div style={styles.barContainer}>
            {studentScores.slice(0, 8).map((s, i) => (
              <div key={s.studentId || i} style={styles.barRow}>
                <span style={styles.barLabel} title={s.name}>
                  {s.name}
                </span>
                <div style={styles.barTrack}>
                  <div
                    style={{
                      ...styles.barFill,
                      width: `${s.avgPercentage}%`,
                      background: getBarColor(s.avgPercentage),
                    }}
                  />
                </div>
                <span style={styles.barValue}>{s.avgPercentage}%</span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Question Success Rate */}
      <section style={{ ...styles.card, gridColumn: "7 / -1" }}>
        <h3 style={styles.sectionTitle}>Challenging Questions</h3>

        {loading && <p style={styles.loading}>Loading...</p>}
        {error && <p style={styles.emptyState}>{error}</p>}

        {!loading && !error && questionBreakdown.length === 0 && (
          <p style={styles.emptyState}>
            No question data available yet.
          </p>
        )}

        {!loading && !error && questionBreakdown.length > 0 && (
          <div style={styles.barContainer}>
            {questionBreakdown.slice(0, 6).map((q, i) => (
              <div key={i} style={styles.barRow}>
                <span style={styles.barLabel} title={q.prompt}>
                  Q{q.questionIndex + 1}
                </span>
                <div style={styles.barTrack}>
                  <div
                    style={{
                      ...styles.barFill,
                      width: `${q.avgSuccessRate}%`,
                      background: getBarColor(q.avgSuccessRate),
                    }}
                  />
                </div>
                <span style={styles.barValue}>{q.avgSuccessRate}%</span>
              </div>
            ))}
          </div>
        )}

        <p style={{ ...styles.sub, fontSize: 12, marginTop: 16 }}>
          Questions with lowest success rates — focus review here.
        </p>
      </section>
    </div>
  );
}
