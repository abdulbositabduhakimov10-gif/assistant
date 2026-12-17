import { Markup } from "telegraf";
import { config } from "./config.js";
import { User } from "./models/User.js";
import { Payment } from "./models/Payment.js";

const RANK = { free: 0, pro: 1, premium: 2 };
const LABELS = {
  chat: "suhbat", image: "rasm", presentation: "taqdimot", link: "havola",
  meme: "mem", quiz: "viktorina/zakovat", quest: "kvest",
};
const isAdmin = (ctx) => config.adminIds.includes(ctx.from?.id);
const planOf = (id) => config.plans.find((p) => p.id === id);
const dayKey = () => new Intl.DateTimeFormat("en-CA", { timeZone: config.timezone }).format(new Date()); // 2026-12-16
const fmtDate = (d) =>
  new Intl.DateTimeFormat("ru-RU", { timeZone: config.timezone, dateStyle: "short", timeStyle: "short" }).format(new Date(d));

// ---------- Tarif va kunlik limitlar ----------

export async function getAccess(chatId) {
  const user = await User.findOne({ chatId }).lean();
  const active = Boolean(user?.planExpiresAt && user.planExpiresAt > new Date() && config.tiers[user.tier]);
  const tierId = active ? user.tier : "free";
  return {
    user, active, tierId,
    tier: config.tiers[tierId],
    expiresAt: active ? user.planExpiresAt : null,
    usage: user?.usage?.date === dayKey() ? user.usage : {},
  };
}

export const usedOf = (access, feature) => access.usage?.[feature] || 0;
export const leftOf = (access, feature) => Math.max(0, access.tier.limits[feature] - usedOf(access, feature));

// Limitni atomik yechadi (ikki so'rov bir vaqtda kelsa ham limitdan oshmaydi)
export async function consume(chatId, feature) {
  const access = await getAccess(chatId);
  const limit = access.tier.limits[feature];
  if (!(limit > 0)) return false;
  const today = dayKey();

  // yangi kun: hisoblagichlarni tozalab, shu funksiyani 1 qilamiz
  let res = await User.updateOne(
    { chatId, "usage.date": { $ne: today } },
    { $set: { usage: { date: today, [feature]: 1 } } }
  );
  if (res.modifiedCount === 1) return true;

  res = await User.updateOne(
    { chatId, "usage.date": today, [`usage.${feature}`]: { $not: { $gte: limit } } },
    { $inc: { [`usage.${feature}`]: 1 } }
  );
  return res.modifiedCount === 1;
}

// Funksiya ishlamay qolsa, yechilgan limitni qaytaramiz
export async function refund(chatId, feature) {
  await User.updateOne(
    { chatId, "usage.date": dayKey(), [`usage.${feature}`]: { $gt: 0 } },
    { $inc: { [`usage.${feature}`]: -1 } }
  );
}

// ---------- Matnlar va tugmalar ----------

export function statusText(access) {
  const t = access.tier;
  const head = access.active ? `${t.title} (${fmtDate(access.expiresAt)} gacha)` : `${t.title} (bepul)`;
  const used = Object.keys(t.limits)
    .map((f) => `${LABELS[f]} ${usedOf(access, f)}/${t.limits[f]}`)
    .join(" · ");
  return `👤 Tarifingiz: ${head}\n📊 Bugun ishlatildi: ${used}`;
}

function tiersText() {
  return Object.values(config.tiers)
    .map((t) => {
      const limits = Object.entries(t.limits).map(([f, v]) => `${LABELS[f]} ${v}`).join(", ");
      const models = t.models.filter((m) => config.availableProviders.includes(m)).length;
      return `▫️ ${t.title}: ${limits}\n   ${models} ta AI model, xotira ${t.historyLimit} xabar, taqdimot ${t.maxSlides} slaydgacha`;
    })
    .join("\n\n");
}

// Joriy faol tarifdan past paketlar ko'rsatilmaydi
export const plansKeyboard = (access) =>
  Markup.inlineKeyboard(
    config.plans
      .filter((p) => !access?.active || RANK[p.tier] >= RANK[access.tierId])
      .map((p) => [
        Markup.button.callback(`${config.tiers[p.tier].title} · ${p.days} kun · ${p.stars} ⭐`, `buy:${p.id}`),
      ])
  );

export async function sendPaywall(ctx, access, feature) {
  const top = access.tierId === "premium";
  await ctx.reply(
    `🔒 Bugungi ${LABELS[feature]} limitingiz tugadi (${usedOf(access, feature)}/${access.tier.limits[feature]}, ${access.tier.title} tarif).` +
      (top ? "\nErtaga yangilanadi." : "\n\nYuqori tarifda limit ko'proq 👇"),
    top ? undefined : plansKeyboard(access)
  );
}

