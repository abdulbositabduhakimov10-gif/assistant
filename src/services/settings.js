import { User } from "../models/User.js";
import { config } from "../config.js";

export async function getProvider(chatId) {
  const user = await User.findOne({ chatId }).lean();
  if (user?.provider && config.availableProviders.includes(user.provider)) {
    return user.provider;
  }
  return config.defaultProvider;
}

export async function setProvider(chatId, provider) {
  await User.updateOne({ chatId }, { $set: { provider } }, { upsert: true });
}
