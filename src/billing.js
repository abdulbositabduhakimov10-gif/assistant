import { Markup } from "telegraf";
import { config } from "./config.js";
import { User } from "./models/User.js";
import { Payment } from "./models/Payment.js";

const isAdmin = (ctx) => config.adminIds.includes(ctx.from?.id);
const planOf = (id) => config.plans.find((p) => p.id === id);
const dayKey = () => new Intl.DateTimeFormat("en-CA", { timeZone: config.timezone }).format(new Date()); // 2026-12-16
const fmtDate = (d) =>
  new Intl.DateTimeFormat("ru-RU", { timeZone: config.timezone, dateStyle: "short", timeStyle: "short" }).format(new Date(d));

// ---------- Kunlik rasm limiti ----------

export async function getQuota(chatId) {
  const u = await User.findOne({ chatId }).lean();
  const active = Boolean(u?.planExpiresAt && u.planExpiresAt > new Date());
  const limit = active ? u.dailyLimit || 0 : config.freeDailyImages;
  const used = u?.imageUsage?.date === dayKey() ? u.imageUsage.count || 0 : 0;
  return {
    active, limit, used,
    left: Math.max(0, limit - used),
    planId: active ? u.planId : null,
    expiresAt: active ? u.planExpiresAt : null,
  };
}

// Limitni atomik yechadi: ikkita so'rov bir vaqtda kelsa ham limitdan oshib ketmaydi
export async function consumeImage(chatId) {
  const { limit } = await getQuota(chatId);
  if (limit <= 0) return false;
  const today = dayKey();
  let res = await User.updateOne(
    { chatId, "imageUsage.date": { $ne: today } },
    { $set: { imageUsage: { date: today, count: 1 } } }
  );
  if (res.modifiedCount === 1) return true;
  res = await User.updateOne(
    { chatId, "imageUsage.date": today, "imageUsage.count": { $lt: limit } },
    { $inc: { "imageUsage.count": 1 } }
  );
  return res.modifiedCount === 1;
}

// Rasm yaratilmay qolsa, yechilgan limitni qaytaramiz
export async function refundImage(chatId) {
  await User.updateOne(
    { chatId, "imageUsage.date": dayKey(), "imageUsage.count": { $gt: 0 } },
    { $inc: { "imageUsage.count": -1 } }
  );
}

// ---------- Matnlar va tugmalar ----------

export function statusText(q) {
  if (q.active) {
    const plan = planOf(q.planId);
    return (
      `✅ Obuna faol${plan ? `: ${plan.title}` : ""}\n` +
      `📅 Tugash vaqti: ${fmtDate(q.expiresAt)}\n` +
      `🎨 Bugun rasm: ${q.used}/${q.limit} ishlatildi`
    );
  }
  return `Faol obunangiz yo'q.\n🎁 Bepul: kuniga ${config.freeDailyImages} ta rasm (bugun qoldi: ${q.left})`;
}

export const paywallText = (q) =>
  `🎨 Bugungi rasm limitingiz tugadi.\n\n${statusText(q)}\n\nKo'proq rasm yaratish uchun obuna oling 👇`;

export const plansKeyboard = () =>
  Markup.inlineKeyboard(
    config.plans.map((p) => [
      Markup.button.callback(`${p.title}: ${p.stars} ⭐ · ${p.days} kun · kuniga ${p.dailyImages} rasm`, `buy:${p.id}`),
    ])
  );

// ---------- To'lov oqimi (Telegram Stars) ----------

