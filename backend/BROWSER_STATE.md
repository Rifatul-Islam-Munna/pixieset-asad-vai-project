# Browser state persistence

Deploy frontend and backend together. `BrowserStateModule` uses the existing MongoDB connection; no new environment variables or dependencies are required. Mongoose creates the collection and TTL index through the existing auto-index setting.

The frontend calls the same-origin `/api/browser-state` route. A GET establishes a host-only HttpOnly cookie (`Secure` on HTTPS, `SameSite=Lax`, 30 days). PUT requires that cookie and an exact same-origin Origin header. The proxy forwards the session and origin to the backend; the database identity is their SHA-256 digest. Authentication cookies are forwarded only server-to-server. API responses and service-worker handling never cache state.

Guarded browser storage provides an optional cache. The frontend hydrates before restoring carts, favorites, access details, language, consent, notification state and preview/download handoffs. Existing public browser values migrate when the server has no copy. Local edits win over an in-flight hydration response. Writes are serialized, and explicit redirects flush pending writes. Cleared values remain tombstones until expiration so stale caches cannot restore them. Reconnecting retries unsaved state.

Private document previews, mail/download handoffs and notification state require a verified account. Entries are isolated by account within the browser session. Private values remain in memory and on the authenticated server, never in unscoped browser storage. Account changes clear the previous account's in-memory values.

Retention: public preferences, carts and favorites 30 days; pending checkout 7 days; gallery access and session-scoped entries at most 24 hours; mail/download handoffs 30 minutes; document previews and save notifications 5 minutes. Expired entries are excluded on reads even before MongoDB's TTL cleanup runs. Each session permits 160 entries and 6 MB total, with 600 KB per public value or 4 MB per authenticated private value. Prices and access permissions remain validated by their existing server endpoints.

Anonymous recovery requires the first-party session cookie. If the browser rejects all cookies as well as both storage APIs, state can remain in memory for the current page session, but cannot be identified after a reload. Private browsing also discards the browser's identity when that private session ends; no fingerprinting or URL-carried session credentials are used.
