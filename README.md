# 🤖 AI Chat Bot (Telegram)

Telegram orqali savollarga javob beradigan va AI yordamida suhbat qiladigan bot.

**Texnologiyalar:** Node.js, Express.js (ixtiyoriy), Telegraf, Google Gemini API, OpenAI API, MongoDB

**Funksiyalar:**
- 💬 Chat (AI javob)
- 🔀 `/model` - Gemini yoki OpenAI ni tanlash (har bir foydalanuvchi uchun alohida saqlanadi)
- 🛟 Tanlangan AI ishlamasa (limit, balans tugagan), bot avtomatik ikkinchisiga o'tadi
- 🕒 Suhbat tarixini MongoDB da saqlash
- ⚡ Tez ishlash, "yozmoqda..." belgisi
- 🧹 `/clear` - tarixni tozalash

## Ishga tushirish

1. Node.js 18+ va MongoDB (lokal yoki Atlas) kerak.
2. Telegramda **@BotFather** orqali bot yarating va token oling.
3. AI kalitlari (kamida bittasi):
   - Gemini (bepul): https://aistudio.google.com/apikey
   - OpenAI (pullik, balans kerak): https://platform.openai.com/api-keys
4. Sozlash:

```bash
npm install
cp .env.example .env     # Windows: copy .env.example .env
# .env faylini to'ldiring
npm start
```

Rivojlantirish rejimida: `npm run dev`

## Loyiha tuzilishi

```
src/
├── index.js              # kirish nuqtasi (MongoDB + Express + bot)
├── bot.js                # Telegraf: buyruqlar, /model, xabarlarni qayta ishlash
├── config.js             # .env sozlamalari va system prompt
├── models/
│   ├── Message.js        # suhbat tarixi
│   └── User.js           # foydalanuvchi tanlagan AI
├── providers/
│   ├── gemini.js         # Gemini so'rovi
│   └── openai.js         # OpenAI so'rovi
└── services/
    ├── ai.js             # AI tanlash + zaxira (fallback)
    ├── history.js        # tarixni saqlash / olish / tozalash
    └── settings.js       # foydalanuvchi sozlamalari
```

## Eslatmalar

- `.env` faylini va API kalitlarni hech kimga bermang, GitHub'ga yuklamang.
- Gemini bepul tarifida limit bor va yuborilgan matnlar Google tomonidan ishlatilishi mumkin.
- OpenAI API ishlashi uchun hisobda balans bo'lishi kerak, aks holda 429 xatosi chiqadi.

## Qo'shimcha funksiyalar

| Buyruq | Vazifasi |
|---|---|
| `/hazil [mavzu]` | Latifa aytadi |
| rasm yuborish | Rasm asosida 3 ta mem yozuvi yozadi (izoh qo'shsangiz, hisobga oladi) |
| `/mem <matn>` | Matn asosida mem shabloni va yozuvlarini taklif qiladi |
| `/musiqa [janr]` | Janr bo'yicha 5 ta musiqa tavsiya qiladi |
| `/kitob [janr]` | Janr bo'yicha 5 ta kitob tavsiya qiladi |
| `/viktorina [mavzu]` | Telegram quiz so'rovnomasi ko'rinishida viktorina |
| `/zakovat` | Mantiqiy savol (quiz ko'rinishida) |
| `/kvest [mavzu]` | Tugmalar orqali tanlov qilinadigan matnli o'yin (6 qadam) |

Eslatmalar:
- Har bir bunday so'rov AI ga alohida murojaat qiladi, ya'ni bepul limitdan sarflaydi.
- Rasm yuborilganda u tanlangan AI (Gemini/OpenAI) ga uzatiladi.
- AI tavsiya qilgan musiqa va kitoblar nomini ishlatishdan oldin tekshirib ko'ring: AI ba'zan mavjud bo'lmagan asarni to'qib qo'yishi mumkin.

## Rasm yaratish (bepul)

`/rasm <tavsif>` buyrug'i Cloudflare Workers AI dagi FLUX.1 schnell modeli orqali rasm yaratadi.
Tavsif o'zbek tilida bo'lishi mumkin, bot uni avtomatik inglizchaga o'giradi.

Sozlash:
1. https://dash.cloudflare.com da bepul akkaunt oching.
2. **Workers AI** bo'limiga kiring va **Use REST API** ni tanlang.
3. U yerdan **Account ID** ni nusxalang va **Create a Workers AI API Token** orqali token yarating.
4. `.env` ga yozing:
   ```
   CLOUDFLARE_ACCOUNT_ID=...
   CLOUDFLARE_API_TOKEN=...
   ```
5. Botni qayta ishga tushiring.

Bepul tarifda kunlik limit bor (Cloudflare "Neurons" bilan o'lchaydi), aniq miqdor Cloudflare sahifasida ko'rinadi.
Bot bir foydalanuvchiga 15 soniyada bittadan rasm yaratadi.

## Taqdimot yaratish

`/prezentatsiya <mavzu> [slaydlar soni]` - AI mavzu bo'yicha rejani tuzadi, bot esa tayyor `.pptx` faylni yuboradi
(sarlavha slaydi, raqamlangan mazmun slaydlari, oxirida xulosa, spikerga izohlar). Slaydlar soni 3 dan 10 gacha, standart 6.
Fayl PowerPoint, Google Slides va Keynote'da ochiladi va tahrirlanadi. Qo'shimcha kalit kerak emas.

## Havola orqali musiqa va kino topish

Botga YouTube, Instagram, TikTok, Spotify, SoundCloud yoki Apple Music havolasini yuboring (xohlasangiz izoh bilan:
"bu qaysi qo'shiq? https://..."). Bot havoladagi ochiq ma'lumotni (sarlavha, muallif, tavsif) o'qiydi va AI yordamida
qo'shiq yoki kino nomini aniqlashga harakat qiladi, so'ng YouTube/Spotify/IMDb qidiruv tugmalarini beradi.

Cheklovlar:
- Bot videodagi **ovozni eshitmaydi**, faqat havoladagi matnli ma'lumotni o'qiydi.
- YouTube, TikTok, Spotify va SoundCloud'da natija yaxshi (sarlavhada nom bo'ladi).
- Instagram'da musiqa nomi odatda ochiq ko'rinmaydi va sahifa ko'pincha kirishni talab qiladi, shuning uchun natija kamroq aniq.
- AI xato qilishi mumkin: har doim tugmalar orqali tekshirib ko'ring.
- Xavfsizlik uchun bot faqat yuqoridagi saytlarga murojaat qiladi, boshqa havolalarni oddiy matn sifatida qabul qiladi.
