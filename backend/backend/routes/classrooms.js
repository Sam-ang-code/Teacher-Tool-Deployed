import express from "express";
import mongoose from "mongoose";
import Classroom from "../models/Classroom.js";
import { requireAuth } from "./middleware.js";

const router = express.Router();

router.use(requireAuth);

// GET /classrooms - List all classrooms for the teacher
router.get("/", async (req, res) => {
    try {
        const classrooms = await Classroom.find({ teacherId: req.teacherId }).sort({
            createdAt: -1,
        });
        res.json(classrooms);
    } catch (err) {
        console.error("Error fetching classrooms:", err);
        res.status(500).json({ error: "Failed to fetch classrooms" });
    }
});

// POST /classrooms - Create a new classroom
router.post("/", async (req, res) => {
    try {
        const { name, description } = req.body;
        if (!name) {
            return res.status(400).json({ error: "Classroom name is required" });
        }

        const classroom = await Classroom.create({
            teacherId: req.teacherId,
            name,
            description,
        });

        res.json(classroom);
    } catch (err) {
        if (err.code === 11000) {
            return res.status(400).json({ error: "A classroom with this name already exists" });
        }
        console.error("Error creating classroom:", err);
        res.status(500).json({ error: "Failed to create classroom" });
    }
});

// GET /classrooms/:id - Get a specific classroom
router.get("/:id", async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
        return res.status(400).json({ error: "Invalid classroom ID" });
    }

    try {
        const classroom = await Classroom.findOne({
            _id: req.params.id,
            teacherId: req.teacherId,
        });

        if (!classroom) {
            return res.status(404).json({ error: "Classroom not found" });
        }

        res.json(classroom);
    } catch (err) {
        console.error("Error fetching classroom:", err);
        res.status(500).json({ error: "Failed to fetch classroom" });
    }
});

// DELETE /classrooms/:id - Delete a classroom
router.delete("/:id", async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
        return res.status(400).json({ error: "Invalid classroom ID" });
    }

    try {
        const result = await Classroom.deleteOne({
            _id: req.params.id,
            teacherId: req.teacherId,
        });

        if (result.deletedCount === 0) {
            return res.status(404).json({ error: "Classroom not found" });
        }

        // TODO: Optionally cleanup/unlink students and assessments

        res.json({ message: "Classroom deleted" });
    } catch (err) {
        console.error("Error deleting classroom:", err);
        res.status(500).json({ error: "Failed to delete classroom" });
    }
});

export default router;
