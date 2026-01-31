import mongoose from "mongoose";

const noteSchema = new mongoose.Schema({
  teacherId: { type: mongoose.Schema.Types.ObjectId, ref: "Teacher", required: true },
  studentId: { type: mongoose.Schema.Types.ObjectId, ref: "Student", required: true },
  content: { type: String, required: true },
  source: { type: String, enum: ["typed", "voice"], default: "typed" },
  category: { type: String, enum: ["behaviour", "academic", "work-habit"], default: "academic" },
  sentiment: { type: String, enum: ["positive", "issue", "neutral"], default: "neutral" },
  createdAt: { type: Date, default: Date.now }
});

export default mongoose.model("Note", noteSchema);