export function registerBilling(bot) {
  bot.command(["obuna", "subscribe", "premium"], async (ctx) => {
    const q = await getQuota(ctx.chat.id);
    await ctx.reply(`⭐ Obuna\n\n${statusText(q)}\n\nTarifni tanlang (to'lov Telegram Stars orqali):`, plansKeyboard());
  });

  // 1) Tarif tanlandi -> hisob-faktura (invoice) yuboramiz
  bot.action(/^buy:(\w+)$/, async (ctx) => {
    const plan = planOf(ctx.match[1]);
    if (!plan) return ctx.answerCbQuery("Tarif topilmadi");
    await ctx.answerCbQuery();
    await ctx.telegram.callApi("sendInvoice", {
      chat_id: ctx.chat.id,
      title: `${plan.title} obuna`,
      description: `${plan.days} kun davomida kuniga ${plan.dailyImages} ta rasm yaratish`,
      payload: `plan:${plan.id}:${ctx.from.id}`,
      provider_token: "", // Stars uchun bo'sh
      currency: "XTR",
      prices: [{ label: `${plan.title} obuna`, amount: plan.stars }], // Stars sonida
    });
  });

  // 2) To'lovdan oldin tekshiruv (10 soniya ichida javob berish shart)
  bot.on("pre_checkout_query", async (ctx) => {
    const q = ctx.preCheckoutQuery;
    const [, planId, uid] = String(q.invoice_payload).split(":");
    const plan = planOf(planId);
    const ok = q.currency === "XTR" && plan && Number(uid) === q.from.id && q.total_amount === plan.stars;
    await ctx.answerPreCheckoutQuery(Boolean(ok), ok ? undefined : "Tarif o'zgargan. /obuna ni qayta oching.");
  });

  // 3) To'lov muvaffaqiyatli -> obunani yoqamiz
  bot.on("successful_payment", async (ctx) => {
    const p = ctx.message.successful_payment;
    const userId = ctx.from.id;
    const [, planId] = String(p.invoice_payload).split(":");
    const plan = planOf(planId);

    if (!plan) {
      // tarif o'chirilgan bo'lsa, pulni qaytaramiz
      await ctx.telegram
        .callApi("refundStarPayment", { user_id: userId, telegram_payment_charge_id: p.telegram_payment_charge_id })
        .catch((e) => console.error("Qaytarishda xato:", e.message));
      return ctx.reply("Bu tarif endi mavjud emas, Stars qaytarildi.");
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

    const u = await User.findOne({ chatId: userId }).lean();
    const stillActive = Boolean(u?.planExpiresAt && u.planExpiresAt > new Date());
    const base = stillActive ? u.planExpiresAt : new Date();
    const expiresAt = new Date(base.getTime() + plan.days * 86400 * 1000);
    const dailyLimit = Math.max(plan.dailyImages, stillActive ? u.dailyLimit || 0 : 0);

    await User.updateOne({ chatId: userId }, { $set: { planId: plan.id, planExpiresAt: expiresAt, dailyLimit } });
    await Payment.updateOne({ chargeId: p.telegram_payment_charge_id }, { $set: { expiresAt } });

    await ctx.reply(
      `🎉 To'lov qabul qilindi!\n${plan.title} obuna ${fmtDate(expiresAt)} gacha faol.\n` +
        `Kuniga ${dailyLimit} ta rasm: /rasm tavsif`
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
    await ctx.reply(`✅ ${pay.stars} ⭐ qaytarildi va obuna bekor qilindi.`);
  });

  bot.command("daromad", async (ctx) => {
    if (!isAdmin(ctx)) return;
    const week = new Date(Date.now() - 7 * 86400 * 1000);
    const sum = (match) =>
      Payment.aggregate([{ $match: { refunded: false, ...match } }, { $group: { _id: null, s: { $sum: "$stars" }, n: { $sum: 1 } } }]);
    const [subs, all, last7] = await Promise.all([
      User.countDocuments({ planExpiresAt: { $gt: new Date() } }),
      sum({}),
      sum({ createdAt: { $gte: week } }),
    ]);
    await ctx.reply(
      "💰 Daromad\n\n" +
        `⭐ Faol obunachilar: ${subs}\n` +
        `7 kun: ${last7[0]?.s || 0} ⭐ (${last7[0]?.n || 0} ta to'lov)\n` +
        `Jami: ${all[0]?.s || 0} ⭐ (${all[0]?.n || 0} ta to'lov)`
    );
  });
}