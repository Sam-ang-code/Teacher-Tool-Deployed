// backend/models/Term.js
import mongoose from "mongoose";

const termSchema = new mongoose.Schema(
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
            required: true,
            index: true,
        },
        name: {
            type: String,
            required: true,
            trim: true,
        }, // e.g., "Term 1", "Semester 1", "Q1"
        startDate: { type: Date },
        endDate: { type: Date },
        order: { type: Number, default: 1 }, // For sorting: 1, 2, 3, 4
        isActive: { type: Boolean, default: false }, // Current term indicator
    },
    { timestamps: true }
);

// Compound index for efficient queries
termSchema.index({ teacherId: 1, classroomId: 1, order: 1 });

export default mongoose.model("Term", termSchema);
