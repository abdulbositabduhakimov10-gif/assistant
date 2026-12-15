import PptxGenJS from "pptxgenjs";

const HEAD = "Cambria";
const BODY = "Calibri";

// dark: sarlavha/oxirgi slayd foni, accent: raqam doirasi, onAccent: doira ustidagi matn, tint: kartochka foni
const PALETTES = [
  { dark: "1E2761", accent: "F9A826", onAccent: "1E2761", tint: "EEF2FF", light: "CADCFC" },
  { dark: "1F4D2B", accent: "97BC62", onAccent: "1F4D2B", tint: "EEF5E6", light: "D5E8BD" },
  { dark: "7A2E22", accent: "F2C38B", onAccent: "5A1F16", tint: "FBF1EA", light: "F6DCC8" },
  { dark: "065A82", accent: "02C39A", onAccent: "04303F", tint: "E6F3F8", light: "BFE3F0" },
  { dark: "5A2440", accent: "F2B8A0", onAccent: "431A30", tint: "F9EEF1", light: "EBCBD6" },
];

const clip = (s, n) => {
  const str = String(s ?? "").trim();
  return str.length > n ? str.slice(0, n - 1).trimEnd() + "…" : str;
};

// AI qaytargan JSON ni tekshiradi va tozalaydi
export function normalizeDeck(d, maxSlides) {
  if (!d || typeof d.title !== "string" || !Array.isArray(d.slides)) {
    throw new Error("Taqdimot formati noto'g'ri");
  }
  const slides = d.slides
    .filter((s) => s && typeof s.title === "string" && s.title.trim())
    .slice(0, maxSlides)
    .map((s) => ({
      title: clip(s.title, 60).replace(/[.。]+$/, ""),
      bullets: (Array.isArray(s.bullets) ? s.bullets : [])
        .map((b) => clip(typeof b === "string" ? b : "", 110))
        .filter(Boolean)
        .slice(0, 4),
      notes: clip(s.notes || "", 600),
    }));
  if (slides.length === 0) throw new Error("Slaydlar topilmadi");
  return {
    title: clip(d.title, 100).replace(/[.。]+$/, ""),
    subtitle: clip(d.subtitle || "", 140),
    slides,
  };
}

const titleSize = (t) => (t.length <= 28 ? 32 : t.length <= 45 ? 26 : 22);

export async function buildPresentation(deck, paletteIndex = Math.floor(Math.random() * PALETTES.length)) {
  const P = PALETTES[paletteIndex % PALETTES.length];
  const pres = new PptxGenJS();
  pres.layout = "LAYOUT_16x9"; // 10" x 5.625"
  pres.title = deck.title;
  pres.author = "AI Chat Bot";

  // --- Sarlavha slaydi ---
  const cover = pres.addSlide();
  cover.background = { color: P.dark };
  cover.addShape(pres.ShapeType.ellipse, {
    x: 6.7, y: 1.2, w: 2.9, h: 2.9,
    fill: { color: P.accent, transparency: 15 },
    line: { color: P.accent, width: 0.25 },
  });
  const ct = deck.title;
  cover.addText(ct, {
    x: 0.7, y: 1.1, w: 5.7, h: 2.3,
    fontFace: HEAD, fontSize: ct.length <= 30 ? 40 : ct.length <= 50 ? 34 : 28,
    bold: true, color: "FFFFFF", align: "left", valign: "middle", margin: 0, isTextBox: true,
  });
  if (deck.subtitle) {
    cover.addText(deck.subtitle, {
      x: 0.7, y: 3.55, w: 5.7, h: 0.9,
      fontFace: BODY, fontSize: 18, color: P.light, align: "left", valign: "top", margin: 0, isTextBox: true,
    });
  }

  // --- Mazmun slaydlari ---
  deck.slides.forEach((sl, i) => {
    const isLast = i === deck.slides.length - 1 && deck.slides.length > 1;
    const slide = pres.addSlide();
    slide.background = { color: isLast ? P.dark : "FFFFFF" };

    // Raqam doirasi (har slaydda takrorlanadigan motiv)
    slide.addText(String(i + 1), {
      x: 0.6, y: 0.5, w: 0.75, h: 0.75,
      shape: pres.ShapeType.ellipse, fill: { color: P.accent }, line: { color: P.accent, width: 0.25 },
      fontFace: HEAD, fontSize: 22, bold: true, color: P.onAccent,
      align: "center", valign: "middle", margin: 0, isTextBox: true,
    });

    slide.addText(sl.title, {
      x: 1.6, y: 0.4, w: 7.8, h: 0.95,
      fontFace: HEAD, fontSize: titleSize(sl.title), bold: true,
      color: isLast ? "FFFFFF" : P.dark, align: "left", valign: "middle", margin: 0, isTextBox: true,
    });

    const bullets = sl.bullets;
    if (bullets.length) {
      const useCards = !isLast && bullets.length === 4 && i % 2 === 1;
      if (useCards) {
        bullets.forEach((b, k) => {
          slide.addText(b, {
            x: 0.6 + (k % 2) * 4.6, y: 1.75 + Math.floor(k / 2) * 1.75, w: 4.2, h: 1.55,
            shape: pres.ShapeType.roundRect, rectRadius: 0.1,
            fill: { color: P.tint }, line: { color: P.tint, width: 0.25 },
            fontFace: BODY, fontSize: 17, color: "2B2B2B",
            align: "left", valign: "middle", margin: 12, isTextBox: true,
          });
        });
      } else {
        const runs = bullets.map((b, k) => ({
          text: b,
          options: { bullet: true, breakLine: k < bullets.length - 1 },
        }));
        slide.addText(runs, {
          x: 0.8, y: 1.75, w: 8.4, h: 3.5,
          fontFace: BODY, fontSize: bullets.length <= 3 ? 22 : 20, color: isLast ? "FFFFFF" : "2B2B2B",
          align: "left", valign: "top", paraSpaceAfter: 14, margin: 0, isTextBox: true,
        });
      }
    }

    if (sl.notes) slide.addNotes(sl.notes);
  });

  return pres.write({ outputType: "nodebuffer" });
}
