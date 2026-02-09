// backend/routes/terms.js
import express from "express";
import Term from "../models/Term.js";
import Classroom from "../models/Classroom.js";
import { requireAuth } from "./middleware.js";

const router = express.Router();
router.use(requireAuth);

/**
 * GET /terms
 * Query: classroomId (required)
 * Returns all terms for the classroom, sorted by order
 */
router.get("/", async (req, res) => {
    try {
        const { classroomId } = req.query;

        if (!classroomId) {
            return res.status(400).json({ error: "classroomId is required" });
        }

        const terms = await Term.find({
            teacherId: req.teacherId,
            classroomId,
        })
            .sort({ order: 1 })
            .lean();

        res.json(terms);
    } catch (err) {
        console.error("Error fetching terms:", err);
        res.status(500).json({ error: "Failed to fetch terms" });
    }
});

/**
 * POST /terms
 * Create a new term
 */
router.post("/", async (req, res) => {
    try {
        const { classroomId, name, startDate, endDate, order, isActive } = req.body;

        if (!classroomId || !name) {
            return res.status(400).json({ error: "classroomId and name are required" });
        }

        // Verify classroom ownership
        const classroom = await Classroom.findOne({
            _id: classroomId,
            teacherId: req.teacherId,
        });

        if (!classroom) {
            return res.status(404).json({ error: "Classroom not found" });
        }

        // If setting this term as active, deactivate others
        if (isActive) {
            await Term.updateMany(
                { teacherId: req.teacherId, classroomId },
                { isActive: false }
            );
        }

        const term = await Term.create({
            teacherId: req.teacherId,
            classroomId,
            name: name.trim(),
            startDate: startDate ? new Date(startDate) : undefined,
            endDate: endDate ? new Date(endDate) : undefined,
            order: order || 1,
            isActive: isActive || false,
        });

        res.status(201).json(term);
    } catch (err) {
        console.error("Error creating term:", err);
        res.status(500).json({ error: "Failed to create term" });
    }
});

/**
 * PATCH /terms/:id
 * Update a term
 */
router.patch("/:id", async (req, res) => {
    try {
        const { name, startDate, endDate, order, isActive } = req.body;

        const term = await Term.findOne({
            _id: req.params.id,
            teacherId: req.teacherId,
        });

        if (!term) {
            return res.status(404).json({ error: "Term not found" });
        }

        // If setting this term as active, deactivate others
        if (isActive && !term.isActive) {
            await Term.updateMany(
                { teacherId: req.teacherId, classroomId: term.classroomId, _id: { $ne: term._id } },
                { isActive: false }
            );
        }

        if (name !== undefined) term.name = name.trim();
        if (startDate !== undefined) term.startDate = startDate ? new Date(startDate) : null;
        if (endDate !== undefined) term.endDate = endDate ? new Date(endDate) : null;
        if (order !== undefined) term.order = order;
        if (isActive !== undefined) term.isActive = isActive;

        await term.save();
        res.json(term);
    } catch (err) {
        console.error("Error updating term:", err);
        res.status(500).json({ error: "Failed to update term" });
    }
});

/**
 * DELETE /terms/:id
 */
router.delete("/:id", async (req, res) => {
    try {
        const term = await Term.findOneAndDelete({
            _id: req.params.id,
            teacherId: req.teacherId,
        });

        if (!term) {
            return res.status(404).json({ error: "Term not found" });
        }

        res.json({ message: "Term deleted" });
    } catch (err) {
        console.error("Error deleting term:", err);
        res.status(500).json({ error: "Failed to delete term" });
    }
});

/**
 * POST /terms/setup-defaults
 * Auto-create default terms for a classroom based on its termStructure
 */
router.post("/setup-defaults", async (req, res) => {
    try {
        const { classroomId } = req.body;

        if (!classroomId) {
            return res.status(400).json({ error: "classroomId is required" });
        }

        const classroom = await Classroom.findOne({
            _id: classroomId,
            teacherId: req.teacherId,
        });

        if (!classroom) {
            return res.status(404).json({ error: "Classroom not found" });
        }

        // Check if terms already exist
        const existingTerms = await Term.countDocuments({
            teacherId: req.teacherId,
            classroomId,
        });

        if (existingTerms > 0) {
            return res.status(400).json({ error: "Terms already exist for this classroom" });
        }

        // Create default terms based on structure
        const count = classroom.termsPerYear || 4;
        const termLabel = classroom.termStructure === "semesters" ? "Semester" : "Term";

        const terms = [];
        for (let i = 1; i <= count; i++) {
            terms.push({
                teacherId: req.teacherId,
                classroomId,
                name: `${termLabel} ${i}`,
                order: i,
                isActive: i === 1, // First term is active by default
            });
        }

        const created = await Term.insertMany(terms);
        res.status(201).json(created);
    } catch (err) {
        console.error("Error setting up default terms:", err);
        res.status(500).json({ error: "Failed to setup default terms" });
    }
});

export default router;
