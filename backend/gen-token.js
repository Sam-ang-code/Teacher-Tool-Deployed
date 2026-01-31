import "dotenv/config";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";

// Generate a valid ObjectId for testing
const testId = new mongoose.Types.ObjectId();
const token = jwt.sign({ id: testId.toString() }, process.env.JWT_SECRET, { expiresIn: "1h" });
console.log(token);
