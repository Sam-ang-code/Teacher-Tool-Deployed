import axios from "axios";

// If running locally, talk to backend on :4000
// If deployed (Cloud Run), use same-origin + /api prefix
const BASE =
  import.meta.env.MODE === "development"
    ? "http://localhost:4000"
    : "/api";

// ── Token Management ───────────────────────────────────────────────────

let token = localStorage.getItem("token") || null;
let refreshToken = localStorage.getItem("refreshToken") || null;

export function setToken(t) {
  token = t;
  if (t) localStorage.setItem("token", t);
  else localStorage.removeItem("token");
}

export function setRefreshToken(t) {
  refreshToken = t;
  if (t) localStorage.setItem("refreshToken", t);
  else localStorage.removeItem("refreshToken");
}

export function getToken() {
  return token;
}

export function getRefreshToken() {
  return refreshToken;
}

function authHeaders() {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

// ── Axios Interceptor: Auto-refresh expired access tokens ──────────────

let isRefreshing = false;
let refreshQueue = []; // Queued requests waiting for token refresh

axios.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    // Only intercept 401 errors (not on auth routes themselves)
    if (
      error.response?.status === 401 &&
      !originalRequest._retry &&
      refreshToken &&
      !originalRequest.url?.includes("/auth/login") &&
      !originalRequest.url?.includes("/auth/refresh") &&
      !originalRequest.url?.includes("/auth/signup")
    ) {
      originalRequest._retry = true;

      // If already refreshing, queue the request
      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          refreshQueue.push({
            resolve: (newToken) => {
              originalRequest.headers.Authorization = `Bearer ${newToken}`;
              resolve(axios(originalRequest));
            },
            reject,
          });
        });
      }

      isRefreshing = true;

      try {
        const res = await axios.post(`${BASE}/auth/refresh`, {
          refreshToken,
        });

        const { token: newAccessToken, refreshToken: newRefreshToken } = res.data;

        setToken(newAccessToken);
        setRefreshToken(newRefreshToken);

        // Retry the original request with the new token
        originalRequest.headers.Authorization = `Bearer ${newAccessToken}`;

        // Process queued requests
        refreshQueue.forEach((q) => q.resolve(newAccessToken));
        refreshQueue = [];

        return axios(originalRequest);
      } catch (refreshError) {
        // Refresh failed — clear tokens and redirect to login
        setToken(null);
        setRefreshToken(null);

        refreshQueue.forEach((q) => q.reject(refreshError));
        refreshQueue = [];

        // Redirect to login page
        window.location.href = "/";

        return Promise.reject(refreshError);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  }
);

// ── API Methods ────────────────────────────────────────────────────────

