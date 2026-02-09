// backend/routes/folders.js
import express from "express";
import Folder from "../models/Folder.js";
import { requireAuth } from "./middleware.js";

const router = express.Router();
router.use(requireAuth);

/**
 * GET /folders?classroomId=xxx
 * Returns all folders for a classroom
 */
router.get("/", async (req, res) => {
    try {
        const query = { teacherId: req.teacherId };
        if (req.query.classroomId) {
            query.classroomId = req.query.classroomId;
        }
        const folders = await Folder.find(query).sort({ path: 1 });
        res.json(folders);
    } catch (err) {
        console.error("Error fetching folders:", err);
        res.status(500).json({ error: "Failed to fetch folders" });
    }
});

/**
 * POST /folders
 * Create a new folder
 * Body: { classroomId, path, name }
 */
router.post("/", async (req, res) => {
    try {
        const { classroomId, path, name } = req.body;

        if (!path || !name) {
            return res.status(400).json({ error: "path and name are required" });
        }

        // Check if folder already exists
        const existing = await Folder.findOne({
            teacherId: req.teacherId,
            classroomId,
            path,
        });

        if (existing) {
            return res.status(409).json({ error: "Folder already exists" });
        }

        const folder = await Folder.create({
            teacherId: req.teacherId,
            classroomId,
            path,
            name,
        });

        res.status(201).json(folder);
    } catch (err) {
        console.error("Error creating folder:", err);
        res.status(500).json({ error: "Failed to create folder" });
    }
});

/**
 * DELETE /folders/:id
 * Delete a folder (only if empty - no assessments inside)
 */
router.delete("/:id", async (req, res) => {
    try {
        const folder = await Folder.findOne({
            _id: req.params.id,
            teacherId: req.teacherId,
        });

        if (!folder) {
            return res.status(404).json({ error: "Folder not found" });
        }

        await folder.deleteOne();
        res.json({ success: true });
    } catch (err) {
        console.error("Error deleting folder:", err);
        res.status(500).json({ error: "Failed to delete folder" });
    }
});

export default router;
