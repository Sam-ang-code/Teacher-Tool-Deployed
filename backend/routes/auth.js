import express from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import Teacher from "../models/Teacher.js";
import RefreshToken from "../models/RefreshToken.js";
import { requireAuth } from "./middleware.js";
import logger, { securityEvent } from "../utils/logger.js";

const router = express.Router();

// ── Helpers ──────────────────────────────────────────────────────────

const ACCESS_TOKEN_EXPIRY = "2h";
const REFRESH_TOKEN_DAYS = 30;
const MAX_FAILED_ATTEMPTS = 10;
const LOCKOUT_MINUTES = 15;

// In-memory failed login tracker (resets on server restart — fine for Cloud Run)
const failedAttempts = new Map(); // email → { count, lockedUntil }

function checkLockout(email) {
  const record = failedAttempts.get(email);
  if (!record) return false;
  if (record.lockedUntil && record.lockedUntil > Date.now()) {
    return true; // Still locked
  }
  if (record.lockedUntil && record.lockedUntil <= Date.now()) {
    failedAttempts.delete(email); // Lockout expired, reset
    return false;
  }
  return false;
}

function recordFailedAttempt(email) {
  const record = failedAttempts.get(email) || { count: 0, lockedUntil: null };
  record.count += 1;
  if (record.count >= MAX_FAILED_ATTEMPTS) {
    record.lockedUntil = Date.now() + LOCKOUT_MINUTES * 60 * 1000;
    securityEvent("ACCOUNT_LOCKED", { email, minutes: LOCKOUT_MINUTES });
  }
  failedAttempts.set(email, record);
}

function clearFailedAttempts(email) {
  failedAttempts.delete(email);
}

function generateAccessToken(teacherId) {
  return jwt.sign({ id: teacherId }, process.env.JWT_SECRET, {
    expiresIn: ACCESS_TOKEN_EXPIRY,
  });
}

// ── Signup ────────────────────────────────────────────────────────────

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

    // Auto-login after signup: issue tokens
    const accessToken = generateAccessToken(teacher._id);
    const refresh = await RefreshToken.createToken(teacher._id, REFRESH_TOKEN_DAYS);

    logger.info({ email, teacherId: teacher._id.toString() }, "Signup successful");
    res.json({
      token: accessToken,
      refreshToken: refresh.token,
      name: teacher.name,
      id: teacher._id,
    });
  } catch (err) {
    logger.error(err, "Signup failed");
    res.status(500).json({ error: "Signup failed" });
  }
});

// ── Login ─────────────────────────────────────────────────────────────

router.post("/login", async (req, res) => {
  try {
    const { email, password } = req.body;

    // Check account lockout
    if (checkLockout(email)) {
      securityEvent("LOGIN_BLOCKED_LOCKOUT", { email, ip: req.ip });
      return res.status(429).json({
        error: `Account temporarily locked. Try again in ${LOCKOUT_MINUTES} minutes.`,
      });
    }

    const teacher = await Teacher.findOne({ email });
    if (!teacher) {
      recordFailedAttempt(email);
      securityEvent("LOGIN_FAILED", { email, reason: "unknown_email", ip: req.ip });
      return res.status(401).json({ error: "Invalid credentials" });
    }

    const ok = await bcrypt.compare(password, teacher.passwordHash);
    if (!ok) {
      recordFailedAttempt(email);
      securityEvent("LOGIN_FAILED", { email, reason: "wrong_password", ip: req.ip });
      return res.status(401).json({ error: "Invalid credentials" });
    }

    // Success — clear failed attempts and issue tokens
    clearFailedAttempts(email);

    const accessToken = generateAccessToken(teacher._id);
    const refresh = await RefreshToken.createToken(teacher._id, REFRESH_TOKEN_DAYS);

    logger.info({ email, teacherId: teacher._id.toString() }, "Login successful");
    res.json({
      token: accessToken,
      refreshToken: refresh.token,
      name: teacher.name,
    });
  } catch (err) {
    logger.error(err, "Login failed");
    res.status(500).json({ error: "Login failed" });
  }
});

// ── Refresh Token ─────────────────────────────────────────────────────

router.post("/refresh", async (req, res) => {
  try {
    const { refreshToken } = req.body;
    if (!refreshToken) {
      return res.status(400).json({ error: "Refresh token required" });
    }

    const tokenDoc = await RefreshToken.verifyToken(refreshToken);
    if (!tokenDoc) {
      securityEvent("REFRESH_FAILED", { reason: "invalid_or_expired", ip: req.ip });
      return res.status(401).json({ error: "Invalid or expired refresh token" });
    }

    // Issue a new access token
    const accessToken = generateAccessToken(tokenDoc.teacherId);

    // Optional: rotate refresh token for extra security
    // (revoke old one, issue new one)
    await RefreshToken.revokeToken(refreshToken);
    const newRefresh = await RefreshToken.createToken(tokenDoc.teacherId, REFRESH_TOKEN_DAYS);

    res.json({
      token: accessToken,
      refreshToken: newRefresh.token,
    });
  } catch (err) {
    logger.error(err, "Token refresh failed");
    res.status(500).json({ error: "Token refresh failed" });
  }
});

// ── Logout (revoke refresh token) ─────────────────────────────────────

router.post("/logout", async (req, res) => {
  try {
    const { refreshToken } = req.body;
    if (refreshToken) {
      await RefreshToken.revokeToken(refreshToken);
    }
    res.json({ ok: true });
  } catch (err) {
    logger.error(err, "Logout failed");
    res.status(500).json({ error: "Logout failed" });
  }
});

// ── Logout everywhere (revoke ALL tokens, requires auth) ───────────────

router.post("/logout-all", requireAuth, async (req, res) => {
  try {
    await RefreshToken.revokeAllForTeacher(req.teacherId);
    securityEvent("LOGOUT_ALL", { teacherId: req.teacherId, ip: req.ip });
    res.json({ ok: true });
  } catch (err) {
    logger.error(err, "Logout-all failed");
    res.status(500).json({ error: "Logout failed" });
  }
});

export default router;
