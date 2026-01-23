// backend/models/Submission.js
import mongoose from "mongoose";

const AnswerSchema = new mongoose.Schema(
  {
    questionIndex: { type: Number, required: true },

    // Snapshot of the question at the time of marking (keeps history stable)
    prompt: { type: String },
    rubric: { type: String }, // legacy rubric text (from import)
    maxPoints: { type: Number },
    type: { type: String },

    // Student response (stored for audit + future improvement)
    answer: { type: String },

    // AI outputs
    aiScore: { type: Number }, // 0-100
    aiGrade: { type: String }, // e.g. "B+"
    aiFeedback: { type: String },

    // Points used for totals (AI default)
    awardedPoints: { type: Number }, // 0..maxPoints

    // ✅ NEW: richer rubric snapshot used during marking (preferred over legacy rubric)
    rubricSnapshot: {
      criteriaText: { type: String, default: "" },
      sampleAnswer: { type: String, default: "" },
      alsoAccept: { type: [String], default: [] },
      legacyRubric: { type: String, default: "" },
    },

    // ✅ NEW: AI confidence (0..1) for “needs review” flagging
    aiConfidence: { type: Number, min: 0, max: 1 },

    // ✅ NEW: teacher review + override (teacher wins over AI if present)
    teacherAwardedPoints: { type: Number }, // 0..maxPoints
    teacherFeedback: { type: String },
    teacherReviewedAt: { type: Date },

    // ✅ NEW: thumbs up/down + reason (for learning loop)
    teacherVote: { type: String, enum: ["up", "down"] },
    teacherReason: { type: String },
  },
  { _id: false }
);

const SubmissionSchema = new mongoose.Schema(
  {
    teacherId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Teacher",
      required: true,
      index: true,
    },

    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
      required: true,
      index: true,
    },

    assessment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Assessment",
      required: true,
      index: true,
    },

    // Array of per-question marking results
    answers: { type: [AnswerSchema], default: [] },

    // Totals (store for quick report generation)
    totalScore: { type: Number, default: 0 }, // sum of effective points
    totalMax: { type: Number, default: 0 },
    percentage: { type: Number, default: 0 },
  },
  { timestamps: true }
);

// Optional: prevent duplicate submissions per teacher/student/assessment
SubmissionSchema.index(
  { teacherId: 1, student: 1, assessment: 1 },
  { unique: true }
);

export default mongoose.model("Submission", SubmissionSchema);