export const api = {
  // AUTH
  login(email, password) {
    return axios.post(`${BASE}/auth/login`, { email, password });
  },

  signup(email, password, name) {
    return axios.post(`${BASE}/auth/signup`, { email, password, name });
  },

  logout() {
    const rt = refreshToken;
    setToken(null);
    setRefreshToken(null);
    return axios.post(`${BASE}/auth/logout`, { refreshToken: rt });
  },

  // CLASSROOMS
  getClassrooms() {
    return axios.get(`${BASE}/classrooms`, { headers: authHeaders() });
  },
  createClassroom(data) {
    return axios.post(`${BASE}/classrooms`, data, { headers: authHeaders() });
  },

  // STUDENTS
  getStudents(params = {}) {
    return axios.get(`${BASE}/students`, {
      headers: authHeaders(),
      params, // { classroomId: ... }
    });
  },

  createStudent(payload) {
    return axios.post(`${BASE}/students`, payload, { headers: authHeaders() });
  },

  getStudent(id) {
    return axios.get(`${BASE}/students/${id}`, { headers: authHeaders() });
  },

  getStudentSummary(id) {
    return axios.get(`${BASE}/students/${id}/summary`, { headers: authHeaders() });
  },

  // NOTES
  getNotes(studentId) {
    return axios.get(`${BASE}/notes/student/${studentId}`, {
      headers: authHeaders(),
    });
  },

  addNote(payload) {
    return axios.post(`${BASE}/notes`, payload, { headers: authHeaders() });
  },

  // SIMPLE MARKING (single question)
  markAnswer(payload) {
    return axios.post(`${BASE}/marking`, payload, { headers: authHeaders() });
  },

  // ASSESSMENTS – JSON import
  importAssessment(data) {
    return axios.post(`${BASE}/assessments/import`, data, {
      headers: authHeaders(),
    });
  },

  // ASSESSMENTS – list/get/update
  listAssessments: async (params = {}) =>
    (
      await axios.get(`${BASE}/assessments`, {
        headers: authHeaders(),
        params, // { classroomId: ... }
      })
    ).data,

  getAssessment: async (id) =>
    (
      await axios.get(`${BASE}/assessments/${id}`, {
        headers: authHeaders(),
      })
    ).data,

  updateAssessment: async (id, patch) =>
    (
      await axios.patch(`${BASE}/assessments/${id}`, patch, {
        headers: authHeaders(),
      })
    ).data,

  // ASSESSMENT PDF IMPORT

  deleteAssessment: async (id) =>
    (
      await axios.delete(`${BASE}/assessments/${id}`, { headers: authHeaders() })
    ).data,

  importAssessmentFromPdf({ paperFile, markingFile, title, subject, classroomId, importModel, folder, termId }) {
    const formData = new FormData();
    if (!paperFile) throw new Error("paperFile is required");

    formData.append("paper", paperFile);
    if (markingFile) formData.append("marking", markingFile);
    if (title) formData.append("title", title);
    if (subject) formData.append("subject", subject);
    if (classroomId) formData.append("classroomId", classroomId);
    if (importModel) formData.append("importModel", importModel);
    if (folder !== undefined) formData.append("folder", folder);
    if (termId) formData.append("termId", termId);

    return axios.post(`${BASE}/assessments/import/pdf`, formData, {
      headers: { ...authHeaders() },
    });
  },


  // STUDENT ANSWERS PDF IMPORT
  importStudentAnswersFromPdf(assessmentId, studentId, answersPdf) {
    const formData = new FormData();
    formData.append("answersPdf", answersPdf);

    return axios.post(
      `${BASE}/marking/assessment/${assessmentId}/student/${studentId}/import/pdf`,
      formData,
      { headers: { ...authHeaders() } }
    );
  },


  // FULL ASSESSMENT MARKING
  gradeAssessment(assessmentId, studentId, answers) {
    return axios.post(
      `${BASE}/marking/assessment/${assessmentId}/student/${studentId}`,
      { answers },
      { headers: authHeaders() }
    );
  },

  // BATCH MARKING
  batchMarkAssessments(assessmentId, files) {
    const formData = new FormData();
    files.forEach((file) => {
      formData.append("papers", file);
    });

    return axios.post(
      `${BASE}/marking/assessment/${assessmentId}/batch`,
      formData,
      {
        headers: {
          ...authHeaders(),
          "Content-Type": "multipart/form-data",
        },
      }
    );
  },

  // BATCH FINALIZE GRADING (parallel grading)
  batchFinalizeGrading(assessmentId, submissions) {
    return axios.post(
      `${BASE}/marking/assessment/${assessmentId}/batch-finalize`,
      { submissions },
      { headers: authHeaders() }
    );
  },

  // REPORTS
  generateReport(studentId) {
    return axios.post(`${BASE}/reports`, { studentId }, { headers: authHeaders() });
  },

  // SUBMISSIONS
  getSubmission: async (id) =>
    (
      await axios.get(`${BASE}/submissions/${id}`, {
        headers: authHeaders(),
      })
    ).data,

  reviewSubmissionAnswer: async (submissionId, questionIndex, patch) =>
    (
      await axios.patch(
        `${BASE}/submissions/${submissionId}/answers/${questionIndex}`,
        patch,
        { headers: authHeaders() }
      )
    ).data,

  // ANALYTICS
  getDashboardAnalytics: async (classroomId, termId) =>
    (
      await axios.get(`${BASE}/analytics/dashboard`, {
        headers: authHeaders(),
        params: {
          ...(classroomId && { classroomId }),
          ...(termId && { termId }),
        },
      })
    ).data,

  // TERMS
  getTerms: async (classroomId) =>
    (
      await axios.get(`${BASE}/terms`, {
        headers: authHeaders(),
        params: { classroomId },
      })
    ).data,

  createTerm: async (data) =>
    (
      await axios.post(`${BASE}/terms`, data, { headers: authHeaders() })
    ).data,

  updateTerm: async (id, data) =>
    (
      await axios.patch(`${BASE}/terms/${id}`, data, { headers: authHeaders() })
    ).data,

  deleteTerm: async (id) =>
    (
      await axios.delete(`${BASE}/terms/${id}`, { headers: authHeaders() })
    ).data,

  setupDefaultTerms: async (classroomId) =>
    (
      await axios.post(`${BASE}/terms/setup-defaults`, { classroomId }, { headers: authHeaders() })
    ).data,

  // FOLDERS
  getFolders: async (classroomId) =>
    (
      await axios.get(`${BASE}/folders`, {
        headers: authHeaders(),
        params: { classroomId },
      })
    ).data,

  createFolder: async (data) =>
    (
      await axios.post(`${BASE}/folders`, data, { headers: authHeaders() })
    ).data,

  updateFolder: async (id, data) =>
    (
      await axios.patch(`${BASE}/folders/${id}`, data, { headers: authHeaders() })
    ).data,

  deleteFolder: async (id) =>
    (
      await axios.delete(`${BASE}/folders/${id}`, { headers: authHeaders() })
    ).data,

  // BLOCK GAME LEADERBOARD
  getBlockGameLeaderboard: async (limit = 20) =>
    (
      await axios.get(`${BASE}/blockgame/leaderboard`, {
        params: { limit },
        // no auth required, but sending it is fine
        headers: authHeaders(),
      })
    ).data,

  // TRASH
  listTrash: async (classroomId) =>
    (
      await axios.get(`${BASE}/assessments/trash`, {
        headers: authHeaders(),
        params: { classroomId },
      })
    ).data,

  getFolderTrash: async (classroomId) =>
    (
      await axios.get(`${BASE}/folders/trash`, {
        headers: authHeaders(),
        params: { classroomId },
      })
    ).data,

  restoreAssessment: async (id) =>
    (
      await axios.post(`${BASE}/assessments/restore/${id}`, {}, { headers: authHeaders() })
    ).data,

  restoreFolder: async (id) =>
    (
      await axios.post(`${BASE}/folders/restore/${id}`, {}, { headers: authHeaders() })
    ).data,

  submitBlockGameScore: async (name, score) =>
    (
      await axios.post(
        `${BASE}/blockgame/score`,
        { name, score },
        { headers: authHeaders() }
      )
    ).data,
};

export default api;
