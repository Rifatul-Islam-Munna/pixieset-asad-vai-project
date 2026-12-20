"use client";

import { resolveTemplateStudioName } from "@/lib/template-studio-name";
import { savedEmailTemplates, filterSavedEmailTemplates, savedEmailTemplateLanguages, emailTemplateLanguage, prepareCollectionShareTemplate } from "@/lib/email-template-library";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import {
  Check,
  ChevronDown,
  FileUp,
  Loader2,
  Search,
  Save,
  Send,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { PostRequestAxios } from "@/api-hooks/api-hooks";
import { useCollectionDetail } from "@/api-hooks/use-collections";
import { useDashboardSettings } from "@/api-hooks/use-dashboard-settings";
import { useHomepageSettings } from "@/api-hooks/use-homepage";
import { recordEmailUsage } from "@/actions/billing";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import type { DashboardSection } from "@/components/dashboard/client-dashboard";
import { EmailBlockOrderEditor } from "@/components/dashboard/email-block-order-editor";
import type { EmailTemplateItem } from "@/lib/dashboard-store";
import {
  buildGalleryEmailHtml,
  canInlineEmailAsset,
  normalizeBlockOrder,
} from "@/lib/gallery-email";
import { EMAIL_TEMPLATE_LANGUAGES, EMAIL_TEMPLATE_CATEGORIES, type BrandSettings } from "@/lib/home-cms";
import { collectionShareSiteSlug, publicCollectionUrl } from "@/lib/public-site-url";

const defaultBranding: BrandSettings = {
  logoUrl: "",
  brandText: "",
  brandImageUrl: "",
  accentColor: "#22bda7",
  brandingPosition: "top",
};

const brandingPositionOptions = [
  { value: "top", label: "Top of email" },
  { value: "bottom", label: "Bottom of email" },
] as const;

function mediaUrl(value?: string) {
  const url = String(value ?? "").trim();
  if (!url) return "";
  if (/^(https?:|data:|blob:)/i.test(url)) return url;
  const base = process.env.NEXT_PUBLIC_BASE_URL ?? "http://localhost:4000";
  return `${base}${url.startsWith("/") ? "" : "/"}${url}`;
}

function plainText(value?: string) {
  return String(value ?? "")
    .replace(/<br\s*\/?\s*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+\n/g, "\n")
    .replace(/\n\s+/g, "\n")
    .trim();
}

const subscribeToOrigin = () => () => undefined;
const readBrowserOrigin = () => window.location.origin;
const readServerOrigin = () => "";

async function sendCollectionEmail(payload: {
  to: string[];
  subject: string;
  text: string;
  html: string;
  senderName?: string;
  inlineImages?: { url: string; cid: string; filename: string }[];
}) {
  const [data, error] = await PostRequestAxios<{
    data: { sent: boolean; skipped?: boolean; reason?: string };
  }>("/mail/send", payload);
  if (error || !data) throw new Error(error?.message || "Email send failed");
  return data.data;
}

export function CollectionSharePage({
  section,
  collectionId,
  senderName,
}: {
  section: DashboardSection;
  collectionId: string;
  senderName: string;
}) {
  const router = useRouter();
  const { collectionQuery } = useCollectionDetail(collectionId);
  const emailTemplateSettings =
    useDashboardSettings<EmailTemplateItem>("email-template");
  const brandingSettings = useDashboardSettings<BrandSettings>("branding");
  const homepageQuery = useHomepageSettings().query;
  const collection = collectionQuery.data?.data;
  const images = collection?.images ?? [];
  const emailTemplateRows = emailTemplateSettings.query.data?.data;
  const templates = useMemo(() => Array.isArray(emailTemplateRows) ? savedEmailTemplates(emailTemplateRows) : [], [emailTemplateRows]);
  const branding =
    brandingSettings.query.data?.data?.[0]?.data ?? defaultBranding;

  const origin = useSyncExternalStore(
    subscribeToOrigin,
    readBrowserOrigin,
    readServerOrigin,
  );
  const [recipient, setRecipient] = useState("");
  const [subject, setSubject] = useState("");
  const [studioName, setStudioName] = useState<string | undefined>();
  const [title, setTitle] = useState("");
  const [previewText, setPreviewText] = useState("");
  const [eyebrowText, setEyebrowText] = useState("Client Gallery");
  const [customButtonLink, setCustomButtonLink] = useState("Collection URL");
  const [buttonColor, setButtonColor] = useState("#444444");
  const [useBrandColor, setUseBrandColor] = useState(true);
  const [heroImage, setHeroImage] = useState("");
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState("");
  const [buttonText, setButtonText] = useState("View Gallery");
  const [footerText, setFooterText] = useState("");
  const [showBranding, setShowBranding] = useState(true);
  const [showImage, setShowImage] = useState(true);
  const [brandingPositionOverride, setBrandingPosition] = useState<"top" | "bottom" | undefined>();
  const brandingPosition = brandingPositionOverride ?? branding.brandingPosition ?? "top";
  const [blockOrder, setBlockOrder] = useState<string[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [templateSearch, setTemplateSearch] = useState("");
  const [templateLanguage, setTemplateLanguage] = useState("All");
  const [templatePickerOpen, setTemplatePickerOpen] = useState(false);
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [saveLanguage, setSaveLanguage] = useState("English");
  const [saveCategory, setSaveCategory] = useState("Gallery Delivery");
  const [saveError, setSaveError] = useState("");
  const savingTemplate = emailTemplateSettings.saveSetting.isPending;
  const [sending, setSending] = useState(false);
  const [initialised, setInitialised] = useState(false);

  const collectionSlug = collection?.slug ?? collectionId;
  const homepageSlug = collectionShareSiteSlug(homepageQuery.data?.data, collection?.homepageSiteIds);
  const publicLink = collection && homepageSlug && origin
    ? publicCollectionUrl(homepageSlug, collectionSlug, origin)
    : "";

  const defaultStudioName = resolveTemplateStudioName(undefined, branding.brandText, senderName);
  const effectiveStudioName = resolveTemplateStudioName({ studioName }, defaultStudioName);
  const languageTabs = savedEmailTemplateLanguages(templates);
  const activeLanguage = languageTabs.some((tab) => tab.language === templateLanguage) ? templateLanguage : "All";
  const filteredTemplates = filterSavedEmailTemplates(templates, activeLanguage, templateSearch);

  const applyTemplate = (template: EmailTemplateItem) => {
    setSelectedTemplateId(template.id);
    setStudioName(template.studioName?.trim() || undefined);
    setSubject(template.subject ?? "");
    setTitle(template.title || collection?.name || "Your photos");
    setPreviewText(template.previewText ?? "");
    setEyebrowText(template.eyebrowText ?? template.customGalleryCategoryLabel ?? template.galleryCategory ?? "Client Gallery");
    setMessage(plainText(template.message));
    setButtonText(template.buttonText || "View Gallery");
    setCustomButtonLink(template.buttonLink || "Collection URL");
    setButtonColor(template.buttonColor || "#444444");
    setUseBrandColor(template.useBrandColor !== false);
    setFooterText(template.footerText ?? "");
    setHeroImage(template.image || "");
    setShowBranding(template.showBranding !== false);
    setShowImage(template.showImage !== false);
    setBrandingPosition(template.brandingPosition);
    setBlockOrder(template.blockOrder ?? []);
    setTemplatePickerOpen(false);
    toast.success("Template inserted");
  };

  useEffect(() => {
    if (!collection || initialised) return;
    const timer = window.setTimeout(() => {
      setSubject("Photos for " + (collection.name || "your collection") + " are ready");
      setTitle(collection.name || "Your photos");
      setMessage("Your photos are ready. Use the button below to view the gallery.");
      setInitialised(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [collection, initialised]);

  const rawCoverImage = heroImage || collection?.coverImage || images.find((image) => image.mediaType !== "video")?.url || "";
  const logoUrl = mediaUrl(branding.logoUrl || branding.brandImageUrl || "");
  const coverImageUrl = mediaUrl(showImage ? rawCoverImage : "");
  const accent = useBrandColor ? branding.accentColor || buttonColor : buttonColor;
  const configuredButtonLink = customButtonLink.trim();
  const buttonLink = /^(https?:\/\/|mailto:)/i.test(configuredButtonLink) ? configuredButtonLink : publicLink;
  const emailTitle = title.trim() || collection?.name || "Your photos";
  const inheritedOrder = brandingPositionOverride === undefined ? branding.blockOrder : undefined;
  const defaultOrder = normalizeBlockOrder(undefined);
  const effectiveBlockOrder = blockOrder.length ? blockOrder : inheritedOrder?.length ? inheritedOrder : brandingPosition === "bottom" ? [...defaultOrder.filter((block) => block !== "branding"), "branding"] : defaultOrder;
  const changeBrandingPosition = (position: "top" | "bottom") => {
    setBrandingPosition(position);
    const otherBlocks = normalizeBlockOrder(effectiveBlockOrder).filter((block) => block !== "branding");
    setBlockOrder(position === "top" ? ["branding", ...otherBlocks] : [...otherBlocks, "branding"]);
  };

  const uploadHero = async (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) { toast.error("Choose an image file"); return; }
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const response = await fetch("/api/mobile-gallery/assets", { method: "POST", body: form });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.data?.url) throw new Error(payload?.message || "Image upload failed");
      setHeroImage(String(payload.data.url));
      setShowImage(true);
      toast.success("Email image updated");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Image upload failed"); }
    finally { setUploading(false); }
  };

  const emailContent = {
    previewText, eyebrowText, title: emailTitle, message, buttonText, buttonLink, buttonColor: accent,
    footerText, logoUrl, brandText: effectiveStudioName, imageUrl: coverImageUrl, showBranding, showImage,
    blockOrder: effectiveBlockOrder, brandingPosition,
  };
  const previewHtml = buildGalleryEmailHtml(emailContent);

  const openSaveTemplate = () => {
    const selected = templates.find((template) => template.id === selectedTemplateId);
    setSaveName((selected ? selected.name + " copy" : subject.trim() || "New email template").slice(0, 120));
    setSaveLanguage(emailTemplateLanguage(selected ?? {}));
    setSaveCategory(selected?.category || "Gallery Delivery");
    setSaveError("");
    setSaveDialogOpen(true);
  };

  const saveTemplate = async () => {
    if (savingTemplate || uploading) return;
    setSaveError("");
    try {
      const selected = templates.find((template) => template.id === selectedTemplateId);
      const id = "tpl-" + (globalThis.crypto?.randomUUID?.() || Date.now() + "-" + Math.random().toString(36).slice(2));
      const updatedAt = new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
      const saved = prepareCollectionShareTemplate({
        name: saveName, language: saveLanguage, category: saveCategory,
        galleryCategory: selected?.galleryCategory, customGalleryCategoryLabel: selected?.customGalleryCategoryLabel,
        subject, title: emailTitle, message, previewText, eyebrowText, buttonText,
        buttonLink: configuredButtonLink, buttonColor: accent, footerText, studioName: effectiveStudioName,
        image: heroImage, showImage, showBranding, useBrandColor, brandingPosition, blockOrder: effectiveBlockOrder,
      }, publicLink, defaultStudioName, id, updatedAt);
      const response = await emailTemplateSettings.saveSetting.mutateAsync({ localId: saved.id, name: saved.name, data: saved });
      if (!response?.data) throw new Error("The server did not return a saved template.");
      setSelectedTemplateId(response.data.localId);
      setTemplateLanguage(saved.language || "All");
      setTemplateSearch("");
      setSaveDialogOpen(false);
      toast.success("Template saved to My Templates");
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not save template");
    }
  };

  const copyLink = async () => {
    if (!publicLink) return toast.error("No public subdomain is available for this gallery.");
    try {
      await navigator.clipboard.writeText(publicLink);
      toast.success("Direct link copied");
    } catch {
      toast.error("Could not copy the gallery link");
    }
  };

  const send = async () => {
    if (!buttonLink) return toast.error("No public subdomain is available for this gallery.");
    const recipients = recipient
      .split(/[;,\n]/)
      .map((email) => email.trim())
      .filter((email) => /^\S+@\S+\.\S+$/.test(email));
    if (!recipients.length) {
      toast.error("Enter at least one valid email address");
      return;
    }
    if (configuredButtonLink && configuredButtonLink !== "Collection URL" && !/^(https?:\/\/|mailto:)/i.test(configuredButtonLink)) {
      toast.error("Enter a valid button link or use the current gallery link");
      return;
    }
    if (!subject.trim()) {
      toast.error("Email subject is required");
      return;
    }

    const inlineLogo = Boolean(logoUrl && canInlineEmailAsset(logoUrl));
    const inlineCover = Boolean(coverImageUrl && canInlineEmailAsset(coverImageUrl));
    const html = buildGalleryEmailHtml({
      ...emailContent,
      logoUrl: inlineLogo ? "cid:gallery-logo" : logoUrl,
      imageUrl: inlineCover ? "cid:gallery-cover" : coverImageUrl,
    });

    setSending(true);
    try {
      await sendCollectionEmail({
        to: recipients,
        subject: subject.trim(),
        text: [message.trim(), buttonLink, footerText.trim()]
          .filter(Boolean)
          .join("\n\n"),
        html,
        senderName: effectiveStudioName || undefined,
        inlineImages: [
          ...(showBranding && inlineLogo
            ? [{ url: logoUrl, cid: "gallery-logo", filename: "brand-logo" }]
            : []),
          ...(showImage && inlineCover
            ? [
                {
                  url: coverImageUrl,
                  cid: "gallery-cover",
                  filename: "gallery-cover",
                },
              ]
            : []),
        ],
      });
      await recordEmailUsage(recipients.length).then(value => { window.dispatchEvent(new Event("gallerista-billing-changed")); return value; }).catch(() => null);
      toast.success(
        `Collection shared with ${recipients.length} recipient${recipients.length === 1 ? "" : "s"}`,
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Email could not be sent",
      );
    } finally {
      setSending(false);
    }
  };

  if (collectionQuery.isLoading || !collection || !initialised) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white">
        <Loader2 className="size-7 animate-spin text-[#22bda7]" />
      </div>
    );
  }

  return (
    <main className="flex min-h-screen flex-col bg-white text-[#151515]">
      <header className="flex min-h-[88px] shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-3 border-b border-[#e7e7e7] bg-white px-4 py-3 md:px-10">
        <div className="flex min-w-0 items-center gap-2 md:gap-5">
          <button
            type="button"
            onClick={() =>
              router.push(
                `/dashboard/${section}/collections/${collectionId}`,
              )
            }
            className="flex size-9 shrink-0 items-center justify-center text-[#555] transition hover:bg-[#f6f6f6]"
            aria-label="Close sharing"
          >
            <X className="size-5" />
          </button>
          <h1 className="text-[17px] font-medium">Share Collection</h1>
        </div>
        <div className="ml-auto flex w-full flex-wrap items-center justify-end gap-3 text-sm sm:w-auto md:gap-5">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="inline-flex items-center gap-2 text-[#333]"
              >
                More <ChevronDown className="size-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuLabel>Email appearance</DropdownMenuLabel>
              <DropdownMenuCheckboxItem
                checked={showBranding}
                onCheckedChange={(checked) => setShowBranding(checked === true)}
              >
                Show studio branding
              </DropdownMenuCheckboxItem>
              <DropdownMenuCheckboxItem
                checked={showImage}
                onCheckedChange={(checked) => setShowImage(checked === true)}
              >
                Show gallery cover
              </DropdownMenuCheckboxItem>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Branding position</DropdownMenuLabel>
              {brandingPositionOptions.map((option) => (
                <DropdownMenuCheckboxItem
                  key={option.value}
                  checked={brandingPosition === option.value}
                  onCheckedChange={() => changeBrandingPosition(option.value)}
                >
                  {option.label}
                </DropdownMenuCheckboxItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => void copyLink()}>
                Copy direct gallery link
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <button
            type="button"
            onClick={() => void copyLink()}
            className="hidden font-medium text-[#333] sm:block"
          >
            Get direct link
          </button>
          <div className="ml-auto flex shrink-0 items-center justify-end gap-2 sm:gap-3" aria-label="Email actions">
            <Button type="button" variant="outline" className="h-10 gap-1.5 rounded-md border-[#008e80] px-3 text-xs sm:h-11 sm:gap-2 sm:px-4 sm:text-sm text-[#008e80] hover:bg-[#f2fbf9] hover:text-[#00796d]" disabled={sending || uploading || savingTemplate || !subject.trim()} onClick={openSaveTemplate}>
              <Save className="size-4" /> Save as Template
            </Button>
            <Button
              type="button"
              className="h-10 rounded-md bg-[#22bda7] px-3 text-xs text-white hover:bg-[#19a995] sm:h-11 sm:min-w-24 sm:px-4 sm:text-sm"
              disabled={sending || uploading || savingTemplate || !recipient.trim() || !subject.trim()}
              onClick={() => void send()}
            >
              {sending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Send className="size-4" />
              )}
              {sending ? "Sending..." : "Send"}
            </Button>
          </div>
        </div>
      </header>

      <div className="grid min-h-0 flex-1 lg:grid-cols-[minmax(390px,0.92fr)_minmax(0,1.08fr)]">
        <section className="flex min-h-[calc(100vh-5.5rem)] flex-col border-r border-[#ececec] bg-white">
          <div className="flex-1 px-6 py-8 md:px-10 lg:px-12">
            <FieldGroup className="gap-0">
              <div className="mb-4 rounded-lg border border-[#dcece9] bg-[#f5fbfa] p-4">
                <label className="grid gap-2 text-sm font-semibold">Studio / Brand Name
                  <Input aria-label="Studio or brand name" value={studioName ?? defaultStudioName} maxLength={120} onChange={(event) => setStudioName(event.target.value)} placeholder="Your studio name" className="bg-white" />
                </label>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs leading-5 text-[#667085]">Used in the From name and email branding. Only this email changes.</p>
                  <button type="button" onClick={() => setStudioName(undefined)} className="text-xs font-semibold text-[#008e80]">Use my brand name</button>
                </div>
              </div>
              <Field className="grid grid-cols-[52px_1fr] items-start border-b border-[#ececec] py-1">
                <FieldLabel className="pt-3 text-sm font-normal text-[#777]">
                  To:
                </FieldLabel>
                <Textarea
                  value={recipient}
                  onChange={(event) => setRecipient(event.target.value)}
                  placeholder="guest@email.com"
                  className="min-h-12 resize-none rounded-none border-0 px-0 py-3 text-sm shadow-none focus-visible:ring-0"
                />
              </Field>
              <Field className="border-b border-[#ececec] py-5">
                <FieldLabel className="text-sm font-semibold">Subject</FieldLabel>
                <Input
                  value={subject}
                  maxLength={180}
                  onChange={(event) => setSubject(event.target.value)}
                  placeholder="Email subject"
                  className="h-auto rounded-none border-0 px-0 py-0 text-[17px] font-semibold shadow-none focus-visible:ring-0"
                />
              </Field>
              <Field className="pt-5">
                <FieldLabel className="text-sm font-semibold">Message</FieldLabel>
                <Textarea
                  value={message}
                  onChange={(event) => setMessage(event.target.value)}
                  placeholder="Write a message for your client..."
                  className="min-h-[160px] resize-y rounded-md border px-3 text-[15px] leading-7 shadow-none"
                />
              </Field>
            </FieldGroup>

            <Popover open={templatePickerOpen} onOpenChange={setTemplatePickerOpen}>
              <PopoverTrigger asChild>
                <Button type="button" variant="outline" className="mt-5 h-10 gap-2 border-[#c8e8e2] text-[#008e80] hover:text-[#00796d]">
                  <FileUp className="size-4" /> Insert Email Template <ChevronDown className="size-4" />
                </Button>
              </PopoverTrigger>
              <PopoverContent align="start" sideOffset={8} className="w-[min(460px,calc(100vw-24px))] gap-3 rounded-xl p-4 shadow-xl">
                <div className="flex items-start justify-between gap-2">
                  <div><h2 className="font-semibold">My Templates</h2><p className="mt-1 text-xs text-[#777]">Only your saved email templates</p></div>
                  <span className="rounded-full bg-[#e9f7f4] px-2.5 py-1 text-xs font-semibold text-[#008e80]">{templates.length} saved</span>
                </div>
                <div className="flex h-10 items-center gap-2 rounded-lg border px-3">
                  <Search className="size-4 shrink-0 text-[#888]" />
                  <Input aria-label="Search saved templates" value={templateSearch} onChange={(event) => setTemplateSearch(event.target.value)} placeholder="Search your templates..." className="h-9 border-0 px-0 shadow-none focus-visible:ring-0" />
                </div>
                <div role="group" aria-label="Template language" className="flex flex-wrap gap-1.5 border-b pb-3">
                  {languageTabs.map((tab) => <button key={tab.language} type="button" aria-pressed={activeLanguage === tab.language} onClick={() => setTemplateLanguage(tab.language)} className={"rounded-md px-3 py-1.5 text-xs font-semibold transition " + (activeLanguage === tab.language ? "bg-[#008e80] text-white" : "bg-[#f4f5f5] text-[#667085] hover:bg-[#e6eeec]")}>{tab.language} <span className="opacity-80">({tab.count})</span></button>)}
                </div>
                <div className="max-h-[min(330px,40vh)] space-y-1 overflow-y-auto">
                  {emailTemplateSettings.query.isLoading ? <div className="grid place-items-center py-8"><Loader2 className="size-5 animate-spin text-[#008e80]" /></div> : emailTemplateSettings.query.isError ? <div className="py-5 text-center text-sm text-[#777]">Could not load your templates. <button type="button" className="font-semibold text-[#008e80]" onClick={() => void emailTemplateSettings.query.refetch()}>Retry</button></div> : !templates.length ? <div className="py-6 text-center text-sm text-[#777]"><p>No saved email templates yet.</p><Link href="/dashboard/client-gallery/email-templates" className="mt-2 inline-block font-semibold text-[#008e80]">Create or save a template</Link></div> : !filteredTemplates.length ? <p className="py-6 text-center text-sm text-[#777]">No matching templates.</p> : filteredTemplates.map((template) => (
                    <button type="button" key={template.id} onClick={() => applyTemplate(template)} className={"flex w-full items-start gap-3 rounded-lg border px-3 py-3 text-left transition hover:border-[#9cd9cf] hover:bg-[#f2fbf9] " + (selectedTemplateId === template.id ? "border-[#9cd9cf] bg-[#f2fbf9]" : "border-transparent")}>
                      <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{template.name || "Untitled Template"}</span><span className="mt-1 block truncate text-xs text-[#777]">{template.subject || "No subject"}</span><span className="mt-1 block truncate text-[11px] text-[#008e80]">{emailTemplateLanguage(template)}{template.studioName ? " / " + template.studioName : ""}</span></span>
                      {selectedTemplateId === template.id && <Check className="mt-1 size-4 shrink-0 text-[#008e80]" />}
                    </button>
                  ))}
                </div>
              </PopoverContent>
            </Popover>

            <div className="mt-6 grid gap-4 rounded-lg border border-[#ececec] p-4">
              <label className="grid gap-2 text-sm font-semibold">Email heading<Input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Your photos are ready" /></label>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="grid gap-2 text-sm font-semibold">Button text<Input value={buttonText} onChange={(event) => setButtonText(event.target.value)} /></label>
                <label className="grid gap-2 text-sm font-semibold">Button link<Input value={customButtonLink} onChange={(event) => setCustomButtonLink(event.target.value)} placeholder="Collection URL or https://..." /><button type="button" onClick={() => setCustomButtonLink("Collection URL")} className="text-left text-xs font-semibold text-[#008e80]">Use current gallery link</button></label>
              </div>
              <label className="grid gap-2 text-sm font-semibold">Footer / Sign-off<Textarea value={footerText} onChange={(event) => setFooterText(event.target.value)} className="min-h-20 resize-y" placeholder="Thank you, your photography team" /></label>
              <div className="grid gap-2 text-sm font-semibold">Hero image
                <div className="flex flex-wrap items-center gap-3">
                  {coverImageUrl && <Image unoptimized src={coverImageUrl} alt="Email cover" width={96} height={64} className="h-16 w-24 rounded-md object-cover" />}
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-xs font-semibold"><Upload className="size-4" />{uploading ? "Uploading..." : "Upload image"}<input type="file" accept="image/*" disabled={uploading || sending} className="sr-only" onChange={(event) => { void uploadHero(event.target.files?.[0]); event.currentTarget.value = ""; }} /></label>
                  {heroImage && <button type="button" onClick={() => setHeroImage("")} className="text-xs font-semibold text-[#008e80]">Use gallery cover</button>}
                </div>
              </div>
              <details className="rounded-lg border p-3">
                <summary className="cursor-pointer text-sm font-semibold">More design options</summary>
                <div className="mt-4 grid gap-3">
                  <label className="grid gap-2 text-sm font-semibold">Preview text<Input value={previewText} onChange={(event) => setPreviewText(event.target.value)} /></label>
                  <label className="grid gap-2 text-sm font-semibold">Small heading<Input value={eyebrowText} onChange={(event) => setEyebrowText(event.target.value)} /></label>
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={showBranding} onChange={(event) => setShowBranding(event.target.checked)} /> Show studio branding</label>
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={showImage} onChange={(event) => setShowImage(event.target.checked)} /> Show hero image</label>
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={useBrandColor} onChange={(event) => setUseBrandColor(event.target.checked)} /> Use my brand color</label>
                  {!useBrandColor && <label className="grid gap-2 text-sm font-semibold">Button color<Input type="color" value={/^#[0-9a-f]{6}$/i.test(buttonColor) ? buttonColor : "#444444"} onChange={(event) => setButtonColor(event.target.value)} className="h-10 w-20 p-1" /></label>}
                </div>
              </details>
            </div>

            <div className="mt-6 flex flex-wrap gap-2 text-xs text-[#777]">
              <span className="rounded-full bg-[#f4f4f2] px-3 py-1.5">
                {showBranding ? "Branding on" : "Branding off"}
              </span>
              <span className="rounded-full bg-[#f4f4f2] px-3 py-1.5">
                {showImage ? "Cover image on" : "Cover image off"}
              </span>
            </div>

            <div className="mt-8 border border-[#ececec] p-4">
              <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#9a8f82]">
                Email layout — drag to arrange
              </p>
              <EmailBlockOrderEditor
                className="mt-3"
                value={effectiveBlockOrder}
                onChange={setBlockOrder}
                hint="Drag any block and drop it anywhere. The preview and the sent email both follow this exact order."
              />
            </div>
          </div>


        </section>

        <aside className="min-w-0 min-h-[calc(100vh-5.5rem)] overflow-y-auto bg-[#f3f2ef] px-3 py-6 md:px-8 md:py-10 lg:sticky lg:top-0 lg:h-screen lg:self-start">
          <div className="mb-4 flex items-center justify-between">
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#777]">
              Live email preview
            </p>
            <p className="text-xs text-[#8b8782]">Matches the sent email</p>
          </div>
          <div className="mx-auto mb-3 grid max-w-[760px] gap-1 rounded-md border bg-white p-4 text-sm break-words">
            <p><span className="text-[#777]">From:</span> {effectiveStudioName || "Account owner"}</p>
            <p><span className="text-[#777]">Subject:</span> {subject || "No subject"}</p>
            {previewText && <p className="text-xs text-[#777]">{previewText}</p>}
          </div>
          <div
            className="mx-auto max-w-[760px] overflow-hidden rounded-sm shadow-[0_24px_70px_rgba(40,35,25,0.12)]"
            onClick={(event) => {
              if ((event.target as HTMLElement).closest("a")) {
                event.preventDefault();
              }
            }}
            dangerouslySetInnerHTML={{ __html: previewHtml }}
          />
        </aside>
      </div>
      <Dialog open={saveDialogOpen} onOpenChange={(open) => { if (!savingTemplate) setSaveDialogOpen(open); }}>
        <DialogContent className="sm:max-w-md" showCloseButton={!savingTemplate}>
          <DialogHeader>
            <DialogTitle>Save as Template</DialogTitle>
            <DialogDescription>Save this email design to My Templates and reuse it in other collections. No email will be sent.</DialogDescription>
          </DialogHeader>
          <form className="grid gap-4" onSubmit={(event) => { event.preventDefault(); void saveTemplate(); }}>
            <label className="grid gap-2 text-sm font-semibold">Template name<Input autoFocus required maxLength={120} value={saveName} disabled={savingTemplate} onChange={(event) => setSaveName(event.target.value)} placeholder="e.g. Wedding gallery delivery" /></label>
            <label className="grid gap-2 text-sm font-semibold">Language<select value={saveLanguage} disabled={savingTemplate} onChange={(event) => setSaveLanguage(event.target.value)} className="h-10 rounded-md border bg-white px-3 font-normal">{Array.from(new Set([...EMAIL_TEMPLATE_LANGUAGES, saveLanguage])).map((language) => <option key={language}>{language}</option>)}</select></label>
            <label className="grid gap-2 text-sm font-semibold">Email purpose<select value={saveCategory} disabled={savingTemplate} onChange={(event) => setSaveCategory(event.target.value)} className="h-10 rounded-md border bg-white px-3 font-normal">{Array.from(new Set([...EMAIL_TEMPLATE_CATEGORIES, saveCategory])).map((category) => <option key={category}>{category}</option>)}</select></label>
            <p className="text-xs leading-5 text-[#667085]">Recipient addresses are not saved. The default gallery link and cover follow the collection where you use the template. Your subject and written content are saved as entered.</p>
            {saveError && <p role="alert" className="text-sm text-red-600">{saveError}</p>}
            <DialogFooter className="mt-1">
              <Button type="button" variant="outline" disabled={savingTemplate} onClick={() => setSaveDialogOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={savingTemplate || uploading || !saveName.trim() || !subject.trim()} className="bg-[#008e80] text-white hover:bg-[#00796d]">{savingTemplate ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}{savingTemplate ? "Saving..." : "Save Template"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </main>
  );
}
