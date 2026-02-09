// backend/routes/reports.js
import express from "express";
import Student from "../models/Student.js";
import Note from "../models/Note.js";
import Submission from "../models/Submission.js";
import { draftReportFromNotes } from "../ai/reports.js";
import { requireAuth } from "./middleware.js";


const router = express.Router();
router.use(requireAuth);

/**
 * POST /reports
 * body: { studentId, termId?, reportScope? }
 * reportScope: "term" | "semester" | "overall" (default: "overall")
 *
 * Returns: { report: string }
 */
router.post("/", async (req, res) => {
  try {
    const { studentId, termId, reportScope = "overall" } = req.body;

    if (!studentId) {
      return res.status(400).json({ error: "studentId is required" });
    }

    const student = await Student.findOne({ _id: studentId, teacherId: req.teacherId });

    if (!student) {
      return res.status(404).json({ error: "Student not found" });
    }

    // Build query for notes and submissions
    const notesQuery = {
      teacherId: req.teacherId,
      $or: [{ student: studentId }, { studentId }],
    };

    const submissionsQuery = {
      teacherId: req.teacherId,
      student: studentId
    };

    // If termId specified, filter to that term
    if (termId) {
      // For notes, filter by date if term has dates
      // For submissions, filter by assessment termId
      const Assessment = (await import("../models/Assessment.js")).default;
      const termAssessments = await Assessment.find({ teacherId: req.teacherId, termId }).select("_id").lean();
      const assessmentIds = termAssessments.map(a => a._id);
      submissionsQuery.assessment = { $in: assessmentIds };
    }

    // Fetch notes for this student
    const notes = await Note.find(notesQuery)
      .sort({ createdAt: 1 })
      .lean();

    // Fetch submissions (assessment marks) for this student
    const submissions = await Submission.find(submissionsQuery)
      .populate("assessment")
      .sort({ createdAt: 1 })
      .lean();

    // Build context for report
    const scopeLabel = termId ? reportScope : "overall";

    console.log(
      `📄 POST /reports for studentId = ${studentId} [${scopeLabel}]\n  → Found ${notes.length} notes and ${submissions.length} submissions.`
    );

    const reportText = await draftReportFromNotes({
      studentName: student.name,
      notes,
      submissions,
      reportScope: scopeLabel,
    });

    return res.json({ report: reportText });
  } catch (err) {
    console.error("❌ Error generating report:", err);
    res.status(500).json({ error: "Failed to generate report" });
  }
});

export default router;
