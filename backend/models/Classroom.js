import mongoose from "mongoose";

const classroomsSchema = new mongoose.Schema(
  {
    teacherId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Teacher",
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      trim: true,
    },
    // Term organization settings
    termStructure: {
      type: String,
      enum: ["terms", "semesters", "custom"],
      default: "terms",
    },
    termsPerYear: { type: Number, default: 4 }, // 4 for terms, 2 for semesters
  },
  { timestamps: true }
);

// Optimize looking up classrooms by teacher
classroomsSchema.index({ teacherId: 1, name: 1 }, { unique: true });

export default mongoose.model("Classroom", classroomsSchema);
