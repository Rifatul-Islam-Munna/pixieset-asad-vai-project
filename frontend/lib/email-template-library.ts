import type { EmailTemplateItem } from "./home-cms";
import { resolveTemplateStudioName } from "./template-studio-name";

/** The server owns the list of saved templates, including an empty list. */
export function savedEmailTemplates(rows: readonly { localId: string; name: string; data: EmailTemplateItem }[]): EmailTemplateItem[] {
  return rows.map((row) => ({ ...row.data, id: row.localId, name: row.data.name || row.name, source: "user" }));
}

export function createEmailTemplateDraft(source?: EmailTemplateItem): EmailTemplateItem {
  const blank: EmailTemplateItem = {
    id: "", name: "New email template", subject: "", previewText: "", title: "",
    message: "", buttonText: "View Gallery", buttonLink: "Collection URL",
    buttonColor: "#6337d8", footerText: "", image: "", eyebrowText: "Client Gallery",
    showBranding: true, showImage: true, useBrandColor: true,
    category: "Gallery Delivery", language: "English", updatedAt: "Draft", source: "user",
  };
  if (!source) return blank;
  return {
    ...blank,
    ...source,
    studioName: source.source === "user" ? resolveTemplateStudioName(source) || undefined : undefined,
    blockOrder: source.blockOrder?.slice(),
  };
}

export function prepareEmailTemplateSave(draft: EmailTemplateItem, defaultStudio: string, existingId: string | undefined, newId: string, updatedAt: string): EmailTemplateItem {
  const name = draft.name.trim();
  const subject = draft.subject.replace(/[\r\n]+/g, " ").trim();
  if (!name) throw new Error("Enter a template name.");
  if (!subject || subject.length > 180) throw new Error("Enter an email subject (up to 180 characters).");
  if (String(draft.image || "").startsWith("blob:")) throw new Error("Upload the hero image again before saving.");
  return {
    ...draft,
    id: existingId || newId,
    name, subject,
    studioName: resolveTemplateStudioName(draft, defaultStudio),
    title: draft.title.trim() || subject,
    source: "user",
    sourceTemplateId: draft.source === "admin" ? draft.id : draft.sourceTemplateId,
    updatedAt,
  };
}
