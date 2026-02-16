import React, { useState } from "react";
import { Routes, Route, Navigate, useNavigate } from "react-router-dom";
import { setToken, setRefreshToken, api } from "./api.js";
import LoginPage from "./pages/LoginPage.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import StudentsPage from "./pages/StudentsPage.jsx";
import StudentDetailPage from "./pages/StudentDetailPage.jsx";
import MarkingAssistantPage from "./pages/MarkingAssistantPage.jsx";
import Layout from "./components/Layout.jsx";
import ImportAssessmentPage from "./pages/ImportAssessmentPage.jsx";
import AssessmentsPage from "./pages/AssessmentsPage.jsx";
import AssessmentDetailPage from "./pages/AssessmentDetailPage.jsx";
import BatchMarkingPage from "./pages/BatchMarkingPage.jsx";
import SubmissionReviewPage from "./pages/SubmissionReviewPage";
import BlockGamePage from "./pages/BlockGamePage.jsx";
import ClassroomSelectionPage from "./pages/ClassroomSelectionPage.jsx";
import { ClassroomProvider, useClassroom } from "./context/ClassroomContext.jsx";
import { TaskProvider } from "./context/TaskContext.jsx";

// 1. Ensure a classroom is selected; otherwise redirect
function RequireClassroom({ children }) {
  const { selectedClassroom } = useClassroom();
  if (!selectedClassroom) {
    return <Navigate to="/classrooms" replace />;
  }
  return children;
}

// 2. Main App Logic (Dashboard & Feature Routes)
function MainApp({ onLogout }) {
  return (
    <Layout onLogout={onLogout}>
      <Routes>
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/students" element={<StudentsPage />} />
        <Route path="/students/:id" element={<StudentDetailPage />} />
        <Route path="/marking" element={<MarkingAssistantPage />} />
        <Route path="/submissions/:id" element={<SubmissionReviewPage />} />
        <Route path="/block-game" element={<BlockGamePage />} />
        <Route path="/import" element={<ImportAssessmentPage />} />
        <Route path="/assessments" element={<AssessmentsPage />} />
        <Route path="/assessments/:id" element={<AssessmentDetailPage />} />
        <Route path="/assessments/:assessmentId/batch" element={<BatchMarkingPage />} />
        <Route path="*" element={<Navigate to="/dashboard" />} />
      </Routes>
    </Layout>
  );
}

function App() {
  const [authed, setAuthed] = useState(() => !!localStorage.getItem("token"));
  const navigate = useNavigate();

  function handleLoginSuccess(token, refreshToken) {
    setToken(token);
    setRefreshToken(refreshToken);
    setAuthed(true);
    navigate("/classrooms");
  }

  function handleLogout() {
    api.logout().catch(() => { }); // Best-effort server-side revocation
    setAuthed(false);
    navigate("/");
  }

  if (!authed) {
    return <LoginPage onLogin={handleLoginSuccess} />;
  }

  return (
    <TaskProvider>
      <ClassroomProvider>
        <Routes>
          {/* Selection Screen */}
          <Route
            path="/classrooms"
            element={<ClassroomSelectionPage onLogout={handleLogout} />}
          />

          {/* All other routes protected by Classroom Check */}
          <Route
            path="/*"
            element={
              <RequireClassroom>
                <MainApp onLogout={handleLogout} />
              </RequireClassroom>
            }
          />
        </Routes>
      </ClassroomProvider>
    </TaskProvider>
  );
}

export default App;
