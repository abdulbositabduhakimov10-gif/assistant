import { Markup } from "telegraf";
import { config } from "./config.js";
import { User } from "./models/User.js";
import { Message } from "./models/Message.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isAdmin = (ctx) => config.adminIds.includes(ctx.from?.id);
const argsOf = (ctx) => (ctx.message?.text || "").split(/\s+/).slice(1).join(" ").trim();

// adminId -> { step: "await" | "confirm", chatId, messageId }  (xabar yuborish holati)
const pending = new Map();

function ago(date) {
  if (!date) return "—";
  const s = Math.floor((Date.now() - new Date(date).getTime()) / 1000);
  if (s < 60) return "hozirgina";
  if (s < 3600) return `${Math.floor(s / 60)} daqiqa oldin`;
  if (s < 86400) return `${Math.floor(s / 3600)} soat oldin`;
  return `${Math.floor(s / 86400)} kun oldin`;
}

const panelKeyboard = () =>
  Markup.inlineKeyboard([
    [Markup.button.callback("📊 Statistika", "admin:stats"), Markup.button.callback("👥 Foydalanuvchilar", "admin:users")],
    [Markup.button.callback("📢 Xabar yuborish", "admin:broadcast"), Markup.button.callback("🚫 Banlanganlar", "admin:banned")],
    [Markup.button.callback("🔎 Foydalanuvchini topish", "admin:find")],
  ]);

async function statsText() {
  const day = new Date();
  day.setHours(0, 0, 0, 0);
  const week = new Date(Date.now() - 7 * 86400 * 1000);

  const [total, newToday, activeToday, active7, banned, blocked, msgTotal, msgToday, byProvider] =
    await Promise.all([
      User.countDocuments(),
      User.countDocuments({ createdAt: { $gte: day } }),
      User.countDocuments({ lastSeenAt: { $gte: day } }),
      User.countDocuments({ lastSeenAt: { $gte: week } }),
      User.countDocuments({ banned: true }),
      User.countDocuments({ blocked: true }),
      Message.countDocuments({ role: "user" }),
      Message.countDocuments({ role: "user", createdAt: { $gte: day } }),
      User.aggregate([{ $group: { _id: "$provider", n: { $sum: 1 } } }]),
    ]);

  const providers = byProvider.map((p) => `${p._id || "standart"}: ${p.n}`).join(", ") || "—";

  return (
    "📊 Statistika\n\n" +
    `👥 Foydalanuvchilar: ${total}\n` +
    `🆕 Bugun qo'shilgan: ${newToday}\n` +
    `🟢 Bugun faol: ${activeToday}\n` +
    `📅 7 kunda faol: ${active7}\n` +
    `🚫 Banlangan: ${banned}\n` +
    `🔕 Botni bloklagan: ${blocked}\n\n` +
    `💬 AI suhbat savollari: jami ${msgTotal}, bugun ${msgToday}\n` +
    `🤖 Tanlangan AI: ${providers}`
  );
}

const userLine = (u) =>
  `• ${u.firstName || "—"}${u.username ? ` (@${u.username})` : ""}\n  ID: ${u.chatId} | ${ago(u.lastSeenAt)} | so'rov: ${u.requestCount || 0}${u.banned ? " | 🚫" : ""}`;

async function usersText() {
  const users = await User.find().sort({ lastSeenAt: -1 }).limit(10).lean();
  return users.length ? "👥 Oxirgi faol foydalanuvchilar:\n\n" + users.map(userLine).join("\n") : "Hali foydalanuvchi yo'q.";
}
const PAGE = 8;
const pad = (n) => String(n).padStart(2, "0");
const fmt = (d) => {
  const x = new Date(d);
  return `${pad(x.getDate())}.${pad(x.getMonth() + 1)} ${pad(x.getHours())}:${pad(x.getMinutes())}`;
};
const cut = (s, n) => {
  const t = String(s ?? "").trim();
  return t.length > n ? t.slice(0, n - 1) + "…" : t;
};

// Foydalanuvchi kartochkasi
async function userCard(id) {
  const u = await User.findOne({ chatId: id }).lean();
  if (!u) return null;
  const msgs = await Message.countDocuments({ chatId: id });
  const status = u.banned ? "🚫 banlangan" : u.blocked ? "🔕 botni bloklagan" : "✅ faol";
  const text =
    `👤 ${u.firstName || "—"}${u.username ? ` (@${u.username})` : ""}\n` +
    `ID: ${u.chatId}\n` +
    `Qo'shilgan: ${fmt(u.createdAt)}\n` +
    `Oxirgi faollik: ${ago(u.lastSeenAt)}\n` +
    `So'rovlar: ${u.requestCount || 0}\n` +
    `Saqlangan xabarlar: ${msgs}\n` +
    `AI: ${u.provider || "standart"}\n` +
    `Holat: ${status}`;
  const kb = Markup.inlineKeyboard([
    [Markup.button.callback(`💬 Xabarlar (${msgs})`, `um:${id}:0`)],
    [Markup.button.callback(u.banned ? "✅ Banni olish" : "🚫 Ban qilish", `ab:${id}`)],
  ]);
  return { text, kb };
}

