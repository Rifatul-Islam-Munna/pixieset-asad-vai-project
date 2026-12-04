import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "./template-studio-name" && context.parentURL?.endsWith("/email-template-library.ts")) {
      return nextResolve(specifier + ".ts", context);
    }
    return nextResolve(specifier, context);
  },
});
const { createEmailTemplateDraft, prepareEmailTemplateSave, savedEmailTemplates } = await import("../lib/email-template-library.ts");

test("new templates inherit the user's studio name and persist independently", () => {
  const draft = createEmailTemplateDraft();
  draft.subject = "  Wedding photos  ";
  const saved = prepareEmailTemplateSave(draft, "My Studio", undefined, "tpl-1", "Today");
  assert.equal(saved.studioName, "My Studio");
  assert.equal(saved.subject, "Wedding photos");
  assert.equal(saved.id, "tpl-1");
  assert.equal(saved.source, "user");
  assert.equal(saved.title, "Wedding photos");
  assert.equal(draft.id, "");
});

test("pre-built templates are copied without inheriting another studio's name", () => {
  const original = { ...createEmailTemplateDraft(), id: "built-in", source: "admin", studioName: "Other Studio", blockOrder: ["branding"], subject: "Delivery" };
  const draft = createEmailTemplateDraft(original);
  assert.equal(draft.studioName, undefined);
  draft.studioName = "Custom Studio";
  draft.blockOrder.push("message");
  const saved = prepareEmailTemplateSave(draft, "Account Studio", undefined, "tpl-copy", "Today");
  assert.equal(saved.id, "tpl-copy");
  assert.equal(saved.sourceTemplateId, "built-in");
  assert.equal(saved.studioName, "Custom Studio");
  assert.equal(original.studioName, "Other Studio");
  assert.deepEqual(original.blockOrder, ["branding"]);
});

test("editing a saved template keeps its id and explicit studio name, and reset restores the account default", () => {
  const original = { ...createEmailTemplateDraft(), id: "saved", subject: "Gallery", studioName: "Saved Brand" };
  const draft = createEmailTemplateDraft(original);
  assert.equal(draft.studioName, "Saved Brand");
  draft.studioName = "Updated Brand";
  const saved = prepareEmailTemplateSave(draft, "Account Studio", "saved", "ignored", "Today");
  assert.equal(saved.id, "saved");
  assert.equal(saved.studioName, "Updated Brand");
  draft.studioName = undefined;
  assert.equal(prepareEmailTemplateSave(draft, "Account Studio", "saved", "ignored", "Today").studioName, "Account Studio");
});

test("database rows determine saved template identities, including the empty list", () => {
  assert.deepEqual(savedEmailTemplates([]), []);
  const saved = savedEmailTemplates([{ localId: "owner-id", name: "Stored", data: { ...createEmailTemplateDraft(), id: "wrong-id", source: "admin", studioName: "Studio" } }]);
  assert.equal(saved[0].id, "owner-id");
  assert.equal(saved[0].source, "user");
  assert.equal(saved[0].studioName, "Studio");
});

test("invalid or non-persistable drafts cannot be saved", () => {
  const draft = createEmailTemplateDraft();
  assert.throws(() => prepareEmailTemplateSave(draft, "Studio", undefined, "id", "Today"), /subject/);
  draft.subject = "Hello";
  draft.image = "blob:temporary";
  assert.throws(() => prepareEmailTemplateSave(draft, "Studio", undefined, "id", "Today"), /Upload/);
});
