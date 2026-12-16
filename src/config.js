import "dotenv/config";

const env = process.env;

for (const key of ["BOT_TOKEN", "MONGODB_URI"]) {
  if (!env[key]) {
    console.error(`❌ .env faylida ${key} topilmadi. .env.example dan nusxa oling.`);
    process.exit(1);
  }
}

// Qaysi AI lar ishlatish mumkin (kaliti borlari)
const availableProviders = [];
if (env.GEMINI_API_KEY) availableProviders.push("gemini");
if (env.GEMINI_API_KEY && env.GEMINI_MODEL_2) availableProviders.push("gemini2");
if (env.OPENAI_API_KEY) availableProviders.push("openai");

if (availableProviders.length === 0) {
  console.error("❌ .env faylida GEMINI_API_KEY yoki OPENAI_API_KEY dan kamida bittasi kerak.");
  process.exit(1);
}

const preferred = (env.AI_PROVIDER || "").toLowerCase();

export const config = {
  botToken: env.BOT_TOKEN,
  mongoUri: env.MONGODB_URI,
  geminiKey: env.GEMINI_API_KEY,
  geminiModel: env.GEMINI_MODEL || "gemini-3.8-flash",
  geminiModel2: env.GEMINI_MODEL_2,
  cloudflareAccountId: env.CLOUDFLARE_ACCOUNT_ID,
  cloudflareToken: env.CLOUDFLARE_API_TOKEN,
  imageEnabled: Boolean(env.CLOUDFLARE_ACCOUNT_ID && env.CLOUDFLARE_API_TOKEN),
  openaiKey: env.OPENAI_API_KEY,
  openaiModel: env.OPENAI_MODEL || "gpt-4o-mini",
  availableProviders,
  defaultProvider: availableProviders.includes(preferred) ? preferred : availableProviders[0],
  historyLimit: Number(env.HISTORY_LIMIT) || 10,
  port: Number(env.PORT) || 3000,
    timezone: env.TIMEZONE || "Asia/Tashkent",
  freeDailyImages: env.FREE_DAILY_IMAGES ? Number(env.FREE_DAILY_IMAGES) : 1,
  supportContact: env.SUPPORT_CONTACT,
  // Narxlar Telegram Stars da. Xohlagancha o'zgartiring yoki qo'shing.
  plans: [
    { id: "day", title: "Kunlik", stars: 3, days: 1, dailyImages: 3 },
    { id: "week", title: "Haftalik", stars: 15, days: 7, dailyImages: 3 },
    { id: "month", title: "Oylik", stars: 50, days: 30, dailyImages: 5 },
  ],
    adminIds: (env.ADMIN_IDS || "")
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n > 0),
  systemPrompt:
    "Siz foydalanuvchi bilan aqlli va samimiy suhbat qiladigan yordamchi AI botsiz. " +
    "Foydalanuvchi qaysi tilda yozsa, o'sha tilda javob bering (asosan o'zbek tilida). " +
    "Javoblaringiz aniq, qisqa va tushunarli bo'lsin.",
};

export const PROVIDER_LABELS = {
  gemini: `✨ ${config.geminiModel}`,
  gemini2: `⚡ ${config.geminiModel2}`,
  openai: `🧠 OpenAI (${config.openaiModel})`,
};