async function showCard(ctx, id, edit) {
  const card = await userCard(id);
  if (!card) return ctx.reply("Bunday foydalanuvchi topilmadi (u botga hali yozmagan).");
  return edit ? ctx.editMessageText(card.text, card.kb).catch(() => {}) : ctx.reply(card.text, card.kb);
}

// Foydalanuvchi xabarlari (sahifalab). 0-sahifa eng yangilari.
async function messagesView(id, page) {
  const total = await Message.countDocuments({ chatId: id });
  const pages = Math.max(1, Math.ceil(total / PAGE));
  page = Math.min(Math.max(page, 0), pages - 1);

  const docs = await Message.find({ chatId: id })
    .sort({ createdAt: -1 })
    .skip(page * PAGE)
    .limit(PAGE)
    .lean();
  docs.reverse(); // sahifa ichida eskidan yangiga qarab o'qiladi

  const body = docs.length
    ? docs.map((m) => `${m.role === "user" ? "🧑" : "🤖"} ${fmt(m.createdAt)}\n${cut(m.content, 350)}`).join("\n\n")
    : "Xabarlar yo'q.";

  const nav = [];
  if (page < pages - 1) nav.push(Markup.button.callback("⬅️ Eskiroq", `um:${id}:${page + 1}`));
  if (page > 0) nav.push(Markup.button.callback("Yangiroq ➡️", `um:${id}:${page - 1}`));
  const rows = [];
  if (nav.length) rows.push(nav);
  rows.push([Markup.button.callback("🔙 Ortga", `au:${id}`)]);

  return {
    text: cut(`💬 ${id} xabarlari (sahifa ${page + 1}/${pages})\n\n${body}`, 4000),
    kb: Markup.inlineKeyboard(rows),
  };
}

async function bannedText() {
  const users = await User.find({ banned: true }).limit(20).lean();
  return users.length
    ? "🚫 Banlanganlar:\n\n" + users.map(userLine).join("\n") + "\n\nBanni olish: /unban ID"
    : "Banlangan foydalanuvchi yo'q.\n\nBan qilish: /ban ID";
}

// Barcha foydalanuvchilarga xabarni nusxalab yuboradi (matn, rasm, video, hammasi ishlaydi)
async function broadcast(telegram, adminChatId, src) {
  const users = await User.find({ banned: { $ne: true }, blocked: { $ne: true } }).select("chatId").lean();
  const status = await telegram.sendMessage(adminChatId, `📤 Yuborilmoqda: 0/${users.length}`);
  let ok = 0;
  let fail = 0;

  for (let i = 0; i < users.length; i++) {
    try {
      await telegram.copyMessage(users[i].chatId, src.chatId, src.messageId);
      ok++;
    } catch (err) {
      const code = err?.response?.error_code ?? err?.code;
      if (code === 429) {
        // Telegram tezlik limiti: kutib, shu foydalanuvchini qayta urinamiz
        await sleep((err?.response?.parameters?.retry_after || 5) * 1000);
        i--;
        continue;
      }
      fail++;
      if (code === 403) {
        // foydalanuvchi botni bloklagan
        await User.updateOne({ chatId: users[i].chatId }, { $set: { blocked: true } }).catch(() => {});
      }
    }
    if ((i + 1) % 25 === 0) {
      await telegram
        .editMessageText(adminChatId, status.message_id, undefined, `📤 Yuborilmoqda: ${i + 1}/${users.length}`)
        .catch(() => {});
    }
    await sleep(50); // sekundiga ~20 ta xabar, Telegram limitidan past
  }

  await telegram
    .editMessageText(adminChatId, status.message_id, undefined, `✅ Tugadi.\nYuborildi: ${ok}\nXato: ${fail}`)
    .catch(() => {});
}

