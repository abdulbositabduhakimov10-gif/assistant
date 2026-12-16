import { Markup } from "telegraf";
import { getAccess, leftOf, consume, refund, sendPaywall } from "./billing.js";
import { askAI } from "./services/ai.js";
import { getProviderChoice } from "./services/settings.js";
import { Quest } from "./models/Quest.js";
import { config } from "./config.js";
import { generateImage } from "./services/image.js";
import { buildPresentation, normalizeDeck } from "./services/pptx.js";
import { findSupportedUrl, fetchLinkInfo, searchButtons } from "./services/links.js";

// ---------- Umumiy yordamchilar ----------

const FUN_SYSTEM =
  "Siz hazil, mem, viktorina va o'yin ustasi AI botsiz. O'zbek tilida (lotin yozuvida) javob bering. " +
  "Markdown belgilarini (*, #, `) ishlatmang, faqat oddiy matn va emoji. Javob qisqa bo'lsin. " +
  "Hazil yengil va yoqimli bo'lsin: siyosat, din, millat, jins, tashqi ko'rinish yoki aniq odamlarni mazax qilmang.";

const busy = new Set();

const rand = () => Math.floor(Math.random() * 100000);

const argsOf = (ctx) =>
  (ctx.message?.text || "").split(/\s+/).slice(1).join(" ").trim();

const cut = (s, n) => {
  const str = String(s ?? "").trim();
  return str.length > n ? str.slice(0, n - 1) + "…" : str;
};

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function parseJson(text) {
  const clean = String(text).replace(/```json|```/g, "").trim();
  const start = clean.indexOf("{");
  const end = clean.lastIndexOf("}");
  if (start === -1 || end === -1) throw new Error("JSON topilmadi");
  return JSON.parse(clean.slice(start, end + 1));
}

function friendlyError(err) {
  if (err?.userMessage) return err.userMessage;
  const msg = String(err?.message || "");
  if (err?.status === 429 || msg.includes("429") || msg.includes("RESOURCE_EXHAUSTED")) {
    return "⏳ Limit vaqtincha tugadi. Bir ozdan keyin qayta urinib ko'ring.";
  }
  return "❌ Xatolik yuz berdi. Iltimos, birozdan so'ng qayta urinib ko'ring.";
}

async function askMessages(ctx, messages, options = {}) {
  const { preferred, allowed } = await getProviderChoice(ctx.chat.id);
  const { text } = await askAI(messages, preferred, {
    system: options.system ?? FUN_SYSTEM,
    json: options.json,
    temperature: options.temperature ?? 1,
    allowed,
  });
  return text;
}

const ask = (ctx, prompt, options = {}) =>
  askMessages(ctx, [{ role: "user", content: prompt, image: options.image }], options);

// Bir foydalanuvchi uchun bir vaqtda bitta so'rov + "yozmoqda..." belgisi
async function guarded(ctx, fn) {
  const chatId = ctx.chat.id;
  if (busy.has(chatId)) {
    if (ctx.callbackQuery) await ctx.answerCbQuery("⏳ Biroz kuting...").catch(() => { });
    else await ctx.reply("⏳ Oldingi so'rov bajarilmoqda, biroz kuting.");
    return;
  }
  busy.add(chatId);
  if (ctx.callbackQuery) ctx.answerCbQuery().catch(() => { });
  await ctx.sendChatAction("typing").catch(() => { });
  const typing = setInterval(() => ctx.sendChatAction("typing").catch(() => { }), 4000);
  try {
    await fn();
  } catch (err) {
    console.error("Funksiya xatosi:", err?.message || err);
    await ctx.reply(friendlyError(err)).catch(() => { });
  } finally {
    clearInterval(typing);
    busy.delete(chatId);
  }
}
// Limitni yechadi; limit tugagan bo'lsa paywall ko'rsatadi.
// fn xato bersa yoki false qaytarsa, yechilgan limit qaytariladi.
async function withQuota(ctx, feature, fn) {
  const chatId = ctx.chat.id;
  if (!(await consume(chatId, feature))) {
    await sendPaywall(ctx, await getAccess(chatId), feature);
    return;
  }
  try {
    if ((await fn()) === false) await refund(chatId, feature);
  } catch (err) {
    await refund(chatId, feature).catch(() => { });
    throw err;
  }
}

const removeKeyboard = (ctx) =>
  ctx.editMessageReplyMarkup({ inline_keyboard: [] }).catch(() => { });

