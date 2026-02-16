import mongoose from "mongoose";
import crypto from "crypto";

const refreshTokenSchema = new mongoose.Schema({
    token: { type: String, required: true, unique: true, index: true },
    teacherId: { type: mongoose.Schema.Types.ObjectId, ref: "Teacher", required: true, index: true },
    expiresAt: { type: Date, required: true },
    revoked: { type: Boolean, default: false },
    createdAt: { type: Date, default: Date.now },
});

// Auto-delete expired tokens (MongoDB TTL index)
refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

/**
 * Generate a cryptographically secure refresh token
 */
refreshTokenSchema.statics.createToken = async function (teacherId, daysValid = 30) {
    const token = crypto.randomBytes(40).toString("hex");
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + daysValid);

    await this.create({ token, teacherId, expiresAt });
    return { token, expiresAt };
};

/**
 * Verify and return a valid (non-expired, non-revoked) refresh token
 */
refreshTokenSchema.statics.verifyToken = async function (token) {
    const doc = await this.findOne({ token, revoked: false });
    if (!doc) return null;
    if (doc.expiresAt < new Date()) {
        await doc.deleteOne();
        return null;
    }
    return doc;
};

/**
 * Revoke a specific refresh token (logout)
 */
refreshTokenSchema.statics.revokeToken = async function (token) {
    return this.updateOne({ token }, { revoked: true });
};

/**
 * Revoke ALL refresh tokens for a teacher (logout everywhere)
 */
refreshTokenSchema.statics.revokeAllForTeacher = async function (teacherId) {
    return this.updateMany({ teacherId, revoked: false }, { revoked: true });
};

export default mongoose.model("RefreshToken", refreshTokenSchema);
