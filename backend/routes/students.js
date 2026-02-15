import express from "express";
import mongoose from "mongoose";
import Student from "../models/Student.js";
import { requireAuth } from "./middleware.js";
import Submission from "../models/Submission.js";

const router = express.Router();
router.use(requireAuth);

// list students
router.get("/", async (req, res) => {
  try {
    const query = { teacherId: req.teacherId };
    if (req.query.classroomId) {
      query.classroomId = req.query.classroomId;
    }
    const students = await Student.find(query).sort({ name: 1 });
    res.json(students);
  } catch (err) {
    console.error("Error fetching students:", err);
    res.status(500).json({ error: "Failed to fetch students" });
  }
});

// create
router.post("/", async (req, res) => {
  try {
    const student = await Student.create({
      teacherId: req.teacherId,
      classroomId: req.body.classroomId, // Optional
      name: req.body.name,
      yearLevel: req.body.yearLevel,
      studentId: req.body.studentId,
      nesaNumber: req.body.nesaNumber,
    });
    res.json(student);
  } catch (err) {
    if (err.code === 11000) {
      return res.status(400).json({ error: "Student ID already exists" });
    }
    res.status(400).json({ error: err.message });
  }
});

// get one
router.get("/:id", async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ error: "Invalid student id" });
  }

  const student = await Student.findOne({ _id: req.params.id, teacherId: req.teacherId });
  if (!student) return res.status(404).json({ error: "Not found" });
  res.json(student);
});

// get summary of a student's results (all submissions + overall mark)
router.get("/:id/summary", async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: "Invalid student id" });
    }

    const student = await Student.findOne({
      _id: req.params.id,
      teacherId: req.teacherId,
    });

    if (!student) {
      return res.status(404).json({ error: "Student not found" });
    }

    const submissions = await Submission.find({
      student: student._id,
      teacherId: req.teacherId,
    })
      .populate("assessment")
      .sort({ createdAt: -1 })
      .lean();

    let totalScoreSum = 0;
    let totalMaxSum = 0;

    submissions.forEach((s) => {
      if (typeof s.totalScore === "number") totalScoreSum += s.totalScore;
      if (typeof s.totalMax === "number") totalMaxSum += s.totalMax;
    });

    const overallPercentage =
      totalMaxSum > 0 ? Math.round((totalScoreSum / totalMaxSum) * 100) : null;

    const results = submissions.map((s) => ({
      submissionId: s._id.toString(),
      id: s._id.toString(),
      assessmentTitle: s.assessment?.title || "Assessment",
      totalScore: s.totalScore,
      totalMax: s.totalMax,
      percentage: s.percentage,
      createdAt: s.createdAt,
    }));

    return res.json({
      student: {
        id: student._id.toString(),
        name: student.name,
        yearLevel: student.yearLevel,
      },
      overallPercentage,
      totalScoreSum,
      totalMaxSum,
      results,
    });
  } catch (err) {
    console.error("Error fetching student summary:", err);
    res.status(500).json({ error: "Failed to fetch student summary" });
  }
});

export default router;
