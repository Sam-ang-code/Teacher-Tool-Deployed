// backend/models/Student.js
import mongoose from "mongoose";

const studentSchema = new mongoose.Schema(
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
      // Optional for backward compatibility, but UI will likely mandate it for new students
    },

    name: { type: String, required: true, trim: true },

    yearLevel: { type: String, required: true, trim: true },

    // School’s internal student number (preferred for records)
    studentId: { type: String, required: true, trim: true },

    // Optional NSW NESA number (usually assigned from Year 9)
    nesaNumber: { type: String, trim: true },

    // EALD/ESL Support
    isEALD: { type: Boolean, default: false },
    supportLevel: {
      type: String,
      enum: ["none", "mild", "moderate", "significant"],
      default: "none",
    },
    accommodations: {
      type: [String],
      default: [],
    }, // e.g. ["glossary", "extra-time", "simplified-language"]

    tags: { type: [String], default: [] }, // e.g. ["needs-support", "improving"]
  },
  { timestamps: true }
);

// Enforce uniqueness of studentId per teacher
studentSchema.index({ teacherId: 1, studentId: 1 }, { unique: true });

export default mongoose.model("Student", studentSchema);
