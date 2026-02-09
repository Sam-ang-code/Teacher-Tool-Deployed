// frontend/src/pages/Dashboard.jsx
import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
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
  // Assessment card styles
  assessmentCard: {
    background: theme.colors.muted,
    borderRadius: 12,
    padding: 14,
    marginBottom: 10,
    cursor: "pointer",
    transition: "all 0.2s ease",
    border: `1px solid transparent`,
  },
  assessmentCardExpanded: {
    border: `1px solid ${theme.colors.primary}`,
    background: theme.colors.surface,
  },
  assessmentHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
  },
  assessmentTitle: {
    fontSize: 14,
    fontWeight: 600,
    color: theme.colors.text,
    margin: 0,
    flex: 1,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  assessmentMeta: {
    fontSize: 12,
    color: theme.colors.textSecondary,
    marginLeft: 8,
  },
  assessmentScore: {
    fontSize: 14,
    fontWeight: 700,
    marginLeft: 12,
  },
  expandIcon: {
    marginLeft: 8,
    fontSize: 12,
    color: theme.colors.textSecondary,
  },
  questionsContainer: {
    marginTop: 12,
    paddingTop: 12,
    borderTop: `1px solid ${theme.colors.border}`,
  },
  questionRow: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "6px 0",
    fontSize: 13,
  },
  questionLabel: {
    minWidth: 60,
    color: theme.colors.text,
    fontWeight: 500,
  },
  questionPrompt: {
    flex: 1,
    color: theme.colors.textSecondary,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    fontSize: 12,
  },
  questionScore: {
    fontWeight: 600,
    minWidth: 40,
    textAlign: "right",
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
  const [expandedAssessment, setExpandedAssessment] = useState(null);

  // Term state
  const [terms, setTerms] = useState([]);
  const [selectedTermId, setSelectedTermId] = useState(""); // "" = All terms

  // Fetch terms when classroom changes
  useEffect(() => {
    async function fetchTerms() {
      if (!selectedClassroom?._id) {
        setTerms([]);
        return;
      }
      try {
        const data = await api.getTerms(selectedClassroom._id);
        setTerms(data || []);
        // Auto-select active term if available
        const activeTerm = data?.find((t) => t.isActive);
        if (activeTerm) setSelectedTermId(activeTerm._id);
      } catch (err) {
        console.error("Failed to fetch terms:", err);
        setTerms([]);
      }
    }
    fetchTerms();
  }, [selectedClassroom]);

  // Fetch analytics when classroom or term changes
  useEffect(() => {
    async function fetchAnalytics() {
      setLoading(true);
      setError("");
      try {
        const data = await api.getDashboardAnalytics(
          selectedClassroom?._id,
          selectedTermId || undefined
        );
        setAnalytics(data);
      } catch (err) {
        console.error("Failed to fetch analytics:", err);
        setError("Could not load analytics");
      } finally {
        setLoading(false);
      }
    }

    fetchAnalytics();
  }, [selectedClassroom, selectedTermId]);

  const stats = analytics?.stats || {};
  const studentScores = analytics?.studentScores || [];
  const assessmentBreakdown = analytics?.assessmentBreakdown || [];

  const toggleAssessment = (assessmentId) => {
    setExpandedAssessment(expandedAssessment === assessmentId ? null : assessmentId);
  };

  return (
    <div style={styles.grid}>
      {/* Header */}
      <section style={{ ...styles.card, gridColumn: "1 / -1" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 16 }}>
          <div>
            <h1 style={styles.h1}>
              Dashboard {selectedClassroom ? `— ${selectedClassroom.name}` : ""}
            </h1>
            <p style={styles.sub}>
              Overview of student performance and assessment insights.
            </p>
          </div>

          {/* Term Selector */}
          {terms.length > 0 && (
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <label style={{ fontSize: 13, fontWeight: 600, color: theme.colors.textSecondary }}>
                View:
              </label>
              <select
                value={selectedTermId}
                onChange={(e) => setSelectedTermId(e.target.value)}
                style={{
                  padding: "8px 12px",
                  fontSize: 14,
                  border: `1px solid ${theme.colors.border}`,
                  borderRadius: 8,
                  background: theme.colors.surface,
                  color: theme.colors.text,
                  cursor: "pointer",
                  minWidth: 140,
                }}
              >
                <option value="">All Terms</option>
                {terms.map((t) => (
                  <option key={t._id} value={t._id}>
                    {t.name} {t.isActive ? "(Current)" : ""}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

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
              <Link
                key={s.studentId || i}
                to={`/students/${s.studentId}`}
                style={{
                  ...styles.barRow,
                  textDecoration: "none",
                  cursor: "pointer",
                  padding: "6px 8px",
                  marginLeft: -8,
                  marginRight: -8,
                  borderRadius: 8,
                  transition: "background 0.15s ease",
                }}
                onMouseEnter={(e) => e.currentTarget.style.background = theme.colors.muted}
                onMouseLeave={(e) => e.currentTarget.style.background = "transparent"}
              >
                <span style={{ ...styles.barLabel, color: theme.colors.primary, fontWeight: 600 }} title={s.name}>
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
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* Assessment Breakdown - Clickable cards */}
      <section style={{ ...styles.card, gridColumn: "7 / -1" }}>
        <h3 style={styles.sectionTitle}>Assessment Insights</h3>
        <p style={{ ...styles.sub, marginTop: 0, marginBottom: 16, fontSize: 12 }}>
          Click an assessment to see question breakdown
        </p>

        {loading && <p style={styles.loading}>Loading...</p>}
        {error && <p style={styles.emptyState}>{error}</p>}

        {!loading && !error && assessmentBreakdown.length === 0 && (
          <p style={styles.emptyState}>
            No assessment data available yet.
          </p>
        )}

        {!loading && !error && assessmentBreakdown.length > 0 && (
          <div>
            {assessmentBreakdown.slice(0, 5).map((a) => {
              const isExpanded = expandedAssessment === a.assessmentId;
              return (
                <div
                  key={a.assessmentId}
                  style={{
                    ...styles.assessmentCard,
                    ...(isExpanded ? styles.assessmentCardExpanded : {}),
                  }}
                  onClick={() => toggleAssessment(a.assessmentId)}
                >
                  <div style={styles.assessmentHeader}>
                    <p style={styles.assessmentTitle} title={a.title}>
                      {a.title}
                    </p>
                    <span style={styles.assessmentMeta}>
                      {a.submissions} submissions
                    </span>
                    <span
                      style={{
                        ...styles.assessmentScore,
                        color: getBarColor(a.avgPercentage),
                      }}
                    >
                      {a.avgPercentage}%
                    </span>
                    <span style={styles.expandIcon}>
                      {isExpanded ? "▲" : "▼"}
                    </span>
                  </div>

                  {isExpanded && a.questions && a.questions.length > 0 && (
                    <div style={styles.questionsContainer}>
                      {a.questions.slice(0, 8).map((q, i) => (
                        <div key={i} style={styles.questionRow}>
                          <span style={styles.questionLabel}>
                            Q{q.questionIndex + 1}
                          </span>
                          <span style={styles.questionPrompt} title={q.prompt}>
                            {q.prompt}
                          </span>
                          <span
                            style={{
                              ...styles.questionScore,
                              color: getBarColor(q.avgSuccessRate),
                            }}
                          >
                            {q.avgSuccessRate}%
                          </span>
                        </div>
                      ))}
                      {a.questions.length > 8 && (
                        <p style={{ ...styles.sub, fontSize: 11, marginTop: 8 }}>
                          +{a.questions.length - 8} more questions
                        </p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
