import mongoose from "mongoose";

const messageSchema = new mongoose.Schema(
  {
    chatId: { type: Number, required: true, index: true },
    username: { type: String },
    role: { type: String, enum: ["user", "assistant"], required: true },
    content: { type: String, required: true },
  },
  { timestamps: true }
);

messageSchema.index({ chatId: 1, createdAt: -1 });

export const Message = mongoose.model("Message", messageSchema);
