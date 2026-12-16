import { config } from "../config.js";
import { askGemini } from "../providers/gemini.js";
import { askOpenAI } from "../providers/openai.js";

const providers = {
  gemini: (h, o) => askGemini(h, config.geminiModel, o),
  gemini2: (h, o) => askGemini(h, config.geminiModel2, o),
  openai: (h, o) => askOpenAI(h, o),
};

/**
 * Avval tanlangan AI dan so'raydi. U ishlamasa (limit, balans tugagan va h.k.),
 * boshqa mavjud AI ga o'tadi.
 * options: { system, json, temperature }
 * Qaytaradi: { text, provider }
 */
export async function askAI(history, preferred, options = {}) {
    // options.allowed: shu foydalanuvchi tarifida ruxsat etilgan modellar (zaxira ham shulardan tanlanadi)
  const pool = options.allowed?.length ? options.allowed : config.availableProviders;
  const order = [preferred, ...pool.filter((p) => p !== preferred)].filter((p) => pool.includes(p));

  let lastError;
  for (const name of order) {
    try {
      const text = await providers[name](history, options);
      return { text, provider: name };
    } catch (err) {
      console.error(`${name} xatosi:`, err?.message || err);
      lastError = err;
    }
  }
  throw lastError;
}