// ---------- 1. Hazil va mem ----------

async function sendJoke(ctx, topic) {
  const text = await ask(
    ctx,
    `${topic ? `Mavzu: ${topic}. ` : ""}Bitta qisqa, kulgili hazil (latifa) ayt. ` +
    `Har safar yangi bo'lsin (tasodifiy raqam: ${rand()}).`
  );
  await ctx.reply(
    cut(text, 4000),
    Markup.inlineKeyboard([[Markup.button.callback("😂 Yana hazil", "joke:more")]])
  );
}

const memeTextPrompt = (situation) =>
  `Quyidagi vaziyat/matn asosida mem g'oyasi yarat: "${situation}"\n\n` +
  `Format:\n` +
  `🖼 Shablon: (mashhur mem formatlaridan birini nomla va qisqa tasvirla, masalan "Drake", "Distracted Boyfriend")\n` +
  `⬆️ Yuqori matn: ...\n` +
  `⬇️ Pastki matn: ...\n\n` +
  `Keyin yana 2 ta muqobil yozuv varianti ber. Tasodifiy raqam: ${rand()}.`;

const memeImagePrompt = (caption) =>
  `Bu rasm uchun mem yozuvlari yarat.${caption ? ` Foydalanuvchi izohi: "${caption}".` : ""}\n\n` +
  `Format:\n` +
  `📸 Rasmda: (bir jumlada nima ko'rinyapti)\n` +
  `😂 1) Yuqori: ... | Pastki: ...\n` +
  `😂 2) Yuqori: ... | Pastki: ...\n` +
  `😂 3) Yuqori: ... | Pastki: ...\n\n` +
  `Rasmdagi odamlarni taniysan deb ism aytma va tashqi ko'rinishini mazax qilma; ` +
  `vaziyat, ifoda va kontekstga qarab hazil qil.`;

// ---------- 2. Musiqa va kitob tavsiyasi ----------

const MUSIC = {
  pop: "Pop", rok: "Rok", rep: "Rep / Hip-hop",
  klassik: "Klassik", uzbek: "O'zbek estradasi", lofi: "Lo-fi / Chill",
};
const BOOKS = {
  fantastika: "Fantastika", detektiv: "Detektiv", roman: "Roman",
  rivojlanish: "Shaxsiy rivojlanish", tarix: "Tarixiy", uzbek: "O'zbek adabiyoti",
};

function genreKeyboard(type, map) {
  const entries = Object.entries(map);
  const rows = [];
  for (let i = 0; i < entries.length; i += 2) {
    rows.push(
      entries.slice(i, i + 2).map(([id, label]) =>
        Markup.button.callback(label, `rec:${type}:${id}`)
      )
    );
  }
  return Markup.inlineKeyboard(rows);
}

async function recommend(ctx, type, genre) {
  const isMusic = type === "m";
  const prompt = isMusic
    ? `"${genre}" janrida tinglash uchun 5 ta musiqa tavsiya qil. Har biri uchun: ` +
    `Ijrochi — Nomi (yili, bilsang). Ostida bitta qisqa jumlada nega tinglash kerakligini yoz. `
    : `"${genre}" janrida o'qish uchun 5 ta kitob tavsiya qil. Har biri uchun: ` +
    `Muallif — Nomi (yili, bilsang). Ostida bitta qisqa jumlada nima haqida va nega o'qishga arzishini yoz. `;
  const text = await ask(
    ctx,
    prompt +
    "Faqat haqiqatan mavjud, tanilgan asarlarni yoz; ishonching komil bo'lmasa yozma. " +
    (isMusic ? "Qo'shiq matnlarini keltirma. " : "") +
    `Tasodifiy raqam: ${rand()}.`,
    { temperature: 0.8 }
  );
  await ctx.reply(cut(text, 4000));
}

// ---------- 3. Viktorina va zakovat (Telegram quiz so'rovnomasi) ----------

const QUIZ_SYSTEM =
  "Siz viktorina tuzuvchisiz. FAQAT bitta JSON obyekt qaytaring, boshqa matn yozmang: " +
  '{"question": "savol (200 belgigacha)", "options": ["4 ta qisqa variant, har biri 60 belgigacha"], ' +
  '"correct": 0, "explanation": "qisqa izoh (150 belgigacha)"}. ' +
  "\"correct\" to'g'ri variantning indeksi (0 dan boshlab). Faqat bitta to'g'ri javob bo'lsin. " +
  "O'zbek tilida (lotin yozuvida) yozing.";

