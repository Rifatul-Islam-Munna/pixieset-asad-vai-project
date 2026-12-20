import test from "node:test";
import assert from "node:assert/strict";
import { suggestHomepageSubdomain, homepageSubdomainError, homepagePinError, homepagePinForCreate } from "../lib/homepage-subdomain.ts";
import { resolveTemplateStudioName } from "../lib/template-studio-name.ts";
import { collectionShareSiteSlug, publicCollectionUrl } from "../lib/public-site-url.ts";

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
  for (const invalid of ["", "123", "01234567890", "abcdef", "123 456"]) {
    assert.ok(homepagePinError(true, invalid));
    assert.throws(() => homepagePinForCreate(true, invalid), /4 to 10 digits/);
  }
  for (const valid of ["0123", "01234", "012345", "0123456", "01234567", "012345678", "0123456789"]) {
    assert.equal(homepagePinError(true, valid), "");
    assert.equal(homepagePinForCreate(true, valid), valid);
  }
  assert.equal(homepagePinForCreate(true, "012345"), "012345");
  assert.equal(homepagePinForCreate(true, "12345678"), "12345678");
});

function setPublicRoot(context, value) {
  const previous = process.env.NEXT_PUBLIC_ROOT_DOMAIN;
  process.env.NEXT_PUBLIC_ROOT_DOMAIN = value;
  context.after(() => {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_ROOT_DOMAIN;
    else process.env.NEXT_PUBLIC_ROOT_DOMAIN = previous;
  });
}

test("gallery links use the assigned enabled website and keep the main site for older galleries", (context) => {
  setPublicRoot(context, "https://gallerista.app");
  const homepage = {
    enabled: true,
    slug: "main-studio",
    sites: [
      { id: "paused", slug: "paused", enabled: false },
      { id: "weddings", slug: "wedding-studio", enabled: true },
    ],
  };
  const site = collectionShareSiteSlug(homepage, ["paused", "weddings"]);
  assert.equal(publicCollectionUrl(site, "spring-wedding", "https://gallerista.app"), "https://wedding-studio.gallerista.app/spring-wedding");
  assert.equal(collectionShareSiteSlug(homepage), "main-studio");
  assert.equal(collectionShareSiteSlug(homepage, ["main", "weddings"]), "main-studio");
  assert.equal(collectionShareSiteSlug(homepage, ["paused", "removed"]), "");
});

test("deployed gallery links use the Gallerista hostname when only the server knows the routing root", (context) => {
  setPublicRoot(context, "http://localhost:3000");
  assert.equal(publicCollectionUrl("studio", "portraits", "https://app.gallerista.app"), "https://studio.gallerista.app/portraits");
  assert.equal(publicCollectionUrl("studio", "portraits", "http://localhost:3000"), "http://localhost:3000/collection/studio/portraits");
});
