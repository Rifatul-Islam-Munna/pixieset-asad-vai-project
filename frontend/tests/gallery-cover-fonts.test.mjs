import { test } from "node:test";
import assert from "node:assert/strict";
import {
  GALLERY_FONT_CATEGORIES,
  GALLERY_FONT_OPTIONS,
  GALLERY_FONT_SAMPLES,
  galleryFontSample,
  resolveGalleryFontFamily,
  resolveCoverFontFamily,
  containsGreek,
  normalizeCoverText,
} from "../lib/gallery-fonts.ts";

test("Greek cover font choices are available with actual Greek samples", () => {
  assert.ok(GALLERY_FONT_CATEGORIES.includes("Greek"));
  const fonts = GALLERY_FONT_OPTIONS.filter((font) => font.categories.includes("Greek"));
  assert.ok(fonts.some((font) => font.name === "Noto Sans"));
  assert.ok(fonts.some((font) => font.name === "Noto Serif"));
  assert.match(galleryFontSample("Greek"), /[\u0370-\u03ff]/);
  assert.equal(GALLERY_FONT_SAMPLES.Greek, galleryFontSample("Greek"));
});

test("built-in Greek families reference the loaded font variables", () => {
  assert.match(resolveGalleryFontFamily("Noto Sans", "sans-serif"), /var\(--font-greek-sans\)/);
  assert.match(resolveGalleryFontFamily("Noto Serif", "serif"), /var\(--font-greek-serif\)/);
});

test("other uploaded font names and gallery fallback remain supported", () => {
  assert.ok(GALLERY_FONT_CATEGORIES.includes("Other"));
  assert.equal(resolveGalleryFontFamily("", "Georgia, serif"), "Georgia, serif");
  assert.equal(resolveGalleryFontFamily("Wedding Handmade", "Georgia, serif"), '"Wedding Handmade", Georgia, serif');
  assert.equal(resolveGalleryFontFamily("Noto Serif", "Georgia, serif", true), '"Noto Serif", Georgia, serif');
});


test("every new Greek cover font uses its own loaded webfont variable before fallback", () => {
  const expected = {
    "GFS Didot": "--font-cover-didot",
    "GFS Neohellenic": "--font-cover-neohellenic",
    "Fira Sans": "--font-cover-fira",
    "Roboto": "--font-cover-roboto",
    "Noto Serif Display": "--font-cover-serif-display",
  };
  for (const [name, variable] of Object.entries(expected)) {
    assert.ok(GALLERY_FONT_OPTIONS.find((font) => font.name === name)?.categories.includes("Greek"));
    assert.ok(resolveCoverFontFamily(name, "Georgia, serif").startsWith("var(" + variable + "),"));
  }
  assert.equal(resolveCoverFontFamily("Custom Greek", "Georgia, serif", true), '"Custom Greek", var(--font-greek-serif), Georgia, serif');
  assert.equal(resolveCoverFontFamily("", "Georgia, serif"), "Georgia, var(--font-greek-serif), serif");
});

test("Greek cover text prefers complete Greek-capable webfonts, including accents and extended Greek", () => {
  const greek = "\u0393\u03ac\u03bc\u03bf\u03c2 \u03ba\u03b1\u03b9 \u1f08\u03b3\u03ac\u03c0\u03b7";
  assert.equal(containsGreek(greek), true);
  assert.equal(normalizeCoverText("\u03b1\u0301"), "\u03ac");
  for (const name of ["Alegreya", "EB Garamond", "Inter", "Noto Serif", "GFS Didot", "GFS Neohellenic"]) {
    const option = GALLERY_FONT_OPTIONS.find(f => f.name === name);
    assert.ok(option.categories.includes("Greek"));
    assert.ok(resolveCoverFontFamily(name, "Georgia, serif", false, greek).startsWith(option.family + ","));
  }
  assert.ok(resolveCoverFontFamily("Georgia", "Georgia, serif", false, greek).startsWith("var(--font-greek-serif),"));
  assert.ok(resolveCoverFontFamily("Manrope", "Arial, sans-serif", false, greek).startsWith("var(--font-greek-sans),"));
  assert.ok(resolveCoverFontFamily("Roboto", "Georgia, serif", false, greek).startsWith("var(--font-greek-sans),"));
  assert.ok(resolveCoverFontFamily("Roboto", "Georgia, serif", false, "\u0393\u03ac\u03bc\u03bf\u03c2").startsWith("var(--font-cover-roboto),"));
  assert.ok(resolveCoverFontFamily("Custom", "Georgia, serif", true, greek).startsWith('"Custom", var(--font-greek-serif)'));
});
