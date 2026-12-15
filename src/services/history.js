import { Message } from "../models/Message.js";

export async function saveMessage({ chatId, username, role, content }) {
  return Message.create({ chatId, username, role, content });
}

// Oxirgi `limit` ta xabarni eski -> yangi tartibda qaytaradi
export async function getHistory(chatId, limit) {
  const docs = await Message.find({ chatId })
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean();

  return docs.reverse().map((m) => ({ role: m.role, content: m.content }));
}

export async function clearHistory(chatId) {
  const res = await Message.deleteMany({ chatId });
  return res.deletedCount;
}
