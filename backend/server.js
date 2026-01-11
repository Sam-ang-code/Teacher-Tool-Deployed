// backend/server.js
import express from "express";
import mongoose from "mongoose";
import cors from "cors";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";

dotenv.config();

const app = express();

// Middleware
app.use(cors());
app.use(express.json());

// Mongo (Atlas)
if (!process.env.MONGO_URI) {
  throw new Error("MONGO_URI is not set");
}

mongoose
  .connect(process.env.MONGO_URI)
  .then(() => console.log("Mongo connected"))
  .catch((err) => {
    console.error("Mongo connection error", err);
    process.exit(1);
  });

// Routes
import authRoutes from "./routes/auth.js";
import studentRoutes from "./routes/students.js";
import noteRoutes from "./routes/notes.js";
import markingRoutes from "./routes/marking.js";
import reportRoutes from "./routes/reports.js";
import assessmentRoutes from "./routes/assessments.js";
import submissionsRouter from "./routes/submissions.js";
import blockGameRoutes from "./routes/blockgame.js";
import classroomRoutes from "./routes/classrooms.js";

// ✅ API prefix (makes frontend BASE="/api" work in production)
app.use("/api/auth", authRoutes);
app.use("/api/students", studentRoutes);
app.use("/api/notes", noteRoutes);
app.use("/api/marking", markingRoutes);
app.use("/api/reports", reportRoutes);
app.use("/api/assessments", assessmentRoutes);
app.use("/api/submissions", submissionsRouter);
app.use("/api/blockgame", blockGameRoutes);
app.use("/api/classrooms", classroomRoutes);

// Serve frontend (React build)
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

app.use(express.static(path.join(__dirname, "../frontend/dist")));
app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "../frontend/dist/index.html"));
});

// Start
const PORT = process.env.PORT || 8080;
app.listen(PORT, "0.0.0.0", () => console.log(`Backend on ${PORT}`));
