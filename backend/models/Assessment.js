// backend/models/Assessment.js
import mongoose from "mongoose";

/**
 * Question types:
 * - "mcq"       → multiple choice (choices + correctChoiceIndex)
 * - "short"     → short free-text answer (AI-marked)
 * - "extended"  → long response / essay (AI-marked)
 */
const QuestionSchema = new mongoose.Schema(
  {
    // Canonical id used for ordering + mapping marking guides
    // e.g. "11a", "14d", "25", "25a(i)"
    number: { type: String, required: true },

    // Optional display label (if you want to show "11(a)" instead of "11a")
    label: { type: String, default: "" },

    sectionKey: { type: String, default: "" },
    choiceGroupKey: { type: String, default: "" },
    isChoiceOption: { type: Boolean, default: false },

    type: {
      type: String,
      enum: ["mcq", "short", "extended"],
      default: "short",
    },

    prompt: { type: String, required: true },

    rubric: { type: String, default: "" },
    maxPoints: { type: Number, default: 1 },

    markingGuide: {
      criteriaText: { type: String, default: "" },
      sampleAnswer: { type: String, default: "" },
      alsoAccept: { type: [String], default: [] },
    },

    choices: [{ type: String }],
    correctChoiceIndex: { type: Number },
  },
  { _id: true }
);


const ChoiceGroupSchema = new mongoose.Schema(
  {
    key: { type: String, required: true },           // e.g. "S1_PICK1"
    title: { type: String, default: "" },            // e.g. "Section I"
    requiredCount: { type: Number, default: 1 },     // usually 1
  },
  { _id: false }
);

const AssessmentSchema = new mongoose.Schema(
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
    termId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Term",
      index: true,
    },
    title: { type: String, required: true },
    subject: { type: String },
    date: { type: Date },

    // Folder path for file-explorer-like organization
    // Empty string = root, or path like "/Term 1/Week 2"
    folderPath: { type: String, trim: true, default: "" },

    // Glossary for EALD students (key terms with definitions)
    glossary: [
      {
        term: { type: String, trim: true },
        definition: { type: String, trim: true },
      },
    ],

    // NEW: rules for "choose one" etc
    choiceGroups: { type: [ChoiceGroupSchema], default: [] },

    questions: [QuestionSchema],

    termId: { type: mongoose.Schema.Types.ObjectId, ref: "Term" }, // Optional term link
    classroomId: { type: mongoose.Schema.Types.ObjectId, ref: "Classroom" }, // Optional classroom link

    // Soft delete fields
    deletedAt: { type: Date },
    expireAt: { type: Date }, // TTL index field
  },
  { timestamps: true }
);

// TTL index: automatically delete documents where 'expireAt' is set, after 0 seconds (instantly at that time)
AssessmentSchema.index({ expireAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model("Assessment", AssessmentSchema);
