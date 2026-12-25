import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import {
  ALL_OPTIONAL_COOKIES, COOKIE_PREFERENCES_MAX_AGE, NO_OPTIONAL_COOKIES,
  cookieNoticeVisible, marketingCookieRoute, parseCookieChoices, serializeCookieChoices,
  shouldClearOptionalCookie, withdrewCookieChoices,
} from "../lib/cookie-preferences.ts";

test("consent defaults to off and refuses invalid or expired data", () => {
  assert.deepEqual(NO_OPTIONAL_COOKIES, { analytics: false, translation: false });
  assert.equal(parseCookieChoices(null), null);
  assert.equal(parseCookieChoices("{"), null);
  assert.equal(parseCookieChoices('{"version":1,"expiresAt":1,"analytics":"yes"}'), null);
  const start = 1000;
  const serialized = serializeCookieChoices(ALL_OPTIONAL_COOKIES, start);
  assert.deepEqual(parseCookieChoices(serialized, start + COOKIE_PREFERENCES_MAX_AGE - 1), ALL_OPTIONAL_COOKIES);
  assert.equal(parseCookieChoices(serialized, start + COOKIE_PREFERENCES_MAX_AGE), null);
});

test("each purpose persists independently and withdrawal is detected", () => {
  const translationOnly = { ...NO_OPTIONAL_COOKIES, translation: true };
  assert.deepEqual(parseCookieChoices(serializeCookieChoices(translationOnly, 1000), 1020), translationOnly);
  assert.equal(withdrewCookieChoices(ALL_OPTIONAL_COOKIES, translationOnly), true);
  assert.equal(withdrewCookieChoices(translationOnly, ALL_OPTIONAL_COOKIES), false);
  assert.equal(withdrewCookieChoices(null, NO_OPTIONAL_COOKIES), false);
});

test("previous choices stay valid and the old support flag no longer controls consent", () => {
  const legacy = { version: 1, expiresAt: 2000, analytics: false, translation: false };
  for (const support of [false, true]) {
    assert.deepEqual(parseCookieChoices(JSON.stringify({ ...legacy, support }), 1000), NO_OPTIONAL_COOKIES);
  }
  assert.equal(withdrewCookieChoices({ ...NO_OPTIONAL_COOKIES, support: true }, { ...NO_OPTIONAL_COOKIES, support: false }), false);
});

test("platform marketing tags do not start on tenant, admin or transaction URLs", () => {
  assert.equal(marketingCookieRoute("/", "www.gallerista.app", "gallerista.app"), true);
  assert.equal(marketingCookieRoute("/blog/example", "gallerista.app", "gallerista.app"), true);
  assert.equal(marketingCookieRoute("/", "studio.gallerista.app", "gallerista.app"), false);
  for (const pathname of ["/admin", "/login", "/track-order/access/123", "/studio", "/studio/payment/123", "/collection/owner/gallery/checkout"]) {
    assert.equal(marketingCookieRoute(pathname, "gallerista.app", "gallerista.app"), false);
  }
  assert.equal(cookieNoticeVisible("/admin"), false);
  assert.equal(cookieNoticeVisible("/portraits/store"), true);
});

test("revocation removes known optional cookie names, not session or language cookies", () => {
  for (const name of ["_ga", "_ga_TEST", "_gid", "_gcl_aw", "googtrans"]) {
    assert.equal(shouldClearOptionalCookie(name, NO_OPTIONAL_COOKIES), true, name);
    assert.equal(shouldClearOptionalCookie(name, ALL_OPTIONAL_COOKIES), false, name);
  }
  for (const name of ["user", "access_token", "home_language", "gallery_session", "cw_conversation", "cw_user_abc"]) {
    assert.equal(shouldClearOptionalCookie(name, NO_OPTIONAL_COOKIES), false, name);
  }
});

test("all three public GA mounts are consent-gated and gallery view tracking defaults off", () => {
  const read = (file) => readFileSync(new URL(file, import.meta.url), "utf8");
  for (const file of ["../app/home/[slug]/page.tsx", "../app/collection/[name]/[galary]/page.tsx", "../app/collection/[name]/[galary]/favorites/page.tsx"]) {
    assert.match(read(file), /<ConsentedGoogleAnalytics /);
    assert.doesNotMatch(read(file), /<GoogleAnalytics /);
  }
  assert.match(read("../components/dashboard/public-gallery-view-tracker.tsx"), /if \(!analytics\) return;/);
});
