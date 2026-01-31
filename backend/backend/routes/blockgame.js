import express from "express";
import BlockScore from "../models/BlockScore.js";

const router = express.Router();

// Basic input hardening
function cleanName(name) {
  if (typeof name !== "string") return "Anonymous";
  const trimmed = name.trim().slice(0, 24);
  if (!trimmed) return "Anonymous";
  // Allow letters/numbers/basic punctuation; replace everything else.
  return trimmed.replace(/[^a-zA-Z0-9 _\-\.]/g, "");
}

// GET /api/blockgame/leaderboard?limit=20
router.get("/leaderboard", async (req, res) => {
  try {
    const limitRaw = Number(req.query.limit);
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 100) : 20;

    const rows = await BlockScore.find({})
      .sort({ score: -1, createdAt: -1 })
      .limit(limit)
      .lean();

    res.json(
      rows.map((r) => ({
        id: r._id,
        name: r.name,
        score: r.score,
        createdAt: r.createdAt,
      }))
    );
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Failed to load leaderboard" });
  }
});

// POST /api/blockgame/score
// Body: { name?: string, score: number }
router.post("/score", async (req, res) => {
  try {
    const score = Number(req.body?.score);
    if (!Number.isFinite(score) || score < 0) {
      return res.status(400).json({ error: "Invalid score" });
    }

    // Simple sanity cap to prevent obvious spam (adjust later if needed)
    if (score > 10_000_000) {
      return res.status(400).json({ error: "Score too large" });
    }

    const name = cleanName(req.body?.name);
    const doc = await BlockScore.create({ name, score });

    res.status(201).json({ id: doc._id, name: doc.name, score: doc.score, createdAt: doc.createdAt });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Failed to save score" });
  }
});

export default router;
