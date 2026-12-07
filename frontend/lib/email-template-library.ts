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

/** Missing language on older saved templates follows the editor default. */
export function emailTemplateLanguage(template: Pick<EmailTemplateItem, "language">): string {
  return template.language?.trim() || "English";
}

export function savedEmailTemplateLanguages(templates: readonly EmailTemplateItem[]): { language: string; count: number }[] {
  const counts = new Map<string, number>();
  const owned = templates.filter((template) => template.source === "user");
  for (const template of owned) {
    const language = emailTemplateLanguage(template);
    counts.set(language, (counts.get(language) ?? 0) + 1);
  }
  return [{ language: "All", count: owned.length }, ...Array.from(counts, ([language, count]) => ({ language, count })).sort((a, b) => a.language.localeCompare(b.language))];
}

export function filterSavedEmailTemplates(templates: readonly EmailTemplateItem[], language: string, search: string): EmailTemplateItem[] {
  const term = search.trim().toLowerCase();
  return templates.filter((template) => template.source === "user" &&
    (language === "All" || emailTemplateLanguage(template) === language) &&
    [template.name, template.subject, template.previewText, template.studioName, template.category, template.galleryCategory, emailTemplateLanguage(template)].join(" ").toLowerCase().includes(term));
}

/** Save a new account-wide template, never a recipient or a collection-specific fallback. */
type CollectionShareTemplateFields = Pick<EmailTemplateItem, "name" | "language" | "category" | "galleryCategory" | "customGalleryCategoryLabel" | "subject" | "title" | "message" | "previewText" | "eyebrowText" | "buttonText" | "buttonLink" | "buttonColor" | "footerText" | "studioName" | "image" | "showImage" | "showBranding" | "useBrandColor" | "brandingPosition" | "blockOrder">;

export function prepareCollectionShareTemplate(fields: CollectionShareTemplateFields, currentGalleryUrl: string, defaultStudio: string, newId: string, updatedAt: string): EmailTemplateItem {
  const link = fields.buttonLink.trim();
  const buttonLink = !link || link === "Collection URL" || link === currentGalleryUrl ? "Collection URL" : link;
  if (buttonLink !== "Collection URL" && !/^(https?:\/\/|mailto:)/i.test(buttonLink)) throw new Error("Enter a valid button link or use the current gallery link");
  const draft: EmailTemplateItem = {
    ...createEmailTemplateDraft(),
    name: fields.name.trim().slice(0, 120), language: emailTemplateLanguage(fields), category: fields.category || "Gallery Delivery",
    galleryCategory: fields.galleryCategory, customGalleryCategoryLabel: fields.customGalleryCategoryLabel,
    subject: fields.subject, title: fields.title, message: fields.message, previewText: fields.previewText, eyebrowText: fields.eyebrowText,
    buttonText: fields.buttonText, buttonLink, buttonColor: fields.buttonColor, footerText: fields.footerText, studioName: fields.studioName,
    image: fields.image, showImage: fields.showImage, showBranding: fields.showBranding, useBrandColor: fields.useBrandColor,
    brandingPosition: fields.brandingPosition, blockOrder: fields.blockOrder?.slice(),
  };
  return prepareEmailTemplateSave(draft, defaultStudio, undefined, newId, updatedAt);
}