function validateQuiz(d) {
  if (!d || typeof d.question !== "string" || !Array.isArray(d.options) || d.options.length < 2) {
    throw new Error("noto'g'ri format");
  }
  const options = d.options.slice(0, 4).map((o) => cut(o, 100));
  const correct = Number(d.correct);
  if (!Number.isInteger(correct) || correct < 0 || correct >= options.length) {
    throw new Error("correct noto'g'ri");
  }
  const correctText = options[correct];
  const shuffled = shuffle(options); // AI ko'pincha to'g'ri javobni bir joyga qo'yadi
  return {
    question: cut(d.question, 300),
    options: shuffled,
    correct: shuffled.indexOf(correctText),
    explanation: cut(d.explanation || "", 190),
  };
}

async function sendQuiz(ctx, kind, topic) {
  const isLogic = kind === "zakovat";
  const prompt = isLogic
    ? `Qiziqarli mantiqiy savol (zakovat, topishmoq yoki mantiqiy masala) tuz${topic ? `, mavzu: ${topic}` : ""}. ` +
    `Qiyinligi o'rtacha bo'lsin. Tasodifiy raqam: ${rand()} (oldingilardan farqli bo'lsin).`
    : `${topic ? `"${topic}" mavzusida` : "Umumiy bilim bo'yicha"} qiziqarli viktorina savoli tuz. ` +
    `Qiyinligi o'rtacha bo'lsin. Tasodifiy raqam: ${rand()} (oldingilardan farqli bo'lsin).`;

  let data;
  for (let attempt = 0; attempt < 2 && !data; attempt++) {
    const raw = await ask(ctx, prompt, { json: true, system: QUIZ_SYSTEM });
    try {
      data = validateQuiz(parseJson(raw));
    } catch (e) {
      console.error("Viktorina JSON xatosi:", e.message);
    }
  }
  if (!data) throw new Error("Savol tayyorlab bo'lmadi");

  const kb = Markup.inlineKeyboard([
    [Markup.button.callback("➡️ Keyingi savol", `next:${kind}`)],
  ]);
  await ctx.replyWithQuiz(data.question, data.options, {
    correct_option_id: data.correct,
    explanation: data.explanation || undefined,
    reply_markup: kb.reply_markup,
  });
}

// ---------- 4. Matnli mini-kvest ----------

const MAX_STEPS = 6;

const QUEST_THEMES = {
  sarguzasht: "🏝 Orol sarguzashti",
  detektiv: "🕵️ Detektiv",
  kosmos: "🚀 Kosmos",
  sehr: "🧙 Sehrli o'rmon",
  qal: "🏰 Qadimiy qal'a",
};

const QUEST_SYSTEM =
  "Siz matnli kvest (interaktiv hikoya) olib boruvchisiz. O'zbek tilida (lotin yozuvida) yozing. " +
  "Har javobda FAQAT bitta JSON obyekt qaytaring: " +
  '{"story": "voqea davomi, 3-5 jonli jumla", "choices": ["variant 1", "variant 2", "variant 3"], "ended": false}. ' +
  "choices: 2-3 ta, har biri 40 belgigacha. Foydalanuvchi tanloviga mos ravishda voqea rivojlansin. " +
  'Kvest yakunlanganda "ended": true, "choices": [] qiling va story da yakuniy xulosa bering. ' +
  "Mazmun hamma yoshga mos, yengil bo'lsin.";

