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
    tier: String, // "pro" | "premium"
    planExpiresAt: Date,
    usage: { // bugungi ishlatilgan limitlar
      date: String,
      chat: Number, image: Number, presentation: Number,
      link: Number, meme: Number, quiz: Number, quest: Number,
    },
  },
  { timestamps: true }
);

export const User = mongoose.model("User", userSchema);
