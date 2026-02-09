// backend/server.js
console.log("🚀 Starting server initialization...");

import express from "express";
import mongoose from "mongoose";
import cors from "cors";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";

console.log("✅ Core modules imported");

//Import routes
import authRoutes from "./routes/auth.js";
console.log("✅ authRoutes imported");

import studentRoutes from "./routes/students.js";
console.log("✅ studentRoutes imported");

import noteRoutes from "./routes/notes.js";
console.log("✅ noteRoutes imported");

import markingRoutes from "./routes/marking.js";
console.log("✅ markingRoutes imported");

import reportRoutes from "./routes/reports.js";
console.log("✅ reportRoutes imported");

import assessmentRoutes from "./routes/assessments.js";
console.log("✅ assessmentRoutes imported");

import submissionsRouter from "./routes/submissions.js";
console.log("✅ submissionsRouter imported");

import blockGameRoutes from "./routes/blockgame.js";
console.log("✅ blockGameRoutes imported");

import classroomRoutes from "./routes/classrooms.js";
console.log("✅ classroomRoutes imported");

import analyticsRoutes from "./routes/analytics.js";
console.log("✅ analyticsRoutes imported");

import termsRoutes from "./routes/terms.js";
console.log("✅ termsRoutes imported");

import foldersRoutes from "./routes/folders.js";
console.log("✅ foldersRoutes imported");

console.log("✅ All routes imported successfully");

dotenv.config();
console.log("✅ dotenv configured");

const app = express();
let mongoConnected = false;

// Middleware
app.use(cors());
app.use(express.json());
console.log("✅ Middleware configured");

// Health check endpoint for Cloud Run
app.get("/health", (req, res) => {
  res.status(200).json({
    status: "ok",
    mongoConnected,
    timestamp: new Date().toISOString()
  });
});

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
app.use("/api/analytics", analyticsRoutes);
app.use("/api/terms", termsRoutes);
app.use("/api/folders", foldersRoutes);
console.log("✅ Routes registered");

// Serve frontend (React build)
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

app.use(express.static(path.join(__dirname, "../frontend/dist")));
app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "../frontend/dist/index.html"));
});
console.log("✅ Static file serving configured");

// Start HTTP server FIRST (required for Cloud Run health checks)
const PORT = process.env.PORT || 8080;
console.log(`🔊 Attempting to listen on port ${PORT}...`);

const server = app.listen(PORT, "0.0.0.0", () => {
  console.log(`✅ ✅ ✅ Server listening on port ${PORT} ✅ ✅ ✅`);
  console.log(`⏳ Connecting to MongoDB...`);

  // Connect to MongoDB AFTER server is listening
  if (!process.env.MONGO_URI) {
    console.error("❌ MONGO_URI is not set");
    return;
  }

  mongoose
    .connect(process.env.MONGO_URI)
    .then(() => {
      mongoConnected = true;
      console.log("✅ MongoDB connected");
    })
    .catch((err) => {
      console.error("❌ MongoDB connection error:", err.message);
      // Don't exit - let the server continue running for health checks
    });
});

// Handle graceful shutdown
process.on("SIGTERM", async () => {
  console.log("SIGTERM signal received: closing HTTP server");
  server.close(async () => {
    console.log("HTTP server closed");
    try {
      await mongoose.connection.close();
      console.log("MongoDB connection closed");
    } catch (err) {
      console.error("Error closing MongoDB:", err);
    }
    process.exit(0);
  });
});

// Catch any unhandled errors
process.on('uncaughtException', (err) => {
  console.error('❌ UNCAUGHT EXCEPTION:', err);
  console.error(err.stack);
  process.exit(1);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('❌ UNHANDLED REJECTION at:', promise, 'reason:', reason);
  process.exit(1);
});

console.log("✅ Server script finished executing");
