import mongoose from "mongoose";

const turnSchema = new mongoose.Schema(
  { role: { type: String, enum: ["user", "assistant"] }, content: String },
  { _id: false }
);

const questSchema = new mongoose.Schema(
  {
    chatId: { type: Number, required: true, unique: true },
    theme: String,
    step: { type: Number, default: 0 },
    turns: { type: [turnSchema], default: [] },
    choices: { type: [String], default: [] }, // oxirgi ko'rsatilgan tanlovlar
  },
  { timestamps: true }
);

export const Quest = mongoose.model("Quest", questSchema);
