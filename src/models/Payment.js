import mongoose from "mongoose";

const paymentSchema = new mongoose.Schema(
  {
    userId: { type: Number, required: true, index: true },
    planId: String,
    stars: Number,
    chargeId: { type: String, required: true, unique: true }, // Telegram to'lov ID (qaytarish uchun kerak)
    expiresAt: Date,
    refunded: { type: Boolean, default: false },
  },
  { timestamps: true }
);

export const Payment = mongoose.model("Payment", paymentSchema);