async function questTurn(ctx, quest, choiceText) {
  const step = quest.step + 1;
  const last = step >= MAX_STEPS;

  const userMsg =
    (choiceText
      ? `Foydalanuvchi tanlovi: "${choiceText}". Bu ${step}-qadam.`
      : `Mavzu: ${quest.theme}. Kvestni boshla. Bu 1-qadam.`) +
    (last ? " Bu oxirgi qadam: kvestni yakunla (ended: true)." : "");

  const messages = [
    ...quest.turns.map((t) => ({ role: t.role, content: t.content })),
    { role: "user", content: userMsg },
  ];

  let data;
  for (let attempt = 0; attempt < 2 && !data; attempt++) {
    const raw = await askMessages(ctx, messages, { json: true, system: QUEST_SYSTEM });
    try {
      const d = parseJson(raw);
      if (typeof d.story !== "string" || !d.story.trim()) throw new Error("story yo'q");
      data = d;
    } catch (e) {
      console.error("Kvest JSON xatosi:", e.message);
    }
  }
  if (!data) throw new Error("Kvest davomini tayyorlab bo'lmadi");

  const story = cut(data.story, 3500);
  const choices = Array.isArray(data.choices)
    ? data.choices.map((c) => cut(c, 50)).filter(Boolean).slice(0, 3)
    : [];
  const ended = last || data.ended === true || choices.length < 2;

  if (ended) {
    await Quest.deleteOne({ chatId: quest.chatId });
    await ctx.reply(`${story}\n\n🏁 Kvest yakunlandi! Yangi kvest uchun /kvest ni bosing.`);
    return;
  }

  quest.turns.push({ role: "user", content: userMsg }, { role: "assistant", content: story });
  quest.turns = quest.turns.slice(-14);
  quest.step = step;
  quest.choices = choices;
  await quest.save();

  await ctx.reply(
    story,
    Markup.inlineKeyboard(choices.map((c, i) => [Markup.button.callback(c, `q:${i}`)]))
  );
}

async function startQuest(ctx, theme) {
  const quest = await Quest.findOneAndUpdate(
    { chatId: ctx.chat.id },
    { theme, step: 0, turns: [], choices: [] },
    { upsert: true, new: true }
  );
  await questTurn(ctx, quest, null);
}

// ---------- 5. Rasm yaratish (Cloudflare Workers AI, FLUX) ----------

const IMAGE_PROMPT_SYSTEM =
  "You write prompts for a text-to-image model (FLUX). Convert the user's request (any language) " +
  "into ONE vivid English prompt of 25-60 words: subject, setting, style, lighting. " +
  "Do not ask for text or letters inside the image. " +
  "If the request is sexual, graphically violent, hateful, unsafe for minors, or asks for a realistic image " +
  "of a real identifiable person, reply with exactly: BLOCKED. Output only the prompt.";

const IMAGE_COOLDOWN_MS = 15_000;
const lastImageAt = new Map();

async function sendImage(ctx, description) {
  const chatId = ctx.chat.id;

  // Foydalanuvchi tavsifi o'zbekcha bo'lishi mumkin, FLUX esa inglizcha promptda yaxshi ishlaydi
  const enhanced = (
    await askMessages(ctx, [{ role: "user", content: description }], {
      system: IMAGE_PROMPT_SYSTEM,
      temperature: 0.7,
    })
  ).trim();

  if (/^BLOCKED\b/i.test(enhanced)) {
    await ctx.reply("🚫 Bu so'rov bo'yicha rasm yarata olmayman. Boshqa mavzu yozib ko'ring.");
    return;
  }

  // Limit faqat rasm chiqishi aniq bo'lganda yechiladi
  await withQuota(ctx, "image", async () => {
    await ctx.sendChatAction("upload_photo").catch(() => {});
    const buffer = await generateImage(enhanced);
    const access = await getAccess(chatId);
    await ctx.replyWithPhoto(
      { source: buffer },
      { caption: cut(`🎨 ${description}\n\n🎟 Bugun qoldi: ${leftOf(access, "image")}/${access.tier.limits.image}`, 900) }
    );
  });
}
// ---------- 6. Taqdimot (PowerPoint .pptx) ----------

const PRES_SYSTEM =
  "Siz taqdimot (prezentatsiya) tuzuvchisiz. FAQAT bitta JSON obyekt qaytaring: " +
  '{"title": "taqdimot nomi", "subtitle": "bir jumlalik izoh", "slides": [' +
  '{"title": "qisqa sarlavha (40 belgigacha)", "bullets": ["3-4 ta qisqa band, har biri 90 belgigacha"], ' +
  '"notes": "spikerga 2-3 jumlalik izoh"}]}. ' +
  "Slaydlar mantiqiy tartibda bo'lsin: kirish, asosiy qismlar, oxirgi slayd - xulosa. " +
  "Taqdimot tili mavzu yozilgan tilda bo'lsin (odatda o'zbek, lotin yozuvi). " +
  "Aniq bilmagan raqam, sana va faktlarni to'qib chiqarmang.";

