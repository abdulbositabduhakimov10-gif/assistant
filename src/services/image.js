import { config } from "../config.js";

const MODEL = "@cf/black-forest-labs/flux-1-schnell";

// Cloudflare Workers AI (FLUX.1 schnell) orqali matndan rasm yaratadi.
// Qaytaradi: Buffer (JPEG)
export async function generateImage(prompt) {
  const url = `https://api.cloudflare.com/client/v4/accounts/${config.cloudflareAccountId}/ai/run/${MODEL}`;

  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.cloudflareToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ prompt: prompt.slice(0, 2000) }),
    signal: AbortSignal.timeout(60_000),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    const err = new Error(`Cloudflare ${res.status}: ${body.slice(0, 300)}`);
    err.status = res.status;
    if (res.status === 401 || res.status === 403) {
      err.userMessage = "🔑 Cloudflare token yoki account ID noto'g'ri. .env faylini tekshiring.";
    } else if (res.status === 400) {
      err.userMessage = "🚫 Bu tavsif bo'yicha rasm yaratib bo'lmadi. Boshqacha yozib ko'ring.";
    }
    throw err;
  }

  // Odatda JSON: { result: { image: "<base64>" }, success: true }
  if ((res.headers.get("content-type") || "").startsWith("image/")) {
    return Buffer.from(await res.arrayBuffer());
  }
  const json = await res.json();
  const b64 = json?.result?.image ?? json?.image;
  if (!b64) throw new Error("Cloudflare rasm qaytarmadi");
  return Buffer.from(b64, "base64");
}
