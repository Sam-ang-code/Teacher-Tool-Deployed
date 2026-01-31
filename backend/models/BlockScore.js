import mongoose from "mongoose";

const BlockScoreSchema = new mongoose.Schema(
  {
    name: { type: String, default: "Anonymous", trim: true, maxlength: 24 },
    score: { type: Number, required: true, min: 0 },
  },
  { timestamps: true }
);

// Helpful index for leaderboard queries
BlockScoreSchema.index({ score: -1, createdAt: -1 });

export default mongoose.model("BlockScore", BlockScoreSchema);
