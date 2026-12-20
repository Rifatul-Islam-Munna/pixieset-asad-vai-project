import { test } from "node:test";
import assert from "node:assert/strict";
import { publicStoreScope } from "../lib/tenant-host.ts";

process.env.ROOT_DOMAIN = "gallerista.test";
const req = (query, headers) => new Request("https://internal.test/api/public-print-store/gallery" + query, { headers });

test("a secondary forwarded host keeps its tenant for catalog, quote, and checkout", () => {
  const headers = { host: "origin.internal", "x-forwarded-host": "Weddings.Gallerista.Test:443" };
  assert.equal(publicStoreScope(req("", headers), true), "?siteSlug=weddings");
  assert.equal(publicStoreScope(req("?siteSlug=weddings", headers)), "?siteSlug=weddings");
  assert.equal(publicStoreScope(req("?siteSlug=main", headers)), null);
});

test("a centralized gallery URL passes the page's secondary tenant", () => {
  const headers = { host: "gallerista.test" };
  assert.equal(publicStoreScope(req("?siteSlug=weddings", headers), true), "?siteSlug=weddings");
  assert.equal(publicStoreScope(req("", headers), true), null);
  assert.equal(publicStoreScope(req("?siteSlug=two%2Fsites", headers)), null);
});

test("standard domains preserve legacy requests and platform hosts are not tenants", () => {
  assert.equal(publicStoreScope(req("", { host: "www.gallerista.test" })), "");
  assert.equal(publicStoreScope(req("", { host: "support.gallerista.test" }), true), null);
  assert.equal(publicStoreScope(req("", { host: "studio.gallerista.test", "x-forwarded-host": "origin.internal" })), "?siteSlug=studio");
});
