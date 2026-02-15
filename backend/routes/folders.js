// backend/routes/folders.js
import express from "express";
import Folder from "../models/Folder.js";
import Assessment from "../models/Assessment.js"; // Import Assessment for cascading soft delete
import { requireAuth } from "./middleware.js";

const router = express.Router();
router.use(requireAuth);

// Escape special regex characters in user-supplied strings
function escapeRegex(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * GET /folders?classroomId=xxx
 * Returns all folders for a classroom (excluding deleted)
 */
router.get("/", async (req, res) => {
    try {
        const query = { teacherId: req.teacherId, deletedAt: { $exists: false } };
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
 * GET /folders/trash
 * List deleted folders
 */
router.get("/trash", async (req, res) => {
    try {
        const query = { teacherId: req.teacherId, deletedAt: { $exists: true } };
        if (req.query.classroomId) {
            query.classroomId = req.query.classroomId;
        }
        const folders = await Folder.find(query).sort({ deletedAt: -1 });
        res.json(folders);
    } catch (err) {
        console.error("Error fetching trash:", err);
        res.status(500).json({ error: "Failed to fetch trash" });
    }
});

/**
 * POST /folders
 * Create a new folder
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
            if (existing.deletedAt) {
                // If it exists but is deleted, restore it? Or just error?
                // Better to error or handle restore separately, but for now simple check
                return res.status(409).json({ error: "Folder already exists (in trash?)" });
            }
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
 * PATCH /folders/:id
 * Rename or Move folder
 */
router.patch("/:id", async (req, res) => {
    try {
        const { path, name } = req.body;
        const folder = await Folder.findOne({ _id: req.params.id, teacherId: req.teacherId });

        if (!folder) return res.status(404).json({ error: "Folder not found" });

        const oldPath = folder.path;
        const oldName = folder.name;

        // If path or name changed
        if (path && path !== oldPath) {
            // Check collision
            const existing = await Folder.findOne({
                teacherId: req.teacherId,
                classroomId: folder.classroomId,
                path,
            });
            if (existing) return res.status(409).json({ error: "Folder already exists at destination" });

            // Update folder
            folder.path = path;
            folder.name = name || folder.name; // usually name updates with path
            await folder.save();

            // CASCADE UPDATE SUBFOLDERS
            // Regex to match anything starting with oldPath/
            const escapedOldPath = escapeRegex(oldPath);
            const subfolders = await Folder.find({
                teacherId: req.teacherId,
                classroomId: folder.classroomId,
                path: { $regex: `^${escapedOldPath}/` }
            });

            for (const sub of subfolders) {
                // Replace prefix
                const newSubPath = sub.path.replace(new RegExp(`^${escapedOldPath}`), path);
                sub.path = newSubPath;
                await sub.save();
            }

            // CASCADE UPDATE ASSESSMENTS
            const assessments = await Assessment.find({
                teacherId: req.teacherId,
                classroomId: folder.classroomId,
                folderPath: { $regex: `^${escapedOldPath}(/|$)` } // match oldPath or oldPath/child
            });

            for (const ass of assessments) {
                if (ass.folderPath === oldPath) {
                    ass.folderPath = path;
                } else if (ass.folderPath.startsWith(oldPath + "/")) {
                    ass.folderPath = ass.folderPath.replace(new RegExp(`^${escapedOldPath}`), path);
                }
                await ass.save();
            }
        } else if (name && name !== oldName) {
            // Only name change (shouldn't really happen without path change in our logic, but just in case)
            folder.name = name;
            await folder.save();
        }

        res.json(folder);
    } catch (err) {
        console.error("Error updating folder:", err);
        res.status(500).json({ error: "Failed to update folder" });
    }
});

/**
 * DELETE /folders/:id
 * Soft delete a folder AND its contents (assessments + subfolders)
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

        const expiry = new Date();
        expiry.setDate(expiry.getDate() + 5); // 5 days

        // 1. Soft delete the folder itself
        folder.deletedAt = new Date();
        folder.expireAt = expiry;
        await folder.save();

        // 2. Cascading soft delete for valid subfolders (DB folders)
        // Find folders that start with this folder's path
        await Folder.updateMany(
            {
                teacherId: req.teacherId,
                classroomId: folder.classroomId,
                path: { $regex: `^${escapeRegex(folder.path)}/` },
                deletedAt: { $exists: false }
            },
            {
                deletedAt: new Date(),
                expireAt: expiry
            }
        );

        // 3. Cascading soft delete for Assessments
        // Find assessments with matching folderPath
        await Assessment.updateMany(
            {
                teacherId: req.teacherId,
                classroomId: folder.classroomId,
                folderPath: { $regex: `^${escapeRegex(folder.path)}(/|$)` }, // Match exact path or subpaths
                deletedAt: { $exists: false }
            },
            {
                deletedAt: new Date(),
                expireAt: expiry
            }
        );

        res.json({ success: true });
    } catch (err) {
        console.error("Error deleting folder:", err);
        res.status(500).json({ error: "Failed to delete folder" });
    }
});
/**
 * POST /folders/restore/:id
 * Restore folder (and ideally contents)
 */
router.post("/restore/:id", async (req, res) => {
    try {
        const folder = await Folder.findOne({
            _id: req.params.id,
            teacherId: req.teacherId,
        });
        if (!folder) return res.status(404).json({ error: "Folder not found" });

        folder.deletedAt = undefined;
        folder.expireAt = undefined;
        await folder.save();

        // Restore contents? 
        // Logic: Restore ONLY items that matched the path and were deleted within a small window or just simplistic:
        // Actually deep restore is complex. For now, let's just restore the folder definition.
        // User can manually restore items from "Trash" view if needed, 
        // OR we can try to restore items that share the same deletedAt time? (Too fragile)
        // Let's just restore the Folder structure.
        // Wait, if assessments are deleted they won't show up even if folder is restored.
        // So we should probably "restore contents" too.

        // Restore assessments at this path
        await Assessment.updateMany(
            {
                teacherId: req.teacherId,
                classroomId: folder.classroomId,
                folderPath: { $regex: `^${escapeRegex(folder.path)}(/|$)` },
                // Only restore if they are currently deleted? Yes.
                deletedAt: { $exists: true }
                // Potential issue: This might restore items deleted individually BEFORE the folder delete.
                // But simplified logic is acceptable for MVP.
            },
            {
                $unset: { deletedAt: "", expireAt: "" }
            }
        );

        // Restore subfolders
        await Folder.updateMany(
            {
                teacherId: req.teacherId,
                classroomId: folder.classroomId,
                path: { $regex: `^${escapeRegex(folder.path)}/` },
                deletedAt: { $exists: true }
            },
            {
                $unset: { deletedAt: "", expireAt: "" }
            }
        );

        res.json({ success: true });
    } catch (err) {
        console.error("Error restoring folder:", err);
        res.status(500).json({ error: "Failed to restore folder" });
    }
});

export default router;