// ---------- To'lov oqimi (Telegram Stars) ----------

export function registerBilling(bot) {
  bot.command(["obuna", "subscribe", "premium"], async (ctx) => {
    const access = await getAccess(ctx.chat.id);
    await ctx.reply(
      `⭐ Obuna\n\n${statusText(access)}\n\n📦 Tariflar (limitlar kuniga):\n\n${tiersText()}\n\n` +
        "Tarifni tanlang (to'lov Telegram Stars orqali):",
      plansKeyboard(access)
    );
  });

  // 1) Paket tanlandi -> hisob-faktura (invoice) yuboramiz
  bot.action(/^buy:(\w+)$/, async (ctx) => {
    const plan = planOf(ctx.match[1]);
    if (!plan) return ctx.answerCbQuery("Paket topilmadi");
    await ctx.answerCbQuery();
    const tier = config.tiers[plan.tier];
    await ctx.telegram.callApi("sendInvoice", {
      chat_id: ctx.chat.id,
      title: `${tier.title} tarif · ${plan.days} kun`,
      description: `Kuniga: suhbat ${tier.limits.chat}, rasm ${tier.limits.image}, taqdimot ${tier.limits.presentation}, havola ${tier.limits.link}`,
      payload: `plan:${plan.id}:${ctx.from.id}`,
      provider_token: "", // Stars uchun bo'sh
      currency: "XTR",
      prices: [{ label: `${tier.title} · ${plan.days} kun`, amount: plan.stars }], // Stars sonida
    });
  });

  // 2) To'lovdan oldin tekshiruv (10 soniya ichida javob berish shart)
  bot.on("pre_checkout_query", async (ctx) => {
    const q = ctx.preCheckoutQuery;
    const [, planId, uid] = String(q.invoice_payload).split(":");
    const plan = planOf(planId);
    let error;
    if (!(q.currency === "XTR" && plan && Number(uid) === q.from.id && q.total_amount === plan.stars)) {
      error = "Paket o'zgargan. /obuna ni qayta oching.";
    } else {
      const access = await getAccess(q.from.id);
      if (access.active && RANK[access.tierId] > RANK[plan.tier]) {
        error = `Sizda ${access.tier.title} tarifi faol, undan past tarifni sotib olish shart emas.`;
      }
    }
    await ctx.answerPreCheckoutQuery(!error, error);
  });

  // 3) To'lov muvaffaqiyatli -> tarifni yoqamiz
  bot.on("successful_payment", async (ctx) => {
    const p = ctx.message.successful_payment;
    const userId = ctx.from.id;
    const [, planId] = String(p.invoice_payload).split(":");
    const plan = planOf(planId);

    if (!plan) {
      // paket o'chirilgan bo'lsa, pulni qaytaramiz
      await ctx.telegram
        .callApi("refundStarPayment", { user_id: userId, telegram_payment_charge_id: p.telegram_payment_charge_id })
        .catch((e) => console.error("Qaytarishda xato:", e.message));
      return ctx.reply("Bu paket endi mavjud emas, Stars qaytarildi.");
    }

    // Bir to'lov ikki marta hisoblanmasligi uchun: chargeId unique
    try {
      await Payment.create({
        userId, planId: plan.id, stars: p.total_amount, chargeId: p.telegram_payment_charge_id,
      });
    } catch (e) {
      if (e.code === 11000) return; // allaqachon qayta ishlangan
      throw e;
    }

    // Shu tarif faol bo'lsa muddat ustiga qo'shiladi, yuqoriroq tarifga o'tilsa hozirdan boshlanadi
    const access = await getAccess(userId);
    const base = access.active && access.tierId === plan.tier ? access.expiresAt : new Date();
    const expiresAt = new Date(base.getTime() + plan.days * 86400 * 1000);

    await User.updateOne({ chatId: userId }, { $set: { tier: plan.tier, planExpiresAt: expiresAt } });
    await Payment.updateOne({ chargeId: p.telegram_payment_charge_id }, { $set: { expiresAt } });

    await ctx.reply(
      `🎉 To'lov qabul qilindi!\n${config.tiers[plan.tier].title} tarif ${fmtDate(expiresAt)} gacha faol.\n` +
        "Limitlaringiz: /obuna"
    );
  });

  // Telegram talabi: to'lov bo'yicha yordam buyrug'i
  bot.command("paysupport", (ctx) =>
    ctx.reply(
      `💬 To'lov bilan bog'liq savol yoki muammo bo'lsa: ${config.supportContact || "administratorga yozing"}.\n` +
        "Xato yechilgan to'lovlar Stars bilan qaytariladi."
    )
  );

  // ---------- Admin: qaytarish va daromad ----------

  bot.command("refund", async (ctx) => {
    if (!isAdmin(ctx)) return;
    const userId = Number((ctx.message.text.split(/\s+/)[1] || "").trim());
    if (!Number.isInteger(userId) || userId <= 0) return ctx.reply("Foydalanish: /refund 123456789");
    const pay = await Payment.findOne({ userId, refunded: false }).sort({ createdAt: -1 });
    if (!pay) return ctx.reply("Qaytariladigan to'lov topilmadi.");
    try {
      await ctx.telegram.callApi("refundStarPayment", {
        user_id: userId,
        telegram_payment_charge_id: pay.chargeId,
      });
    } catch (e) {
      return ctx.reply(`Xato: ${e.description || e.message}`);
    }
    pay.refunded = true;
    await pay.save();
    await User.updateOne({ chatId: userId }, { $set: { planExpiresAt: new Date() } });
    await ctx.reply(`✅ ${pay.stars} ⭐ qaytarildi va tarif bekor qilindi.`);
  });

    // Admin: tarifni qo'lda berish (sovg'a yoki sinov uchun). To'lov hisobiga kirmaydi.
  bot.command("give", async (ctx) => {
    if (!isAdmin(ctx)) return;
    const [, idArg, tierArg, daysArg] = ctx.message.text.trim().split(/\s+/);
    const userId = Number(idArg);
    const days = Number(daysArg);
    const tierId = (tierArg || "").toLowerCase();
    if (
      !Number.isInteger(userId) || userId <= 0 ||
      !config.tiers[tierId] || tierId === "free" ||
      !Number.isInteger(days) || days < 1 || days > 365
    ) {
      return ctx.reply("Foydalanish: /give 123456789 pro 30\n(tarif: pro yoki premium, kun: 1-365)");
    }

    const access = await getAccess(userId);
    if (!access.user) return ctx.reply("Bunday foydalanuvchi topilmadi (u botga hali yozmagan).");
    if (access.active && RANK[access.tierId] > RANK[tierId]) {
      return ctx.reply(`Unda ${access.tier.title} tarifi faol. Avval /revoke ${userId} qiling.`);
    }

    // Shu tarif faol bo'lsa muddat ustiga qo'shiladi
    const base = access.active && access.tierId === tierId ? access.expiresAt : new Date();
    const expiresAt = new Date(base.getTime() + days * 86400 * 1000);
    await User.updateOne({ chatId: userId }, { $set: { tier: tierId, planExpiresAt: expiresAt } });

    const title = config.tiers[tierId].title;
    await ctx.reply(`✅ ${userId} ga ${title} tarif berildi: ${fmtDate(expiresAt)} gacha.`);
    await ctx.telegram
      .sendMessage(userId, `🎁 Sizga ${title} tarif sovg'a qilindi! ${fmtDate(expiresAt)} gacha faol.\nLimitlaringiz: /obuna`)
      .catch(() => {});
  });

  // Admin: tarifni bekor qilish (foydalanuvchi Standart tarifga qaytadi)
  bot.command("revoke", async (ctx) => {
    if (!isAdmin(ctx)) return;
    const userId = Number((ctx.message.text.split(/\s+/)[1] || "").trim());
    if (!Number.isInteger(userId) || userId <= 0) return ctx.reply("Foydalanish: /revoke 123456789");
    const res = await User.updateOne({ chatId: userId }, { $set: { planExpiresAt: new Date() } });
    await ctx.reply(res.matchedCount ? `✅ ${userId} tarifi bekor qilindi (Standart).` : "Foydalanuvchi topilmadi.");
  });

  bot.command("daromad", async (ctx) => {
    if (!isAdmin(ctx)) return;
    const week = new Date(Date.now() - 7 * 86400 * 1000);
    const sum = (match) =>
      Payment.aggregate([{ $match: { refunded: false, ...match } }, { $group: { _id: null, s: { $sum: "$stars" }, n: { $sum: 1 } } }]);
    const [pro, premium, all, last7] = await Promise.all([
      User.countDocuments({ tier: "pro", planExpiresAt: { $gt: new Date() } }),
      User.countDocuments({ tier: "premium", planExpiresAt: { $gt: new Date() } }),
      sum({}),
      sum({ createdAt: { $gte: week } }),
    ]);
    await ctx.reply(
      "💰 Daromad\n\n" +
        `⭐ Faol Pro: ${pro} · Premium: ${premium}\n` +
        `7 kun: ${last7[0]?.s || 0} ⭐ (${last7[0]?.n || 0} ta to'lov)\n` +
        `Jami: ${all[0]?.s || 0} ⭐ (${all[0]?.n || 0} ta to'lov)`
    );
  });
}