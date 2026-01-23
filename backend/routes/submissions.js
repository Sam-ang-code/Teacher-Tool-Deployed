// backend/routes/submissions.js
import express from "express";
import Submission from "../models/Submission.js";
import { requireAuth } from "./middleware.js";

const router = express.Router();
router.use(requireAuth);

// Helper: effective points (teacher override wins)
function getEffectivePoints(a) {
  const t = a.teacherAwardedPoints;
  if (typeof t === "number") return t;
  return Number(a.awardedPoints || 0);
}

function recalcTotals(submission) {
  let totalScore = 0;
  let totalMax = 0;

  for (const a of submission.answers || []) {
    const max = Number(a.maxPoints || 0);
    totalMax += max;

    let pts = getEffectivePoints(a);
    // clamp 0..max
    if (!Number.isFinite(pts)) pts = 0;
    pts = Math.max(0, Math.min(max, pts));

    totalScore += pts;
  }

  submission.totalScore = totalScore;
  submission.totalMax = totalMax;
  submission.percentage =
    totalMax > 0 ? Math.round((totalScore / totalMax) * 100) : 0;
}

// GET a single submission (for review screen)
router.get("/:id", async (req, res) => {
  const submission = await Submission.findOne({
    _id: req.params.id,
    teacherId: req.teacherId, // your marking route should be saving this
  })
    .populate("student", "name yearLevel studentId")
    .populate("assessment", "title subject")
    .lean();

  if (!submission) return res.status(404).json({ error: "Not found" });
  res.json(submission);
});

/**
 * PATCH teacher review for ONE answer in a submission
 * PATCH /submissions/:id/answers/:questionIndex
 * body can include:
 * {
 *   teacherAwardedPoints,
 *   teacherFeedback,
 *   teacherVote: "up"|"down",
 *   teacherReason
 * }
 */
router.patch("/:id/answers/:questionIndex", async (req, res) => {
  const idx = Number(req.params.questionIndex);

  const submission = await Submission.findOne({
    _id: req.params.id,
    teacherId: req.teacherId,
  });

  if (!submission) return res.status(404).json({ error: "Not found" });
  if (!Number.isInteger(idx) || idx < 0 || idx >= submission.answers.length) {
    return res.status(400).json({ error: "Invalid questionIndex" });
  }

  const a = submission.answers[idx];

  const {
    teacherAwardedPoints,
    teacherFeedback,
    teacherVote,
    teacherReason,
  } = req.body;

  if (teacherAwardedPoints !== undefined) {
    const max = Number(a.maxPoints || 0);
    let pts = Number(teacherAwardedPoints);
    if (!Number.isFinite(pts)) pts = 0;
    pts = Math.max(0, Math.min(max, pts));
    a.teacherAwardedPoints = pts;
    a.teacherReviewedAt = new Date();
  }

  if (teacherFeedback !== undefined) {
    a.teacherFeedback = String(teacherFeedback || "");
    a.teacherReviewedAt = new Date();
  }

  if (teacherVote !== undefined) {
    if (!["up", "down"].includes(teacherVote)) {
      return res.status(400).json({ error: "teacherVote must be 'up' or 'down'" });
    }
    a.teacherVote = teacherVote;
    a.teacherReviewedAt = new Date();
  }

  if (teacherReason !== undefined) {
    a.teacherReason = String(teacherReason || "");
    a.teacherReviewedAt = new Date();
  }

  // Recalc totals using teacher overrides
  recalcTotals(submission);

  await submission.save();

const fresh = await Submission.findOne({
  _id: submission._id,
  teacherId: req.teacherId,
})
  .populate("student", "name yearLevel studentId")
  .populate("assessment", "title subject")
  .lean();

res.json(fresh);

});

export default router;
