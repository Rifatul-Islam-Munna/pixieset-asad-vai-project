export const BROWSER_STORAGE_EVENT: string;
export function privateStorageKey(key: string): boolean;
export function readBrowserCookie(): string;
export function writeBrowserCookie(value: string): void;
export type BrowserStorageClient = {
  local: Storage;
  session: Storage;
  ready(options?: { refresh?: boolean }): Promise<void>;
  flush(): Promise<boolean>;
  refreshValue(area: "local" | "session", key: string): Promise<string | null>;
  externalChange(event: StorageEvent): void;
};
export function createBrowserStorageClient(getWindow?: () => Window | null): BrowserStorageClient;
export const localStore: Storage;
export const sessionStore: Storage;
export const browserStorageReady: BrowserStorageClient["ready"];
export const flushBrowserStorage: BrowserStorageClient["flush"];
export const refreshBrowserValue: BrowserStorageClient["refreshValue"];
export const handleBrowserStorageEvent: BrowserStorageClient["externalChange"];
