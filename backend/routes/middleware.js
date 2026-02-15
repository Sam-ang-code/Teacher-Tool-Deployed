import jwt from "jsonwebtoken";
import { securityEvent } from "../utils/logger.js";

export function requireAuth(req, res, next) {
  const header = req.headers.authorization; // e.g. "Bearer <token>"
  if (!header) {
    securityEvent("AUTH_NO_TOKEN", { path: req.path, ip: req.ip });
    return res.status(401).json({ error: "No token provided" });
  }

  const token = header.split(" ")[1];

  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    req.teacherId = payload.id;
    next();
  } catch (err) {
    securityEvent("AUTH_INVALID_TOKEN", { path: req.path, ip: req.ip, reason: err.message });
    return res.status(401).json({ error: "Invalid or expired token" });
  }
}
