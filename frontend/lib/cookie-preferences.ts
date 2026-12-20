export const COOKIE_PREFERENCES_KEY = "gallerista-cookie-preferences";
export const COOKIE_PREFERENCES_VERSION = 1;
export const COOKIE_PREFERENCES_MAX_AGE = 180 * 24 * 60 * 60 * 1000;

export type CookieChoices = {
  analytics: boolean;
  support: boolean;
  translation: boolean;
};

export const NO_OPTIONAL_COOKIES: CookieChoices = { analytics: false, support: false, translation: false };
export const ALL_OPTIONAL_COOKIES: CookieChoices = { analytics: true, support: true, translation: true };

export function serializeCookieChoices(choices: CookieChoices, now = Date.now()) {
  return JSON.stringify({ version: COOKIE_PREFERENCES_VERSION, expiresAt: now + COOKIE_PREFERENCES_MAX_AGE, ...choices });
}

export function parseCookieChoices(raw: string | null, now = Date.now()): CookieChoices | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    if (
      value?.version !== COOKIE_PREFERENCES_VERSION ||
      typeof value.expiresAt !== "number" ||
      !Number.isFinite(value.expiresAt) ||
      value.expiresAt <= now ||
      value.expiresAt > now + COOKIE_PREFERENCES_MAX_AGE ||
      typeof value.analytics !== "boolean" ||
      typeof value.support !== "boolean" ||
      typeof value.translation !== "boolean"
    ) return null;
    return { analytics: value.analytics, support: value.support, translation: value.translation };
  } catch {
    return null;
  }
}

export function withdrewCookieChoices(before: CookieChoices | null, after: CookieChoices) {
  return !!before && ((before.analytics && !after.analytics) || (before.support && !after.support) || (before.translation && !after.translation));
}

export function marketingCookieRoute(pathname: string, hostname: string, rootDomain: string) {
  const host = hostname.toLowerCase();
  const mainHost = host === rootDomain || host === `www.${rootDomain}` || host === "localhost" || host === "127.0.0.1";
  if (!mainHost) return false;
  return pathname === "/" || /^\/(?:pricing|blog|info)(?:\/|$)/.test(pathname);
}

export function cookieNoticeVisible(pathname: string) {
  return !/^\/(?:admin|dashboard|login|register|forgot-password|api)(?:\/|$)/.test(pathname);
}

export function shouldClearOptionalCookie(name: string, choices: CookieChoices) {
  return (!choices.analytics && /^(?:_ga(?:_|$)|_gid$|_gat(?:_|$)|_gcl_)/.test(name)) ||
    (!choices.support && /^cw_(?:conversation$|user_)/.test(name)) ||
    (!choices.translation && name === "googtrans");
}
