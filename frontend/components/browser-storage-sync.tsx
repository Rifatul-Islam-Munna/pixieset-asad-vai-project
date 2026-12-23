"use client";

import { useEffect } from "react";
import { browserStorageReady, flushBrowserStorage, handleBrowserStorageEvent } from "@/lib/browser-storage.mjs";

export function BrowserStorageSync() {
  useEffect(() => {
    void browserStorageReady();
    const flush = () => { void flushBrowserStorage(); };
    const reconnect = () => { void browserStorageReady({ refresh: true }).then(flush); };
    const visibility = () => { if (document.visibilityState === "hidden") flush(); else reconnect(); };
    const restore = (event: PageTransitionEvent) => { if (event.persisted) reconnect(); };
    window.addEventListener("online", reconnect);
    window.addEventListener("focus", reconnect);
    window.addEventListener("pageshow", restore);
    window.addEventListener("pagehide", flush);
    window.addEventListener("storage", handleBrowserStorageEvent);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.removeEventListener("online", reconnect);
      window.removeEventListener("focus", reconnect);
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("storage", handleBrowserStorageEvent);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);
  return null;
}
