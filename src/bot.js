import { Telegraf, Markup } from "telegraf";
import { registerBilling, consume, refund, sendPaywall } from "./billing.js";
import { config, PROVIDER_LABELS } from "./config.js";
import { askAI } from "./services/ai.js";
import { saveMessage, getHistory, clearHistory } from "./services/history.js";
import { getProviderChoice, setProvider } from "./services/settings.js";
import { registerFeatures } from "./features.js";
import { registerAdmin } from "./admin.js";

export const bot = new Telegraf(config.botToken);
registerAdmin(bot);
registerBilling(bot);

const busy = new Set(); // bir foydalanuvchi uchun bir vaqtda bitta so'rov

// Telegram 4096 belgidan uzun xabarni qabul qilmaydi
function splitMessage(text, size = 4000) {
  const parts = [];
  for (let i = 0; i < text.length; i += size) parts.push(text.slice(i, i + size));
  return parts;
}

function modelKeyboard(current, allowed) {
  return Markup.inlineKeyboard(
    allowed.map((p) => [
      Markup.button.callback((p === current ? "✅ " : "") + PROVIDER_LABELS[p], `model:${p}`),
    ])
  );
}

bot.start((ctx) =>
  ctx.reply(
    `Salom, ${ctx.from.first_name}! 👋\n\n` +
    "Men AI chat botman. Menga istalgan savolingizni yozing, javob beraman.\n" +
    "Hazil, mem, musiqa/kitob tavsiyasi va o'yinlar ham bor, /help ni bosing." +
    "ℹ️ Suhbat tarixi saqlanadi va administrator uni ko'rishi mumkin. Tozalash: /clear\n"
  )
);

bot.help((ctx) =>
  ctx.reply(
    "💬 Savol yozing - AI javob beradi (suhbat tarixi saqlanadi).\n\n" +
    "😂 Hazil va mem:\n" +
    "/hazil [mavzu] - latifa\n" +
    "Rasm yuboring - mem yozuvlari yozib beraman\n" +
    "/mem <matn> - matn asosida mem g'oyasi\n" +
    "/rasm <tavsif> - rasm yaratish\n\n" +
    "/obuna - obuna va kunlik rasm limiti\n" +
    "📊 Taqdimot:\n" +
    "/prezentatsiya <mavzu> [slaydlar soni] - .pptx fayl\n\n" +
    "🔗 Havola: YouTube/Instagram/TikTok/Spotify havolasini yuboring - musiqa yoki kinoni aniqlashga harakat qilaman\n\n" +
    "🎵 Tavsiya:\n" +
    "/musiqa [janr] - musiqa\n" +
    "/kitob [janr] - kitob\n\n" +
    "🧠 O'yinlar:\n" +
    "/viktorina [mavzu] - viktorina\n" +
    "/zakovat - mantiqiy savol\n" +
    "/kvest - matnli sarguzasht\n\n" +
    "⚙️ Sozlamalar:\n" +
    "/model - AI modelini tanlash\n" +
    "/clear - suhbat tarixini tozalash"
  )
);

bot.command("model", async (ctx) => {
  const { preferred, allowed } = await getProviderChoice(ctx.chat.id);
  const locked =
    config.availableProviders.length > allowed.length ? "\n\n🔒 Qolgan modellar yuqori tarifda: /obuna" : "";
  await ctx.reply(
    `Hozirgi AI: ${PROVIDER_LABELS[preferred]}\nBoshqasini tanlash uchun bosing:${locked}`,
    modelKeyboard(preferred, allowed)
  );
});

bot.action(/^model:(gemini|gemini2|openai)$/, async (ctx) => {
  const provider = ctx.match[1];
  const { allowed } = await getProviderChoice(ctx.chat.id);
  if (!allowed.includes(provider)) {
    return ctx.answerCbQuery("🔒 Bu model sizning tarifingizda yo'q. /obuna", { show_alert: true });
  }
  await setProvider(ctx.chat.id, provider);
  await ctx.answerCbQuery("Saqlandi ✅");
  await ctx
    .editMessageText(
      `Hozirgi AI: ${PROVIDER_LABELS[provider]}\nBoshqasini tanlash uchun bosing:`,
      modelKeyboard(provider, allowed)
    )
    .catch(() => { });
});

bot.command("clear", async (ctx) => {
  const count = await clearHistory(ctx.chat.id);
  await ctx.reply(`🧹 Suhbat tarixi tozalandi (${count} ta xabar).`);
});

// Yangi funksiyalar (buyruqlar, rasm) matn handleridan oldin bo'lishi shart
registerFeatures(bot);

bot.on("text", async (ctx, next) => {
  const chatId = ctx.chat.id;
  const text = ctx.message.text;

  if (text.startsWith("/")) return next(); // buyruqlarni AI ga yubormaymiz

  if (busy.has(chatId)) {
    return ctx.reply("⏳ Oldingi savolingizga javob tayyorlanmoqda, biroz kuting.");
  }
  busy.add(chatId);

  await ctx.sendChatAction("typing").catch(() => { });
  const typing = setInterval(
    () => ctx.sendChatAction("typing").catch(() => { }),
    4000
  );

  let consumed = false;
  try {
    const { preferred, allowed, access } = await getProviderChoice(chatId);
    if (!(await consume(chatId, "chat"))) {
      await sendPaywall(ctx, access, "chat");
      return;
    }
    consumed = true;
    const history = await getHistory(chatId, access.tier.historyLimit);;

    // Xabarlar javob muvaffaqiyatli kelgandan keyingina saqlanadi,
    // shunda xatolik bo'lsa tarixda javobsiz savol qolib ketmaydi.
    const { text: answer, provider } = await askAI(
      [...history, { role: "user", content: text }],
      preferred,
      { allowed }
    );

    await saveMessage({ chatId, username: ctx.from.username, role: "user", content: text });
    await saveMessage({ chatId, username: ctx.from.username, role: "assistant", content: answer });

    const parts = splitMessage(answer);
    for (const part of parts) {
      await ctx.reply(part);
    }

    if (provider !== preferred) {
      await ctx.reply(
        `⚠️ ${PROVIDER_LABELS[preferred]} ishlamadi, shu javob ${PROVIDER_LABELS[provider]} dan olindi.`
      );
    }
  } catch (err) {
    if (consumed) await refund(chatId, "chat").catch(() => { });
    console.error("Xatolik:", err?.message || err);
    const msg = String(err?.message || "");
    if (err?.status === 429 || msg.includes("429") || msg.includes("RESOURCE_EXHAUSTED")) {
      await ctx.reply("⏳ Limit yoki balans vaqtincha tugadi. Bir ozdan keyin qayta urinib ko'ring.");
    } else {
      await ctx.reply("❌ Xatolik yuz berdi. Iltimos, birozdan so'ng qayta urinib ko'ring.");
    }
  } finally {
    clearInterval(typing);
    busy.delete(chatId);
  }
});

bot.catch((err) => console.error("Telegraf xatosi:", err));
