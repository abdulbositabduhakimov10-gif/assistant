import { User } from "../models/User.js";
import { config } from "../config.js";
import { getAccess } from "../billing.js";

// Tarifga ruxsat etilgan AI modellar va foydalanuvchi tanlagan model
export async function getProviderChoice(chatId) {
  const access = await getAccess(chatId);
  let allowed = config.availableProviders.filter((p) => access.tier.models.includes(p));
  if (allowed.length === 0) allowed = config.availableProviders; // sozlama xatosi botni to'xtatmasin
  const saved = access.user?.provider;
  const preferred = allowed.includes(saved)
    ? saved
    : allowed.includes(config.defaultProvider) ? config.defaultProvider : allowed[0];
  return { preferred, allowed, access };
}

export async function setProvider(chatId, provider) {
  await User.updateOne({ chatId }, { $set: { provider } }, { upsert: true });
}