async function sendPresentation(ctx, topic, requested) {
  const { tier } = await getAccess(ctx.chat.id);
  const count = Math.min(requested, tier.maxSlides); // tarif bo'yicha slaydlar chegarasi
  const prompt =
    `Mavzu: "${topic}". Sarlavha slaydisidan tashqari aynan ${count} ta mazmunli slayd tuz ` +
    `(oxirgisi xulosa bo'lsin).`;

  let deck;
  for (let attempt = 0; attempt < 2 && !deck; attempt++) {
    const raw = await ask(ctx, prompt, { json: true, system: PRES_SYSTEM, temperature: 0.8 });
    try {
      deck = normalizeDeck(parseJson(raw), count);
    } catch (e) {
      console.error("Taqdimot JSON xatosi:", e.message);
    }
  }
  if (!deck) throw new Error("Taqdimot tayyorlab bo'lmadi");

  await ctx.sendChatAction("upload_document").catch(() => { });
  const buffer = await buildPresentation(deck);
  const filename =
    (topic.replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "taqdimot") + ".pptx";

  await ctx.replyWithDocument(
    { source: buffer, filename },
    { caption: cut(`📊 ${deck.title}\n${deck.slides.length + 1} ta slayd. PowerPoint yoki Google Slides'da tahrirlashingiz mumkin.` + (count < requested ? `\n(${tier.title} tarifida eng ko'pi ${tier.maxSlides} slayd)` : ""), 900) }
  );
}

// ---------- 7. Havola orqali musiqa / kino topish ----------

const LINK_SYSTEM =
  "Siz musiqa va kino bo'yicha ekspertsiz. Sizga ijtimoiy tarmoq havolasidan olingan ochiq ma'lumot " +
  "(sarlavha, muallif, tavsif) beriladi. Vazifa: bu video/post qaysi qo'shiq yoki film/serialga tegishli ekanini aniqlash. " +
  "Faqat berilgan ma'lumotga va ishonchli bilimingizga tayaning. Agar nom aniq bo'lmasa, found=false qiling va hech narsani to'qib chiqarmang. " +
  "Taxmin bo'lsa confidence ni \"past\" deb belgilang. FAQAT JSON qaytaring: " +
  '{"found": true, "type": "music|movie|series|other", "title": "nomi", "artist": "ijrochi yoki rejissyor (bo\'lmasa bo\'sh)", ' +
  '"year": "yil (bilmasangiz bo\'sh)", "summary": "1-2 jumla, o\'zbek tilida", "confidence": "yuqori|o\'rta|past", ' +
  '"note": "qisqa eslatma (bo\'lmasa bo\'sh)"}.';

const TYPE_ICON = { music: "🎵", movie: "🎬", series: "📺", other: "🔗" };

async function analyzeLink(ctx, { url, platform, hint }) {
  const info = await fetchLinkInfo(url, platform);

  if (!info.title && !info.description) {
    await ctx.reply(
      `🔗 ${platform.label} havolasidan ochiq ma'lumot ololmadim (video yopiq bo'lishi yoki sayt ruxsat bermasligi mumkin).\n\n` +
      "Agar nomini bilsangiz yoki qo'shiq so'zlaridan/sahnadan bir parcha eslasangiz, yozib yuboring, topishga yordam beraman."
    );
    return false; // ma'lumot yo'q: limit yechilmaydi
  }

  const prompt =
    `Platforma: ${platform.label}\nHavola: ${url}\n` +
    `Sarlavha: ${info.title || "(yo'q)"}\nMuallif/kanal: ${info.author || "(yo'q)"}\n` +
    `Tavsif: ${info.description || "(yo'q)"}\n` +
    (hint ? `Foydalanuvchi izohi: ${cut(hint, 300)}\n` : "");

  let data;
  for (let attempt = 0; attempt < 2 && !data; attempt++) {
    const raw = await ask(ctx, prompt, { json: true, system: LINK_SYSTEM, temperature: 0.3 });
    try {
      data = parseJson(raw);
    } catch (e) {
      console.error("Havola JSON xatosi:", e.message);
    }
  }
  if (!data) throw new Error("Havolani tahlil qilib bo'lmadi");

  if (data.found !== true || !data.title) {
    await ctx.reply(
      "🤷 Bu havoladan qo'shiq yoki kino nomini aniq topa olmadim.\n\n" +
      `Ko'ringan ma'lumot: ${cut(info.title || info.description, 200)}\n\n` +
      "Eslatma: Instagram va TikTok'da videodagi musiqa nomi odatda ochiq ma'lumot sifatida berilmaydi. " +
      "Ijrochi, qo'shiq so'zlaridan parcha yoki sahna tavsifini yozsangiz, topishga harakat qilaman."
    );
    return;
  }

  const type = ["music", "movie", "series"].includes(data.type) ? data.type : "other";
  const head = [data.title, data.artist].filter(Boolean).join(" — ") + (data.year ? ` (${data.year})` : "");
  const lines = [
    `${TYPE_ICON[type]} ${cut(head, 200)}`,
    data.summary ? `\n📝 ${cut(data.summary, 400)}` : "",
    `\n🔎 Ishonchlilik: ${data.confidence || "o'rta"}`,
    data.note ? `ℹ️ ${cut(data.note, 200)}` : "",
    "\nAI xato qilishi mumkin, tugmalar orqali tekshirib ko'ring.",
  ].filter(Boolean);

  const buttons = searchButtons({ type, title: data.title, artist: data.artist });
  const extra = buttons.length
    ? Markup.inlineKeyboard([buttons.map((b) => Markup.button.url(b.label, b.url))])
    : undefined;
  await ctx.reply(lines.join("\n"), extra);
}