export function registerAdmin(bot) {
  // 1) Har bir foydalanuvchini ro'yxatga olish va ban tekshiruvi
  bot.use(async (ctx, next) => {
    if (ctx.chat?.type !== "private" || !ctx.from) return next();
    try {
      const update = {
        $set: {
          username: ctx.from.username || "",
          firstName: ctx.from.first_name || "",
          lastSeenAt: new Date(),
          blocked: false,
        },
      };
      if (ctx.message) update.$inc = { requestCount: 1 };

      const user = await User.findOneAndUpdate({ chatId: ctx.chat.id }, update, {
        upsert: true,
        new: true,
      }).lean();

      if (user.banned && !isAdmin(ctx)) {
        if (ctx.callbackQuery) await ctx.answerCbQuery("🚫 Siz cheklangansiz", { show_alert: true }).catch(() => {});
        else if (ctx.message) await ctx.reply("🚫 Siz botdan foydalanishdan chetlatilgansiz.").catch(() => {});
        return;
      }
    } catch (err) {
      console.error("Foydalanuvchini saqlashda xato:", err.message);
    }
    return next();
  });

  // 2) Admin "xabar yuborish" rejimida bo'lsa, uning keyingi xabarini ushlab olamiz
  bot.use(async (ctx, next) => {
    const st = isAdmin(ctx) && ctx.message ? pending.get(ctx.from.id) : null;
    if (!st || st.step !== "await" || ctx.message.text?.startsWith("/")) return next();

    pending.set(ctx.from.id, { step: "confirm", chatId: ctx.chat.id, messageId: ctx.message.message_id });
    const count = await User.countDocuments({ banned: { $ne: true }, blocked: { $ne: true } });
    await ctx.reply(
      `👆 Shu xabar ${count} ta foydalanuvchiga yuboriladi. Tasdiqlaysizmi?`,
      Markup.inlineKeyboard([[Markup.button.callback("✅ Yuborish", "bc:yes"), Markup.button.callback("❌ Bekor", "bc:no")]])
    );
  });

  // 3) Buyruqlar
  bot.command("id", (ctx) => ctx.reply(`Sizning ID: ${ctx.from.id}`));
  bot.command("admin", (ctx) => isAdmin(ctx) && ctx.reply("🛠 Admin panel", panelKeyboard()));
  bot.command("cancel", (ctx) => {
    if (isAdmin(ctx) && pending.delete(ctx.from.id)) return ctx.reply("Bekor qilindi.");
  });

  const setBan = (value) => async (ctx) => {
    if (!isAdmin(ctx)) return;
    const id = Number(argsOf(ctx));
    if (!Number.isInteger(id) || id <= 0) {
      return ctx.reply(`Foydalanish: /${value ? "ban" : "unban"} 123456789`);
    }
    if (config.adminIds.includes(id)) return ctx.reply("Adminni ban qilib bo'lmaydi.");
    const res = await User.updateOne({ chatId: id }, { $set: { banned: value } });
    await ctx.reply(
      res.matchedCount
        ? value ? `🚫 ${id} ban qilindi.` : `✅ ${id} dan ban olib tashlandi.`
        : "Bunday foydalanuvchi topilmadi (u botga hali yozmagan)."
    );
  };
  bot.command("ban", setBan(true));
  bot.command("unban", setBan(false));

  // 4) Panel tugmalari
    // Foydalanuvchi kartochkasi va xabarlarini ko'rish
  bot.command("user", async (ctx) => {
    if (!isAdmin(ctx)) return;
    const arg = argsOf(ctx).replace(/^@/, "");
    let id;
    if (/^\d+$/.test(arg)) id = Number(arg);
    else if (/^\w{3,}$/.test(arg)) {
      const u = await User.findOne({ username: new RegExp(`^${arg}$`, "i") }).select("chatId").lean();
      id = u?.chatId;
    }
    if (!id) return ctx.reply("Foydalanish: /user 123456789 yoki /user @username");
    await showCard(ctx, id, false);
  });

  bot.action(/^au:(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery("⛔");
    await ctx.answerCbQuery();
    await showCard(ctx, Number(ctx.match[1]), true);
  });

  bot.action(/^um:(\d+):(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery("⛔");
    await ctx.answerCbQuery();
    const id = Number(ctx.match[1]);
    console.log(`[ADMIN] ${ctx.from.id} foydalanuvchi ${id} xabarlarini ko'rdi`);
    const view = await messagesView(id, Number(ctx.match[2]));
    await ctx.editMessageText(view.text, view.kb).catch(() => {});
  });

  bot.action(/^ab:(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery("⛔");
    const id = Number(ctx.match[1]);
    if (config.adminIds.includes(id)) {
      return ctx.answerCbQuery("Adminni ban qilib bo'lmaydi.", { show_alert: true });
    }
    const u = await User.findOne({ chatId: id }).lean();
    if (!u) return ctx.answerCbQuery("Topilmadi.");
    await User.updateOne({ chatId: id }, { $set: { banned: !u.banned } });
    await ctx.answerCbQuery(u.banned ? "Ban olib tashlandi" : "Ban qilindi");
    await showCard(ctx, id, true);
  });
  bot.action(/^admin:(\w+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery("⛔");
    await ctx.answerCbQuery();
    const what = ctx.match[1];
    if (what === "stats") return ctx.reply(await statsText());
    if (what === "users") return ctx.reply(await usersText());
    if (what === "banned") return ctx.reply(await bannedText());
    if (what === "broadcast") {
      pending.set(ctx.from.id, { step: "await" });
      return ctx.reply("📢 Yubormoqchi bo'lgan xabarni yuboring (matn, rasm, video va h.k.).\nBekor qilish: /cancel");
    }
  });

  bot.action(/^bc:(yes|no)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery("⛔");
    const st = pending.get(ctx.from.id);
    pending.delete(ctx.from.id);
    await ctx.editMessageReplyMarkup({ inline_keyboard: [] }).catch(() => {});
    if (!st || st.step !== "confirm") return ctx.answerCbQuery("Bu so'rov eskirgan.");
    if (ctx.match[1] === "no") return ctx.answerCbQuery("Bekor qilindi.");
    await ctx.answerCbQuery("Yuborish boshlandi");
    // Telegraf handler vaqt chegarasidan oshmaslik uchun kutmasdan, fonda ishlatamiz
    broadcast(ctx.telegram, ctx.chat.id, st).catch((e) => console.error("Xabar yuborishda xato:", e));
  });
}