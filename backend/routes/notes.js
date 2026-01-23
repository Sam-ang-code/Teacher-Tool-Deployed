import express from "express";
import Note from "../models/Note.js";
import { requireAuth } from "./middleware.js";

const router = express.Router();
router.use(requireAuth);

// list by student
router.get("/student/:studentId", async (req, res) => {
  const notes = await Note.find({
    teacherId: req.teacherId,
    studentId: req.params.studentId,
  }).sort({ createdAt: -1 });

  res.json(notes);
});

// ✅ create note (accept BOTH shapes)
// - old frontend: { student, text }
// - new/standard: { studentId, content }
router.post("/", async (req, res) => {
  const studentId = req.body.studentId || req.body.student;
  const content = req.body.content || req.body.text;

  if (!studentId || !content) {
    return res.status(400).json({
      error: "studentId (or student) and content (or text) are required",
    });
  }

  const { source, category, sentiment } = req.body;

  const note = await Note.create({
    teacherId: req.teacherId,
    studentId,
    content,
    source: source || "typed",
    category: category || "academic",
    sentiment: sentiment || "neutral",
  });

  res.json(note);
});

export default router;
