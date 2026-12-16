import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    chatId: { type: Number, required: true, unique: true },
    provider: { type: String, enum: ["gemini", "gemini2", "openai"] },
    username: String,
    firstName: String,
    lastSeenAt: Date,
    requestCount: { type: Number, default: 0 },
    banned: { type: Boolean, default: false },
    blocked: { type: Boolean, default: false }, // foydalanuvchi botni bloklagan
    planId: String,
    planExpiresAt: Date,
    dailyLimit: { type: Number, default: 0 }, // obuna bo'yicha kunlik rasm limiti
    imageUsage: { date: String, count: { type: Number, default: 0 } },
  },
  { timestamps: true }
);

export const User = mongoose.model("User", userSchema);
