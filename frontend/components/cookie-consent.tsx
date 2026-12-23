"use client";

import { BROWSER_STORAGE_EVENT, browserStorageReady, flushBrowserStorage, localStore, readBrowserCookie, writeBrowserCookie } from "@/lib/browser-storage.mjs";

import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { GoogleAnalytics, GoogleTagManager } from "@next/third-parties/google";
import { ChatwootWidget } from "@/components/chatwoot-widget";
import { GoogleTranslate } from "@/components/translation/google-translate";
import type { HomeLanguage } from "@/lib/home-cms";
import {
  ALL_OPTIONAL_COOKIES, COOKIE_PREFERENCES_KEY, NO_OPTIONAL_COOKIES,
  cookieNoticeVisible, marketingCookieRoute, parseCookieChoices, serializeCookieChoices,
  shouldClearOptionalCookie, withdrewCookieChoices, type CookieChoices,
} from "@/lib/cookie-preferences";

const Preferences = createContext<CookieChoices>(NO_OPTIONAL_COOKIES);
const OpenCookieSettings = createContext<(() => void) | null>(null);
const preferenceEvent = "gallerista:cookie-preferences";
let inMemoryChoice: string | null = null;
let optionalVendorMounted = false;

const copy = {
  en: { settings: "Cookie settings", accept: "Accept optional", reject: "Reject optional", save: "Save choices", details: "Choose by purpose", policy: "Cookie policy", necessary: "Strictly necessary storage stays on.", analytics: "Analytics", support: "Support chat", translation: "Google translation" },
  gr: { settings: "Ρυθμίσεις cookies", accept: "Αποδοχή προαιρετικών", reject: "Απόρριψη προαιρετικών", save: "Αποθήκευση επιλογών", details: "Επιλογή ανά σκοπό", policy: "Πολιτική cookies", necessary: "Η απολύτως απαραίτητη αποθήκευση παραμένει ενεργή.", analytics: "Αναλυτικά στοιχεία", support: "Συνομιλία υποστήριξης", translation: "Μετάφραση Google" },
};

const purposes = ["analytics", "support", "translation"] as const;
const readServer = () => undefined;

function readBrowser() {
  try { return localStore.getItem(COOKIE_PREFERENCES_KEY) ?? inMemoryChoice; }
  catch { return inMemoryChoice; }
}

function clearOptionalCookies(choices: CookieChoices, rootDomain: string) {
  const names = readBrowserCookie().split(";").map((item) => item.split("=")[0]?.trim()).filter((name) => name && shouldClearOptionalCookie(name, choices));
  const host = window.location.hostname.toLowerCase();
  const domains = new Set([host, ...(rootDomain && (host === rootDomain || host.endsWith(`.${rootDomain}`)) ? [rootDomain] : [])]);
  for (const name of names) {
    writeBrowserCookie(`${name}=; Path=/; Max-Age=0; SameSite=Lax`);
    for (const domain of domains) writeBrowserCookie(`${name}=; Domain=${domain}; Path=/; Max-Age=0; SameSite=Lax`);
  }
}

function subscribe(listener: () => void) {
  window.addEventListener(preferenceEvent, listener);
  const onState = (event: Event) => {
    if ((event as CustomEvent<{ key: string }>).detail?.key === COOKIE_PREFERENCES_KEY) listener();
  };
  window.addEventListener(BROWSER_STORAGE_EVENT, onState);
  const onStorage = (event: StorageEvent) => {
    if (event.key !== COOKIE_PREFERENCES_KEY && event.key !== null) return;
    inMemoryChoice = null;
    if (optionalVendorMounted && withdrewCookieChoices(parseCookieChoices(event.oldValue), parseCookieChoices(event.newValue) ?? NO_OPTIONAL_COOKIES)) {
      void flushBrowserStorage().finally(() => window.location.reload());
      return;
    }
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(preferenceEvent, listener);
    window.removeEventListener(BROWSER_STORAGE_EVENT, onState);
    window.removeEventListener("storage", onStorage);
  };
}

export function useCookieChoices() {
  return useContext(Preferences);
}

export function CookieSettingsButton({ language }: { language: HomeLanguage }) {
  const open = useContext(OpenCookieSettings);
  return (
    <button type="button" onClick={open ?? undefined} className="rounded-lg border border-neutral-500 px-4 py-3 text-sm font-semibold hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-2">
      {copy[language].settings}
    </button>
  );
}

function MarkVendorMounted() {
  useEffect(() => { optionalVendorMounted = true; }, []);
  return null;
}

export function ConsentedGoogleAnalytics({ gaId }: { gaId: string }) {
  const { analytics } = useCookieChoices();
  // Do not put checkout, signed order links, or other transaction routes in this component.
  if (!analytics || !/^G-[A-Z0-9]+$/i.test(gaId)) return null;
  return <><MarkVendorMounted /><GoogleAnalytics gaId={gaId} /></>;
}

