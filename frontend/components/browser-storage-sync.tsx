"use client";

import { useEffect } from "react";
import { browserStorageReady, flushBrowserStorage, handleBrowserStorageEvent } from "@/lib/browser-storage.mjs";

export function BrowserStorageSync() {
  useEffect(() => {
    void browserStorageReady();
    const flush = () => { void flushBrowserStorage(); };
    const reconnect = () => { void browserStorageReady({ refresh: true }).then(flush); };
    const visibility = () => { if (document.visibilityState === "hidden") flush(); };
    window.addEventListener("online", reconnect);
    window.addEventListener("pagehide", flush);
    window.addEventListener("storage", handleBrowserStorageEvent);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.removeEventListener("online", reconnect);
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("storage", handleBrowserStorageEvent);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);
  return null;
}
