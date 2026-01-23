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
    // e.g. "1(a)", "2(f)", "3"
    label: { type: String, default: "" },

    // Which section this belongs to: "I", "II", "III" (or any string)
    sectionKey: { type: String, default: "" },

    // If this question is part of a "choose one" group, store the group key
    // e.g. "S1_PICK1", "S2_PICK1"
    choiceGroupKey: { type: String, default: "" },

    // True if it's one of multiple options in a choice group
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
    title: { type: String, required: true },
    subject: { type: String },
    date: { type: Date },

    // NEW: rules for "choose one" etc
    choiceGroups: { type: [ChoiceGroupSchema], default: [] },

    questions: [QuestionSchema],
  },
  { timestamps: true }
);

export default mongoose.model("Assessment", AssessmentSchema);
