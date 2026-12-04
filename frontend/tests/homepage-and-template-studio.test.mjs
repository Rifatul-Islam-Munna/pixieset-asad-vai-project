import test from "node:test";
import assert from "node:assert/strict";
import { suggestHomepageSubdomain, homepageSubdomainError } from "../lib/homepage-subdomain.ts";
import { resolveTemplateStudioName } from "../lib/template-studio-name.ts";

test("new site names generate valid host labels", () => {
  assert.equal(suggestHomepageSubdomain(" Wedding Photography! "), "wedding-photography");
  assert.equal(suggestHomepageSubdomain("Studio / 2026"), "studio-2026");
  assert.equal(suggestHomepageSubdomain("a".repeat(62) + " - More"), "a".repeat(62));
  assert.equal(homepageSubdomainError("wedding-photography"), "");
});

test("reject reserved, duplicate, malformed and empty subdomains", () => {
  for (const invalid of ["", "api", "-site", "site-", "site.com", "a".repeat(64), "taken"]) {
    assert.ok(homepageSubdomainError(invalid, ["taken"]));
  }
});

test("saved template name overrides global branding and account display name", () => {
  assert.equal(resolveTemplateStudioName({ studioName: " My Photo Studio " }, "Old Studio", "Account"), "My Photo Studio");
  assert.equal(resolveTemplateStudioName({ studioName: " " }, "Old Studio", "Account"), "Old Studio");
  assert.equal(resolveTemplateStudioName(undefined, "", "Account"), "Account");
  assert.equal(resolveTemplateStudioName({ studioName: "A".repeat(150) }).length, 120);
});
