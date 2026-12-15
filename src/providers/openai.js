import OpenAI from "openai";
import { config } from "../config.js";

const client = config.openaiKey ? new OpenAI({ apiKey: config.openaiKey }) : null;

function toOpenAIMessages(history) {
  return history.map((m) =>
    m.image
      ? {
          role: m.role,
          content: [
            { type: "text", text: m.content },
            {
              type: "image_url",
              image_url: { url: `data:${m.image.mimeType};base64,${m.image.data}` },
            },
          ],
        }
      : { role: m.role, content: m.content }
  );
}

export async function askOpenAI(history, opts = {}) {
  const response = await client.chat.completions.create({
    model: config.openaiModel,
    temperature: opts.temperature ?? 0.7,
    messages: [
      { role: "system", content: opts.system ?? config.systemPrompt },
      ...toOpenAIMessages(history),
    ],
    ...(opts.json ? { response_format: { type: "json_object" } } : {}),
  });
  return (
    response.choices[0]?.message?.content?.trim() ||
    "Kechirasiz, javob shakllantira olmadim."
  );
}
