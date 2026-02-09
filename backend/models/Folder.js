// backend/models/Folder.js
import mongoose from "mongoose";

/**
 * Folder model for persistent folder storage.
 * Folders are stored separately from assessments so they can exist empty.
 */
const FolderSchema = new mongoose.Schema(
    {
        teacherId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Teacher",
            required: true,
            index: true,
        },
        classroomId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Classroom",
            index: true,
        },
        // Full path like "Term 1" or "Term 1/Week 2"
        path: {
            type: String,
            required: true,
            trim: true,
        },
        // Display name (last segment of path)
        name: {
            type: String,
            required: true,
            trim: true,
        },
    },
    { timestamps: true }
);

// Compound index for efficient queries
FolderSchema.index({ teacherId: 1, classroomId: 1, path: 1 }, { unique: true });

export default mongoose.model("Folder", FolderSchema);
