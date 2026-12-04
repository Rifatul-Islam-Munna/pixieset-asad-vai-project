import test from "node:test";
import assert from "node:assert/strict";
import { collectionEmailAudience, selectedAudienceEmails } from "../lib/collection-email-audience.ts";
import { dashboardHelpForPath, collectionMarketingHelp } from "../lib/dashboard-help.ts";

const scope = { collectionId: "gallery-a", name: "Wedding", publicLink: "https://example.test/wedding", allowedEmails: ["CLIENT@example.test"], clientEmails: ["client@example.test", "assigned@example.test"] };
const registrations = [
  { collectionId: "gallery-a", email: "subscriber@example.test", marketingOptIn: true, source: "popup" },
  { collectionId: "gallery-a", email: "visitor@example.test", marketingOptIn: false, source: "favorite", sources: ["email-registration", "favorite"] },
  { collectionId: "gallery-b", email: "other@example.test", marketingOptIn: true, source: "email-registration" },
  { collectionId: "gallery-a", email: "invalid", marketingOptIn: true },
];
const addresses = (contacts) => contacts.map((contact) => contact.email);

test("marketing subscribers are opted in and restricted to the chosen collection", () => {
  assert.deepEqual(addresses(collectionEmailAudience(scope, registrations, "subscribers")), ["subscriber@example.test"]);
});

test("email access group contains assigned and registered clients, normalized and deduplicated", () => {
  assert.deepEqual(addresses(collectionEmailAudience(scope, registrations, "access")), ["assigned@example.test", "client@example.test", "visitor@example.test"]);
});

test("participants include relevant activity addresses but not other gallery records or anonymous downloads", () => {
  assert.deepEqual(addresses(collectionEmailAudience(scope, registrations, "participants", ["download@example.test", "Unknown", "CLIENT@example.test"])), ["assigned@example.test", "client@example.test", "download@example.test", "subscriber@example.test", "visitor@example.test"]);
});

test("sending excludes recipients no longer in the selected group", () => {
  const allowed = collectionEmailAudience(scope, registrations, "subscribers");
  assert.deepEqual(selectedAudienceEmails(["other@example.test", "SUBSCRIBER@example.test", "subscriber@example.test", "visitor@example.test"], allowed), ["subscriber@example.test"]);
});

test("help follows page and campaign context", () => {
  assert.equal(dashboardHelpForPath("/dashboard/client-gallery/email-templates").title, "Email Templates");
  assert.equal(dashboardHelpForPath("/dashboard/client-gallery/collections/abc").title, "Manage a collection");
  assert.equal(dashboardHelpForPath("/dashboard/client-gallery/collections/abc", true).title, "Send an email");
  assert.equal(dashboardHelpForPath("/dashboard/client-gallery/settings/branding").title, "Branding");
  assert.equal(dashboardHelpForPath("/dashboard/studio-management/home").title, "Studio Manager");
  assert.ok(collectionMarketingHelp().steps.some((step) => step.includes("Marketing subscribers")));
});
