export const GALLERY_FONT_CATEGORIES = ["English", "Greek", "Cyrillic", "Deutsch", "Arabic", "Other"] as const;
export type GalleryFontCategory = (typeof GALLERY_FONT_CATEGORIES)[number];

export type GalleryFontOption = {
  name: string;
  family: string;
  categories: GalleryFontCategory[];
};

export const GALLERY_FONT_SAMPLES: Record<GalleryFontCategory, string> = {
  English: "Beautiful Stories",
  Greek: "Όμορφες Ιστορίες",
  Cyrillic: "Красивые истории",
  Deutsch: "Schöne Geschichten",
  Arabic: "قصص جميلة",
  Other: "Aa · 123",
};

export const GALLERY_FONT_OPTIONS: GalleryFontOption[] = [
  { name: "Manrope", family: "var(--font-sans)", categories: ["English", "Greek", "Deutsch"] },
  { name: "Noto Sans", family: "var(--font-greek-sans)", categories: ["English", "Greek", "Cyrillic", "Deutsch"] },
  { name: "Noto Serif", family: "var(--font-greek-serif)", categories: ["English", "Greek", "Cyrillic", "Deutsch"] },
  { name: "Alegreya", family: "var(--font-cover-alegreya)", categories: ["Greek", "English", "Cyrillic", "Deutsch"] },
  { name: "EB Garamond", family: "var(--font-cover-garamond)", categories: ["Greek", "English", "Cyrillic", "Deutsch"] },
  { name: "Inter", family: "var(--font-cover-inter)", categories: ["Greek", "English", "Cyrillic", "Deutsch"] },
  { name: "GFS Didot", family: "var(--font-cover-didot)", categories: ["Greek", "English"] },
  { name: "GFS Neohellenic", family: "var(--font-cover-neohellenic)", categories: ["Greek", "English"] },
  { name: "Fira Sans", family: "var(--font-cover-fira)", categories: ["Greek", "English", "Cyrillic", "Deutsch"] },
  { name: "Roboto", family: "var(--font-cover-roboto)", categories: ["Greek", "English", "Cyrillic", "Deutsch"] },
  { name: "Noto Serif Display", family: "var(--font-cover-serif-display)", categories: ["Greek", "English", "Cyrillic", "Deutsch"] },
  { name: "Noto Sans Arabic", family: "var(--font-arabic-sans)", categories: ["Arabic"] },
  { name: "Noto Naskh Arabic", family: "var(--font-arabic-serif)", categories: ["Arabic"] },
  { name: "Georgia", family: "Georgia", categories: ["English", "Deutsch"] },
  { name: "Times New Roman", family: "'Times New Roman'", categories: ["English", "Greek", "Cyrillic", "Deutsch"] },
  { name: "Arial", family: "Arial", categories: ["English", "Greek", "Cyrillic", "Deutsch", "Arabic"] },
  { name: "Helvetica", family: "Helvetica", categories: ["English", "Deutsch"] },
];

export function resolveGalleryFontFamily(name: string | undefined, fallback: string, uploaded = false) {
  const clean = String(name ?? "").trim();
  if (!clean) return fallback;
  const uploadedFamily = `"${clean.replace(/["\\]/g, "")}", ${fallback}`;
  if (uploaded) return uploadedFamily;
  const builtIn = GALLERY_FONT_OPTIONS.find((font) => font.name === clean);
  return builtIn ? `${builtIn.family}, ${fallback}` : uploadedFamily;
}

export function galleryFontSample(category: GalleryFontCategory | "All") {
  return category === "All" ? GALLERY_FONT_SAMPLES.English : GALLERY_FONT_SAMPLES[category];
}

export function containsGreek(value: string) {
  return /[\u0370-\u03ff\u1f00-\u1fff]/u.test(value);
}

/** Normalize decomposed accented Greek before shaping or measuring. */
export function normalizeCoverText(value: string) {
  return value.normalize("NFC");
}

/** Greek uses a deterministic bundled face rather than mixing OS-dependent glyphs. */
export function resolveCoverFontFamily(name: string | undefined, fallback: string, uploaded = false, text = "") {
  const greekFallback = fallback.includes("sans-serif") ? "var(--font-greek-sans)" : "var(--font-greek-serif)";
  if (containsGreek(text)) {
    const option = GALLERY_FONT_OPTIONS.find((font) => font.name === name);
    const hasExtendedGreek = /[\u1f00-\u1fff]/u.test(normalizeCoverText(text));
    if (uploaded && name?.trim()) return resolveGalleryFontFamily(name, greekFallback + ", " + fallback, true);
    const extendedFallback = hasExtendedGreek && ["Manrope", "Roboto"].includes(name || "");
    const resolvedGreekFallback = extendedFallback ? "var(--font-greek-sans)" : greekFallback;
    if (option?.categories.includes("Greek") && option.family.startsWith("var(") && !extendedFallback) {
      return option.family + ", " + greekFallback + ", " + fallback;
    }
    return resolvedGreekFallback + ", " + fallback;
  }
  if (!name?.trim()) {
    const generic = /(?:^|,\s*)(sans-serif|serif|monospace)\s*$/i.exec(fallback);
    return generic ? fallback.slice(0, generic.index).trimEnd() + (generic.index > 0 ? ", " : "") + greekFallback + ", " + generic[1] : fallback + ", " + greekFallback;
  }
  return resolveGalleryFontFamily(name, greekFallback + ", " + fallback, uploaded);
}
