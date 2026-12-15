// Ijtimoiy tarmoq havolalaridan ochiq ma'lumotni (sarlavha, muallif, tavsif) oladi.
// Xavfsizlik: faqat quyidagi ro'yxatdagi saytlarga murojaat qilinadi (SSRF dan himoya).

const PLATFORMS = [
  { id: "youtube", label: "YouTube", domains: ["youtube.com", "youtu.be", "youtube-nocookie.com"],
    oembed: "https://www.youtube.com/oembed?format=json&url=" },
  { id: "tiktok", label: "TikTok", domains: ["tiktok.com"],
    oembed: "https://www.tiktok.com/oembed?url=" },
  { id: "spotify", label: "Spotify", domains: ["spotify.com"],
    oembed: "https://open.spotify.com/oembed?url=" },
  { id: "soundcloud", label: "SoundCloud", domains: ["soundcloud.com"],
    oembed: "https://soundcloud.com/oembed?format=json&url=" },
  { id: "instagram", label: "Instagram", domains: ["instagram.com", "instagr.am"] },
  { id: "applemusic", label: "Apple Music", domains: ["music.apple.com"] },
];

const hostMatches = (host, domain) => host === domain || host.endsWith("." + domain);

function platformOf(urlStr) {
  let u;
  try {
    u = new URL(urlStr);
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  const host = u.hostname.toLowerCase();
  return PLATFORMS.find((p) => p.domains.some((d) => hostMatches(host, d))) || null;
}

// Xabardan qo'llab-quvvatlanadigan birinchi havolani topadi
export function findSupportedUrl(text) {
  const matches = String(text).match(/https?:\/\/[^\s<>"']+/gi) || [];
  for (const raw of matches) {
    const url = raw.replace(/[)\].,!?;:]+$/, "");
    const platform = platformOf(url);
    if (platform) {
      return { url, platform, hint: String(text).replace(raw, "").trim() };
    }
  }
  return null;
}

const decodeEntities = (s) =>
  String(s)
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

// HTML dan og:title, og:description va <title> ni ajratib oladi
export function parseMeta(html) {
  const meta = {};
  for (const tag of String(html).match(/<meta\b[^>]*>/gi) || []) {
    const attrs = {};
    for (const m of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
      attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? "";
    }
    const key = (attrs.property || attrs.name || "").toLowerCase();
    if (key && attrs.content && !(key in meta)) meta[key] = decodeEntities(attrs.content);
  }
  const titleTag = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return {
    title: meta["og:title"] || meta["twitter:title"] || (titleTag ? decodeEntities(titleTag[1].trim()) : ""),
    description: meta["og:description"] || meta["description"] || meta["twitter:description"] || "",
    siteName: meta["og:site_name"] || "",
  };
}

async function fetchJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`oEmbed ${res.status}`);
  return res.json();
}

// Yo'naltirishlarni (redirect) qo'lda kuzatamiz va har safar domenni tekshiramiz
async function fetchHtml(startUrl) {
  let current = startUrl;
  for (let hop = 0; hop < 4; hop++) {
    if (!platformOf(current)) throw new Error("Ruxsat etilmagan domen");
    const res = await fetch(current, {
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
      headers: {
        // Havola oldindan ko'rish (link preview) botlariga saytlar og: teglarini beradi
        "User-Agent": "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
        "Accept-Language": "en-US,en;q=0.9",
      },
    });
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const loc = res.headers.get("location");
      if (!loc) throw new Error("Yo'naltirish manzili yo'q");
      current = new URL(loc, current).href;
      continue;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.text()).slice(0, 400_000);
  }
  throw new Error("Juda ko'p yo'naltirish");
}

const clean = (s, n) => String(s || "").replace(/\s+/g, " ").trim().slice(0, n);

// Qaytaradi: { title, author, description } (topilmagan maydonlar bo'sh qatorlar)
export async function fetchLinkInfo(url, platform) {
  let title = "";
  let author = "";
  let description = "";

  if (platform.oembed) {
    try {
      const j = await fetchJson(platform.oembed + encodeURIComponent(url));
      title = clean(j.title, 300);
      author = clean(j.author_name, 120);
    } catch (e) {
      console.error(`${platform.label} oEmbed xatosi:`, e.message);
    }
  }

  if (!title) {
    try {
      const m = parseMeta(await fetchHtml(url));
      title = clean(m.title, 300);
      description = clean(m.description, 800);
    } catch (e) {
      console.error(`${platform.label} sahifasini o'qib bo'lmadi:`, e.message);
    }
  }

  // Kirish (login) sahifasiga tushib qolgan bo'lsak, ma'lumot yo'q deb hisoblaymiz
  if (/^(log\s?in|instagram|sign up)\b/i.test(title) && !description) title = "";

  return { title, author, description };
}

// Topilgan nom bo'yicha qidiruv tugmalari
export function searchButtons({ type, title, artist }) {
  const q = [artist, title].filter(Boolean).join(" ").trim();
  if (!q) return [];
  const enc = encodeURIComponent;
  if (type === "music") {
    return [
      { label: "▶️ YouTube", url: `https://www.youtube.com/results?search_query=${enc(q)}` },
      { label: "🎧 Spotify", url: `https://open.spotify.com/search/${enc(q)}` },
      { label: "🔎 Google", url: `https://www.google.com/search?q=${enc(q)}` },
    ];
  }
  return [
    { label: "▶️ Treyler", url: `https://www.youtube.com/results?search_query=${enc(q + " trailer")}` },
    { label: "🎬 IMDb", url: `https://www.imdb.com/find/?q=${enc(q)}` },
    { label: "🔎 Google", url: `https://www.google.com/search?q=${enc(q + " movie")}` },
  ];
}
