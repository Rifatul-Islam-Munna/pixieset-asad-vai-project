import { test } from "node:test";
import assert from "node:assert/strict";
import {
  GALLERY_FONT_CATEGORIES,
  GALLERY_FONT_OPTIONS,
  GALLERY_FONT_SAMPLES,
  galleryFontSample,
  resolveGalleryFontFamily,
  resolveCoverFontFamily,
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
