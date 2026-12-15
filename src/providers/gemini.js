import { GoogleGenAI } from "@google/genai";
import { config } from "../config.js";

const ai = config.geminiKey ? new GoogleGenAI({ apiKey: config.geminiKey }) : null;

// {role: "user" | "assistant", content, image?} -> Gemini formati.
// Ketma-ket bir xil rollar birlashtiriladi, suhbat "user" bilan boshlanadi.
function toGeminiContents(history) {
  const contents = [];
  for (const m of history) {
    const role = m.role === "assistant" ? "model" : "user";
    const parts = [];
    if (m.image) {
      parts.push({ inlineData: { mimeType: m.image.mimeType, data: m.image.data } });
    }
    parts.push({ text: m.content });

    const last = contents[contents.length - 1];
    if (last && last.role === role) last.parts.push(...parts);
    else contents.push({ role, parts });
  }
  while (contents.length && contents[0].role !== "user") contents.shift();
  return contents;
}

export async function askGemini(history, model = config.geminiModel, opts = {}) {
  const response = await ai.models.generateContent({
    model,
    contents: toGeminiContents(history),
    config: {
      systemInstruction: opts.system ?? config.systemPrompt,
      temperature: opts.temperature ?? 0.7,
      ...(opts.json ? { responseMimeType: "application/json" } : {}),
    },
  });
  return response.text?.trim() || "Kechirasiz, javob shakllantira olmadim.";
}
