import test from "node:test";
import assert from "node:assert/strict";
import { suggestHomepageSubdomain, homepageSubdomainError, homepagePinError, homepagePinForCreate } from "../lib/homepage-subdomain.ts";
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

test("PIN protection off omits the PIN; on requires a valid PIN including leading zeros", () => {
  assert.equal(homepagePinError(false, ""), "");
  assert.equal(homepagePinForCreate(false, "123456"), undefined);
  for (const invalid of ["", "12345", "123456789", "abcdef", "123 456"]) {
    assert.ok(homepagePinError(true, invalid));
    assert.throws(() => homepagePinForCreate(true, invalid), /6 to 8 digits/);
  }
  assert.equal(homepagePinError(true, "012345"), "");
  assert.equal(homepagePinForCreate(true, "012345"), "012345");
  assert.equal(homepagePinForCreate(true, "12345678"), "12345678");
});
