import express from "express";
import dns from "node:dns";
import mongoose from "mongoose";
import { config } from "./config.js";
import { bot } from "./bot.js";
dns.setServers(['8.8.8.8', '1.1.1.1']);
async function main() {
  await mongoose.connect(config.mongoUri);
  console.log("✅ MongoDB ulandi");

  // Express (ixtiyoriy): hosting uchun health-check
  const app = express();
  app.get("/", (_req, res) => res.json({ status: "ok", bot: "ai-chat-bot" }));
  app.listen(config.port, () => console.log(`🌐 Express: http://localhost:${config.port}`));

  await bot.telegram.setMyCommands([
    { command: "start", description: "Botni ishga tushirish" },
    { command: "help", description: "Barcha buyruqlar" },
    { command: "hazil", description: "Hazil aytish" },
    { command: "mem", description: "Matn asosida mem g'oyasi" },
    { command: "rasm", description: "Tavsif bo'yicha rasm yaratish" },
    { command: "prezentatsiya", description: "Mavzu bo'yicha PowerPoint taqdimot" },
    { command: "musiqa", description: "Janr bo'yicha musiqa" },
    { command: "kitob", description: "Janr bo'yicha kitob" },
    { command: "viktorina", description: "Viktorina savoli" },
    { command: "zakovat", description: "Mantiqiy savol" },
    { command: "kvest", description: "Matnli sarguzasht o'yini" },
    { command: "model", description: "AI modelini tanlash" },
    { command: "clear", description: "Suhbat tarixini tozalash" },
  ]);

  bot.launch().catch((err) => {
    console.error("Bot ishga tushmadi:", err.message);
    process.exit(1);
  });
  console.log("🤖 Bot ishga tushdi");

  const shutdown = async (signal) => {
    console.log(`${signal} qabul qilindi, to'xtatilmoqda...`);
    bot.stop(signal);
    await mongoose.disconnect();
    process.exit(0);
  };
  process.once("SIGINT", () => shutdown("SIGINT"));
  process.once("SIGTERM", () => shutdown("SIGTERM"));
}

main().catch((err) => {
  console.error("❌ Ishga tushirishda xatolik:", err);
  process.exit(1);
});
