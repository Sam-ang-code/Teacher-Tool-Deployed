import mongoose from "mongoose";

const teacherSchema = new mongoose.Schema({
  email: { type: String, unique: true, required: true },
  passwordHash: { type: String, required: true },
  name: String
});

export default mongoose.model("Teacher", teacherSchema);