// ---------- Ro'yxatdan o'tkazish ----------

export function registerFeatures(bot) {
  // Taqdimot
  bot.command(["prezentatsiya", "ppt", "slayd"], (ctx) => {
    const raw = argsOf(ctx);
    if (!raw) {
      return ctx.reply(
        "📊 Taqdimot yaratish uchun mavzuni yozing, masalan:\n" +
        "/prezentatsiya Quyosh tizimi\n" +
        "/prezentatsiya Sun'iy intellekt 8   (oxiridagi raqam - slaydlar soni, 3 dan 10 gacha)"
      );
    }
    let topic = raw;
    let count = 6;
    const m = raw.match(/^(.*\S)\s+(\d{1,2})$/);
    if (m) {
      topic = m[1];
      count = Math.min(10, Math.max(3, Number(m[2])));
    }
    return guarded(ctx, () => withQuota(ctx, "presentation", () => sendPresentation(ctx, cut(topic, 200), count)));
  });

  // Havola yuborilsa (YouTube, Instagram, TikTok va h.k.) musiqa/kinoni aniqlaymiz
  bot.on("text", async (ctx, next) => {
    const text = ctx.message.text;
    if (text.startsWith("/")) return next();
    const found = findSupportedUrl(text);
    if (!found) return next();
    return guarded(ctx, () => withQuota(ctx, "link", () => analyzeLink(ctx, found)));
  });

  // Rasm yaratish
  bot.command(["rasm", "image"], async (ctx) => {
    const description = argsOf(ctx);
    if (!description) {
      return ctx.reply(
        "🎨 Rasm yaratish uchun tavsif yozing, masalan:\n" +
          "/rasm quyosh botayotgan paytda tog' ustida turgan oq ot\n\n" +
          "Limit va tariflar: /obuna"
      );
    }
    if (!config.imageEnabled) {
      return ctx.reply(
        "🎨 Rasm yaratish hali sozlanmagan. .env fayliga CLOUDFLARE_ACCOUNT_ID va " +
          "CLOUDFLARE_API_TOKEN ni kiriting (README da yo'riqnoma bor)."
      );
    }
    const access = await getAccess(ctx.chat.id);
    if (leftOf(access, "image") <= 0) return sendPaywall(ctx, access, "image");

    const wait = IMAGE_COOLDOWN_MS - (Date.now() - (lastImageAt.get(ctx.chat.id) || 0));
    if (wait > 0) {
      return ctx.reply(`⏳ Yangi rasm uchun ${Math.ceil(wait / 1000)} soniya kuting.`);
    }
    lastImageAt.set(ctx.chat.id, Date.now());
    return guarded(ctx, () => sendImage(ctx, cut(description, 500)));
  });

  // Hazil
  bot.command("hazil", (ctx) => guarded(ctx, () => sendJoke(ctx, argsOf(ctx))));
  bot.action("joke:more", (ctx) => guarded(ctx, () => sendJoke(ctx, "")));

  // Mem (matn asosida)
  bot.command("mem", (ctx) => {
    const text = argsOf(ctx);
    if (!text) {
      return ctx.reply(
        "🖼 Mem yaratish:\n" +
        "• Rasm yuboring (xohlasangiz izoh yozing), men mem yozuvlarini yozib beraman.\n" +
        "• Yoki matn bilan: /mem dushanba kuni ertalab"
      );
    }
    return guarded(ctx, () =>
      withQuota(ctx, "meme", async () => {
        const out = await ask(ctx, memeTextPrompt(cut(text, 300)));
        await ctx.reply(cut(out, 4000));
      })
    );
  });

  // Mem (rasm asosida)
  bot.on("photo", (ctx) =>
    guarded(ctx, () =>
      withQuota(ctx, "meme", async () => {
        const photo = ctx.message.photo.at(-1);
        const link = await ctx.telegram.getFileLink(photo.file_id);
        const res = await fetch(link.href);
        if (!res.ok) throw new Error("Rasmni yuklab bo'lmadi");
        const data = Buffer.from(await res.arrayBuffer()).toString("base64");
        const caption = cut(ctx.message.caption || "", 300);
        const out = await ask(ctx, memeImagePrompt(caption), {
          image: { mimeType: "image/jpeg", data },
        });
        await ctx.reply(cut(out, 4000));
      })
    )
  );

  // Musiqa va kitob
  bot.command("musiqa", (ctx) => {
    const genre = argsOf(ctx);
    if (!genre) {
      return ctx.reply("🎵 Janrni tanlang yoki o'zingiz yozing (masalan: /musiqa jaz):", genreKeyboard("m", MUSIC));
    }
    return guarded(ctx, () => recommend(ctx, "m", cut(genre, 60)));
  });
  bot.command("kitob", (ctx) => {
    const genre = argsOf(ctx);
    if (!genre) {
      return ctx.reply("📚 Janrni tanlang yoki o'zingiz yozing (masalan: /kitob komiks):", genreKeyboard("b", BOOKS));
    }
    return guarded(ctx, () => recommend(ctx, "b", cut(genre, 60)));
  });
  bot.action(/^rec:(m|b):(\w+)$/, (ctx) => {
    const [, type, id] = ctx.match;
    const label = (type === "m" ? MUSIC : BOOKS)[id];
    if (!label) return ctx.answerCbQuery();
    return guarded(ctx, () => recommend(ctx, type, label));
  });

  // Viktorina va zakovat
  bot.command("viktorina", (ctx) =>
    guarded(ctx, () => withQuota(ctx, "quiz", () => sendQuiz(ctx, "viktorina", cut(argsOf(ctx), 60))))
  );
  bot.command("zakovat", (ctx) =>
    guarded(ctx, () => withQuota(ctx, "quiz", () => sendQuiz(ctx, "zakovat", cut(argsOf(ctx), 60))))
  );
  bot.action(/^next:(viktorina|zakovat)$/, (ctx) =>
    guarded(ctx, () =>
      withQuota(ctx, "quiz", async () => {
        await removeKeyboard(ctx);
        await sendQuiz(ctx, ctx.match[1], "");
      })
    )
  );
  // Kvest
  bot.command("kvest", (ctx) => {
    const theme = argsOf(ctx);
    if (!theme) {
      const rows = Object.entries(QUEST_THEMES).map(([id, label]) => [
        Markup.button.callback(label, `qs:${id}`),
      ]);
      return ctx.reply(
        "🗺 Kvest mavzusini tanlang yoki o'zingiz yozing (masalan: /kvest dengiz qaroqchilari):",
        Markup.inlineKeyboard(rows)
      );
    }
    return guarded(ctx, () => withQuota(ctx, "quest", () => startQuest(ctx, cut(theme, 60))));
  });
  bot.action(/^qs:(\w+)$/, (ctx) => {
    const theme = QUEST_THEMES[ctx.match[1]];
    if (!theme) return ctx.answerCbQuery();
    return guarded(ctx, () =>
      withQuota(ctx, "quest", async () => {
        await removeKeyboard(ctx);
        await startQuest(ctx, theme);
      })
    );
  });
  bot.action(/^q:(\d)$/, (ctx) =>
    guarded(ctx, async () => {
      const quest = await Quest.findOne({ chatId: ctx.chat.id });
      const choice = quest?.choices?.[Number(ctx.match[1])];
      if (!choice) {
        await ctx.reply("Bu kvest tugagan yoki eskirgan. Yangisini boshlash: /kvest");
        return;
      }
      await removeKeyboard(ctx);
      await ctx.reply(`👉 Siz tanladingiz: ${choice}`);
      await questTurn(ctx, quest, choice);
    })
  );
}
