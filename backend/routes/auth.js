import express from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import Teacher from "../models/Teacher.js";
import logger, { securityEvent } from "../utils/logger.js";

const router = express.Router();

router.post("/signup", async (req, res) => {
  try {
    const { email, password, name } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: "Email and password are required" });
    }

    if (password.length < 8) {
      return res.status(400).json({ error: "Password must be at least 8 characters" });
    }

    const existing = await Teacher.findOne({ email });
    if (existing) return res.status(400).json({ error: "Email already used" });

    const passwordHash = await bcrypt.hash(password, 10);
    const teacher = await Teacher.create({ email, passwordHash, name });

    res.json({ id: teacher._id });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Signup failed" });
  }
});

router.post("/login", async (req, res) => {
  try {
    const { email, password } = req.body;
    const teacher = await Teacher.findOne({ email });
    if (!teacher) {
      securityEvent("LOGIN_FAILED", { email, reason: "unknown_email", ip: req.ip });
      return res.status(401).json({ error: "Invalid credentials" });
    }

    const ok = await bcrypt.compare(password, teacher.passwordHash);
    if (!ok) {
      securityEvent("LOGIN_FAILED", { email, reason: "wrong_password", ip: req.ip });
      return res.status(401).json({ error: "Invalid credentials" });
    }

    const token = jwt.sign({ id: teacher._id }, process.env.JWT_SECRET, { expiresIn: "7d" });
    logger.info({ email, teacherId: teacher._id.toString() }, "Login successful");
    res.json({ token, name: teacher.name });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Login failed" });
  }
});

export default router;