export function CookieConsent({
  children, gtmId, rootDomain, language, banner,
}: {
  children: ReactNode;
  gtmId: string;
  rootDomain: string;
  language: HomeLanguage;
  banner: { title: string; message: string };
}) {
  const pathname = usePathname();
  const raw = useSyncExternalStore(subscribe, readBrowser, readServer);
  const [storageLoaded, setStorageLoaded] = useState(false);
  useEffect(() => {
    let active = true;
    void browserStorageReady().then(() => { if (active) setStorageLoaded(true); });
    return () => { active = false; };
  }, []);
  const loaded = raw !== undefined && storageLoaded;
  const choices = loaded ? parseCookieChoices(raw ?? null) : null;
  const [open, setOpen] = useState(false);
  const [customizing, setCustomizing] = useState(false);
  const [draft, setDraft] = useState<CookieChoices>(NO_OPTIONAL_COOKIES);
  const t = copy[language];
  const isMarketing = loaded && marketingCookieRoute(pathname, window.location.hostname, rootDomain);
  const hasOptionalSiteVendor =
    (gtmId && isMarketing && choices?.analytics) || (isMarketing && choices?.support) || (choices?.translation && cookieNoticeVisible(pathname));
  const noticeVisible = loaded && cookieNoticeVisible(pathname);
  const onPolicyPage = pathname === "/legal/cookies" || pathname === "/legal/cookies/";

  function save(next: CookieChoices) {
    const updated = serializeCookieChoices(next);
    inMemoryChoice = updated;
    try { localStore.setItem(COOKIE_PREFERENCES_KEY, updated); } catch { /* Keep the selection for this document. */ }
    clearOptionalCookies(next, rootDomain);
    if (optionalVendorMounted && withdrewCookieChoices(choices, next)) {
      // Previously executed scripts cannot be safely unloaded by React.
      void flushBrowserStorage().finally(() => window.location.reload());
      return;
    }
    window.dispatchEvent(new Event(preferenceEvent));
    setOpen(false);
    setCustomizing(false);
  }

  const buttonStyle = "min-h-11 rounded-lg border border-neutral-500 px-4 py-2 text-sm font-semibold text-neutral-950 transition hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-950";

  return (
    <Preferences.Provider value={choices ?? NO_OPTIONAL_COOKIES}>
      {hasOptionalSiteVendor && <MarkVendorMounted />}
      {gtmId && isMarketing && choices?.analytics && <GoogleTagManager gtmId={gtmId} />}
      {isMarketing && choices?.support && <ChatwootWidget />}
      {choices?.translation && cookieNoticeVisible(pathname) && <GoogleTranslate />}
      <OpenCookieSettings.Provider value={() => setOpen(true)}>
        {children}
      </OpenCookieSettings.Provider>
      {noticeVisible && (!choices || (open && onPolicyPage)) && (
        <section role="region" aria-label={t.settings} className="fixed inset-x-3 bottom-3 z-[70] max-h-[88dvh] overflow-y-auto rounded-2xl border border-neutral-300 bg-white p-4 text-neutral-950 shadow-xl sm:inset-x-auto sm:bottom-5 sm:left-5 sm:w-[27rem] sm:p-5">
          <div className="flex items-start justify-between gap-4">
            <h2 className="text-lg font-bold">{banner.title}</h2>
            {choices && <button type="button" aria-label={language === "gr" ? "Κλείσιμο" : "Close"} onClick={() => { setOpen(false); setCustomizing(false); }} className="rounded-md border px-2 py-1">×</button>}
          </div>
          <p className="mt-2 whitespace-pre-line text-sm leading-6">{banner.message}</p>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            <a className="underline underline-offset-4" href={`/legal/cookies?lang=${language}`}>{t.policy}</a>
            <button type="button" aria-expanded={customizing} aria-controls="gallerista-cookie-categories" className="underline underline-offset-4" onClick={() => { setDraft(choices ?? NO_OPTIONAL_COOKIES); setCustomizing(!customizing); }}>{t.details}</button>
          </div>
          {customizing && (
            <div id="gallerista-cookie-categories" className="mt-4 grid gap-2 rounded-lg bg-neutral-50 p-3 text-sm">
              <p>{t.necessary}</p>
              {purposes.map((purpose) => (
                <label key={purpose} className="flex min-h-8 items-center justify-between gap-4 font-medium">
                  {t[purpose]}
                  <input type="checkbox" checked={draft[purpose]} onChange={(event) => setDraft({ ...draft, [purpose]: event.target.checked })} />
                </label>
              ))}
              <button type="button" className={buttonStyle} onClick={() => save(draft)}>{t.save}</button>
            </div>
          )}
          <div className="mt-4 grid grid-cols-2 gap-2">
            <button type="button" className={buttonStyle} onClick={() => save(NO_OPTIONAL_COOKIES)}>{t.reject}</button>
            <button type="button" className={buttonStyle} onClick={() => save(ALL_OPTIONAL_COOKIES)}>{t.accept}</button>
          </div>
        </section>
      )}
    </Preferences.Provider>
  );
}
