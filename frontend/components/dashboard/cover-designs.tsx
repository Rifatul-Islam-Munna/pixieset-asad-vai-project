"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import { AnimatedCoverBox, AnimatedCoverMedia, AnimatedCoverText } from "@/components/dashboard/cover-animation-elements";
import type { CoverAnimationDesign, CoverAnimationTarget } from "@/lib/cover-animation";
import { cn } from "@/lib/utils";
import type { BrandSettings, CustomCoverTemplate } from "@/lib/home-cms";
import { coverFocalStyle } from "@/lib/cover-focal";
import { resolveCoverSmallTitle } from "@/lib/cover-small-title";
import { resolveCoverFontFamily } from "@/lib/gallery-fonts";

export const coverOptions = [
  ["Center", "https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?auto=format&fit=crop&w=900&q=80"],
  ["Left", "https://images.unsplash.com/photo-1508808787069-421e7986016e?auto=format&fit=crop&w=900&q=80"],
  ["Novel", "https://images.unsplash.com/photo-1500534314209-a25ddb2bd429?auto=format&fit=crop&w=900&q=80"],
  ["Vintage", "https://images.unsplash.com/photo-1519681393784-d120267933ba?auto=format&fit=crop&w=900&q=80"],
  ["Frame", "https://images.unsplash.com/photo-1525310072745-f49212b5ac6d?auto=format&fit=crop&w=900&q=80"],
  ["Stripe", "https://images.unsplash.com/photo-1470770841072-f978cf4d019e?auto=format&fit=crop&w=900&q=80"],
  ["Divider", "https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=900&q=80"],
  ["Journal", "https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=900&q=80"],
  ["Stamp", "https://images.unsplash.com/photo-1513519245088-0e12902e5a38?auto=format&fit=crop&w=900&q=80"],
  ["Outline", "https://images.unsplash.com/photo-1432405972618-c60b0225b8f9?auto=format&fit=crop&w=900&q=80"],
  ["Classic", "https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?auto=format&fit=crop&w=900&q=80"],
  ["Split", "https://images.unsplash.com/photo-1500534314209-a25ddb2bd429?auto=format&fit=crop&w=900&q=80"],
  ["Editorial", "https://images.unsplash.com/photo-1529636798458-92182e662485?auto=format&fit=crop&w=900&q=80"],
  ["Gallery", "https://images.unsplash.com/photo-1511285560929-80b456fea0bc?auto=format&fit=crop&w=900&q=80"],
  ["Minimal", "https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=900&q=80"],
  ["Banner", "https://images.unsplash.com/photo-1519225421980-715cb0215aed?auto=format&fit=crop&w=900&q=80"],
  ["Portal", "https://images.unsplash.com/photo-1469371670807-013ccf25f16a?auto=format&fit=crop&w=900&q=80"],
  ["Maison", "https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=900&q=80"],
  ["Ceremony Wide", "https://images.unsplash.com/photo-1469371670807-013ccf25f16a?auto=format&fit=crop&w=1200&q=80"],
  ["Cinematic", "https://images.unsplash.com/photo-1529636798458-92182e662485?auto=format&fit=crop&w=1200&q=80"],
  ["Lower Left", "https://images.unsplash.com/photo-1511285560929-80b456fea0bc?auto=format&fit=crop&w=1200&q=80"],
  ["Lower Split", "https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=1200&q=80"],
  ["Top Frame", "https://images.unsplash.com/photo-1525310072745-f49212b5ac6d?auto=format&fit=crop&w=1200&q=80"],
  ["Side Button", "https://images.unsplash.com/photo-1519225421980-715cb0215aed?auto=format&fit=crop&w=1200&q=80"],
  ["Soft Center", "https://images.unsplash.com/photo-1523438097201-512ae7d59c44?auto=format&fit=crop&w=1200&q=80"],
  ["Edge Title", "https://images.unsplash.com/photo-1502635385003-ee1e6a1a742d?auto=format&fit=crop&w=1200&q=80"],
  ["Fine Art", "https://images.unsplash.com/photo-1513279922550-250c2129b13a?auto=format&fit=crop&w=1200&q=80"],
  ["Magazine", "https://images.unsplash.com/photo-1517457373958-b7bdd4587205?auto=format&fit=crop&w=1200&q=80"],
  ["Mono Frame", "https://images.unsplash.com/photo-1520854221256-17451cc331bf?auto=format&fit=crop&w=1200&q=80"],
  ["Quiet Luxury", "https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=1200&q=80"],
] as const;

export type CoverPreviewSettings = CoverAnimationDesign & {
  cover: string;
  coverSmallTitle?: string;
  coverTitle?: string;
  coverDate?: string;
  coverButtonText?: string;
  coverSmallTitleFontSizePx?: number;
  coverTitleFontSizePx?: number;
  coverDateFontSizePx?: number;
  coverButtonFontSizePx?: number;
  coverSmallTitleColor?: string;
  coverTitleColor?: string;
  coverDateColor?: string;
  coverButtonColor?: string;
  textColor?: string;
  coverFocalX?: number;
  coverFocalY?: number;
  coverMediaType?: "image" | "video";
  showCoverSmallTitle?: boolean;
  showCoverTitle?: boolean;
  showCoverDate?: boolean;
  showCoverButton?: boolean;
  typography?: string;
  customFontName?: string;
  customFontDataUrl?: string;
  coverFontName?: string;
  coverFontDataUrl?: string;
  customCoverTemplate?: CustomCoverTemplate;
  branding?: Partial<BrandSettings>;
};

const coverTypographyFamilyMap = {
  Sans: "Arial, sans-serif",
  Serif: "Georgia, serif",
  Modern: "Helvetica, sans-serif",
  Timeless: "Times New Roman, serif",
  Bold: "Arial Black, sans-serif",
  Subtle: "Helvetica, sans-serif",
  Classic: "Georgia, serif",
  Custom: "Georgia, serif",
} as const;

export function coverImage(name: string) {
  return coverOptions.find(([item]) => item === name)?.[1] ?? coverOptions[0][1];
}

function CoverMedia({
  src,
  mediaType,
  className,
  style,
  design,
  disabled,
}: {
  src: string;
  mediaType?: "image" | "video";
  className?: string;
  style?: CSSProperties;
  design: CoverAnimationDesign;
  disabled?: boolean;
}) {
  const video = mediaType === "video" || /\.(mp4|webm|mov|m4v)(?:$|[?#])/i.test(src);
  const parallaxEnabled = Boolean(design.coverParallaxEnabled && !disabled && !video);
  const frameRef = useRef<HTMLSpanElement | null>(null);
  const moverRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const frame = frameRef.current;
    const mover = moverRef.current;
    if (!frame || !mover) return;
    if (!parallaxEnabled || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      mover.style.transform = "";
      mover.style.willChange = "";
      return;
    }

    let raf = 0;
    const strength = Math.min(80, Math.max(12, Number(design.coverParallaxStrength) || 36));
    const scrollParent = (() => {
      let node = frame.parentElement;
      while (node && node !== document.body) {
        const overflowY = window.getComputedStyle(node).overflowY;
        if (/(auto|scroll|overlay)/.test(overflowY) && node.scrollHeight > node.clientHeight) return node;
        node = node.parentElement;
      }
      return null;
    })();

    const update = () => {
      raf = 0;
      const rect = frame.getBoundingClientRect();
      const rootRect = scrollParent?.getBoundingClientRect();
      const top = rootRect?.top ?? 0;
      const viewportHeight = Math.max(1, rootRect?.height ?? window.innerHeight);
      const center = top + viewportHeight / 2;
      const progress = Math.min(1, Math.max(-1, (rect.top + rect.height / 2 - center) / (viewportHeight * 0.58)));
      const travel = Math.min(strength, Math.max(8, rect.height * 0.09));
      const scale = 1 + Math.min(0.22, (travel * 2 + 16) / Math.max(1, rect.height));
      const y = -progress * travel;
      mover.style.transform = `translate3d(0, ${y.toFixed(2)}px, 0) scale(${scale.toFixed(4)})`;
    };
    const requestUpdate = () => {
      if (!raf) raf = window.requestAnimationFrame(update);
    };
    mover.style.willChange = "transform";
    mover.style.transformOrigin = "center center";
    update();
    window.addEventListener("scroll", requestUpdate, { passive: true });
    scrollParent?.addEventListener("scroll", requestUpdate, { passive: true });
    window.addEventListener("resize", requestUpdate);
    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      window.removeEventListener("scroll", requestUpdate);
      scrollParent?.removeEventListener("scroll", requestUpdate);
      window.removeEventListener("resize", requestUpdate);
      mover.style.transform = "";
      mover.style.willChange = "";
    };
  }, [design.coverParallaxStrength, parallaxEnabled, src]);

  if (!parallaxEnabled) {
    return (
      <AnimatedCoverMedia
        src={src}
        video={video}
        className={cn("cover-preview-media", className)}
        style={style}
        design={design}
        disabled={disabled}
      />
    );
  }
  return (
    <span ref={frameRef} className={cn("cover-preview-media relative block overflow-hidden", className)}>
      <span ref={moverRef} className="block h-full w-full">
        <AnimatedCoverMedia
          src={src}
          video={false}
          className="h-full w-full object-cover"
          style={style}
          design={design}
          disabled={disabled}
        />
      </span>
    </span>
  );
}

export function CoverPreview({
  design,
  image,
  mediaType,
  compact = false,
  className,
}: {
  design: CoverPreviewSettings;
  image?: string;
  mediaType?: "image" | "video";
  compact?: boolean;
  className?: string;
}) {
  const src = image || coverImage(design.cover);
  const resolvedMediaType = image
    ? mediaType ?? design.coverMediaType
    : "image";
  const imageStyle = coverFocalStyle(design.coverFocalX, design.coverFocalY);
  const [focalX, focalY] = String(imageStyle.objectPosition)
    .split(" ")
    .map((value) => Number.parseFloat(value));
  const fallbackFontFamily =
    coverTypographyFamilyMap[
      design.typography as keyof typeof coverTypographyFamilyMap
    ] ?? coverTypographyFamilyMap.Classic;
  const fontFamily = resolveCoverFontFamily(
    design.coverFontName || design.customFontName,
    fallbackFontFamily,
    Boolean(design.coverFontName ? design.coverFontDataUrl : design.customFontDataUrl),
    [design.coverTitle, design.coverSmallTitle, design.coverDate, design.coverButtonText, design.branding?.brandText, ...((design.customCoverTemplate?.elements ?? []).map((element) => element.text))].filter(Boolean).join(" "),
  );
  if (design.customCoverTemplate) {
    return (
      <CustomCoverPreview
        template={design.customCoverTemplate}
        branding={design.branding}
        animationDesign={design}
        image={image}
        mediaType={resolvedMediaType}
        compact={compact}
        className={className}
        title={design.coverTitle}
        subtitle={resolveCoverSmallTitle(design.coverSmallTitle, design.branding?.brandText)}
        date={design.coverDate}
        buttonText={design.coverButtonText}
        focalX={focalX}
        focalY={focalY}
        textColor={design.textColor}
        fontFamily={fontFamily}
        visibility={{ title: design.showCoverTitle !== false, subtitle: design.showCoverSmallTitle !== false, date: design.showCoverDate !== false, button: design.showCoverButton !== false }}
        textColors={{
          subtitle: design.coverSmallTitleColor,
          title: design.coverTitleColor,
          date: design.coverDateColor,
          button: design.coverButtonColor,
        }}
        fontSizes={{
          subtitle: design.coverSmallTitleFontSizePx,
          title: design.coverTitleFontSizePx,
          date: design.coverDateFontSizePx,
          button: design.coverButtonFontSizePx,
        }}
      />
    );
  }
  const showSmall = design.showCoverSmallTitle !== false;
  const showTitle = design.showCoverTitle !== false;
  const showDate = design.showCoverDate !== false;
  const showButton = design.showCoverButton !== false;
  const smallTitle = resolveCoverSmallTitle(design.coverSmallTitle, design.branding?.brandText);
  const title = design.coverTitle || "Sarah & Daniel";
  const date = design.coverDate || "June 14, 2026";
  const buttonText = design.coverButtonText || "View Gallery";
  const smallTitleColor = design.coverSmallTitleColor || design.textColor;
  const titleColor = design.coverTitleColor || design.textColor;
  const dateColor = design.coverDateColor || design.textColor;
  const buttonColor = design.coverButtonColor || design.textColor;
  const sampleTitle = title;
  const sized = (value: number | undefined, fallback: number) => {
    const requested = Math.max(1, Number(value) || fallback);
    const minimum = Math.min(requested, compact ? 8 : fallback >= 40 ? 18 : 10);
    const fluidTarget = Math.min(requested, compact ? 60 : fallback * 1.6);
    const fluidCqw = (fluidTarget / 7.68).toFixed(3);
    return { fontSize: `clamp(${minimum}px, ${fluidCqw}cqw, ${requested}px)` };
  };
  const text = (
    <div className={cn("cover-text-stack flex w-full min-w-0 flex-col gap-2", compact && "gap-1")}>
      {!compact && showSmall && (
        <AnimatedCoverText as="p" target="smallTitle" text={smallTitle} design={design} disabled={compact} className="uppercase tracking-[0.28em]" style={{ ...sized(design.coverSmallTitleFontSizePx, 12), color: smallTitleColor || undefined, fontFamily }} />
      )}
      {showTitle && (
        <AnimatedCoverText as="h3" target="title" text={sampleTitle} design={design} disabled={compact} className="break-words font-semibold uppercase tracking-[0.18em]" style={{ ...sized(design.coverTitleFontSizePx, 60), color: titleColor || undefined, fontFamily }} />
      )}
      {!compact && showDate && (
        <AnimatedCoverText as="p" target="date" text={date} design={design} disabled={compact} className="uppercase tracking-[0.22em]" style={{ ...sized(design.coverDateFontSizePx, 14), color: dateColor || undefined, fontFamily }} />
      )}
      {!compact && showButton && design.cover !== "Side Button" && (
        <div className="cover-button-row mt-2 w-full min-w-0">
          <AnimatedCoverText as="span" target="button" text={buttonText} design={design} disabled={compact} className="cover-action-label inline-block w-fit max-w-full border font-semibold uppercase" style={{ ...sized(design.coverButtonFontSizePx, 12), color: buttonColor || undefined, borderColor: buttonColor || undefined, fontFamily }} />
        </div>
      )}
    </div>
  );
  if (design.cover === "Ceremony Wide") {
    return (
      <div className={cn("cover-preview-root relative h-full min-h-[62vh] overflow-hidden bg-[#222] text-white", compact && "min-h-0", className)}>
        <CoverMedia design={design} disabled={compact} src={src} mediaType={resolvedMediaType} className="h-full w-full object-cover" style={imageStyle} />
        <div className="absolute inset-0 bg-gradient-to-r from-black/38 via-black/10 to-black/20" />
        <div className={cn("absolute left-5 top-[58%] max-w-[82%] -translate-y-1/2 @[640px]:left-8 @[640px]:max-w-[72%]", compact && "left-3 max-w-[68%]")}>
          {!compact && showSmall && <AnimatedCoverText as="p" target="smallTitle" text={smallTitle} design={design} disabled={compact} className="mb-3 font-semibold uppercase tracking-[0.28em]" style={{ ...sized(design.coverSmallTitleFontSizePx, 12), color: smallTitleColor || undefined, fontFamily }} />}
          {showTitle && <AnimatedCoverText as="h3" target="title" text={sampleTitle} design={design} disabled={compact} className="break-words font-medium uppercase leading-[0.96] tracking-[0.04em]" style={{ ...sized(design.coverTitleFontSizePx, 60), color: titleColor || undefined, fontFamily }} />}
          {!compact && showDate && <AnimatedCoverText as="p" target="date" text={date} design={design} disabled={compact} className="mt-5 font-semibold uppercase tracking-[0.22em]" style={{ ...sized(design.coverDateFontSizePx, 14), color: dateColor || undefined, fontFamily }} />}
        </div>
        {!compact && showButton && (
          <AnimatedCoverText as="span" target="button" text={buttonText} design={design} disabled={compact} className="cover-action-label absolute bottom-[7%] right-[5%] inline-block max-w-[90%] border border-white font-semibold uppercase" style={{ ...sized(design.coverButtonFontSizePx, 12), color: buttonColor || undefined, borderColor: buttonColor || undefined, fontFamily }} />
        )}
      </div>
    );
  }

  if (design.cover === "Cinematic") {
    return (
      <div className={cn("cover-preview-root relative h-full min-h-[62vh] overflow-hidden bg-black text-white", compact && "min-h-0", className)}>
        <CoverMedia design={design} disabled={compact} src={src} mediaType={resolvedMediaType} className="h-full w-full object-cover opacity-80" style={imageStyle} />
        <div className="absolute inset-x-0 top-0 h-[16%] bg-black/55" />
        <div className="absolute inset-x-0 bottom-0 h-[16%] bg-black/55" />
        <div className="absolute inset-x-[8%] top-[19%] border-t border-white/70" />
        <div className="absolute inset-x-[8%] bottom-[19%] border-t border-white/70" />
        <div className={cn("absolute bottom-[23%] left-[8%] max-w-[78%] @[640px]:left-[10%] @[640px]:max-w-[62%]", compact && "bottom-3 left-3 max-w-[70%]")}>{text}</div>
      </div>
    );
  }

  if (design.cover === "Lower Left" || design.cover === "Lower Split") {
    return (
      <div className={cn("cover-preview-root relative h-full min-h-[62vh] overflow-hidden bg-[#1c1c1c] text-white", compact && "min-h-0", className)}>
        <CoverMedia design={design} disabled={compact} src={src} mediaType={resolvedMediaType} className="h-full w-full object-cover" style={imageStyle} />
        <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/10 to-transparent" />
        {design.cover === "Lower Split" && <div className="absolute bottom-0 left-0 right-0 h-[34%] bg-white/92" />}
        <div className={cn("absolute bottom-5 left-5 max-w-[82%] @[640px]:bottom-8 @[640px]:left-8 @[640px]:max-w-[64%]", design.cover === "Lower Split" && "text-[#222] [text-shadow:none]", compact && "bottom-3 left-3 max-w-[75%]")}>{text}</div>
      </div>
    );
  }

  if (design.cover === "Top Frame" || design.cover === "Side Button") {
    return (
      <div className={cn("cover-preview-root relative h-full min-h-[62vh] overflow-hidden bg-[#222] text-white", compact && "min-h-0", className)}>
        <CoverMedia design={design} disabled={compact} src={src} mediaType={resolvedMediaType} className="h-full w-full object-cover" style={imageStyle} />
        <div className="absolute inset-0 bg-black/24" />
        <div className={cn("absolute inset-6 border border-white/75", compact && "inset-2")} />
        <div className={cn("absolute left-5 top-5 max-w-[82%] @[640px]:left-8 @[640px]:top-8 @[640px]:max-w-[70%]", compact && "left-3 top-3 max-w-[74%]")}>{text}</div>
        {design.cover === "Side Button" && !compact && showButton && (
          <AnimatedCoverText as="span" target="button" text={buttonText} design={design} disabled={compact} className="cover-action-label absolute bottom-[9%] right-[8%] inline-block max-w-[84%] border border-white font-semibold uppercase" style={{ ...sized(design.coverButtonFontSizePx, 12), color: buttonColor || undefined, borderColor: buttonColor || undefined, fontFamily }} />
        )}
      </div>
    );
  }

  if (["Soft Center", "Edge Title", "Fine Art", "Magazine", "Mono Frame", "Quiet Luxury"].includes(design.cover)) {
    return (
      <div className={cn("cover-preview-root relative h-full min-h-[62vh] overflow-hidden bg-[#f8f5f1] text-white", compact && "min-h-0", className)}>
        <CoverMedia design={design} disabled={compact}
          src={src}
          mediaType={resolvedMediaType}
          style={imageStyle}
          className={cn(
            "h-full w-full object-cover",
            design.cover === "Mono Frame" && "grayscale",
            design.cover === "Quiet Luxury" && "scale-105 opacity-90",
          )}
        />
        <div className={cn("absolute inset-0", design.cover === "Soft Center" ? "bg-black/18" : "bg-black/30")} />
        {design.cover === "Fine Art" && <div className="absolute inset-[12%] border border-white/80" />}
        {design.cover === "Magazine" && <div className="absolute left-0 top-0 h-full w-[42%] bg-white/90" />}
        {design.cover === "Quiet Luxury" && <div className="absolute inset-x-[9%] bottom-[18%] border-t border-white/80" />}
        <div
          className={cn(
            "absolute min-w-0 max-w-[94%] p-[clamp(6px,3cqw,24px)]",
            design.cover === "Soft Center" && "left-1/2 top-1/2 max-w-[88%] -translate-x-1/2 -translate-y-1/2 text-center @[640px]:max-w-[70%]",
            design.cover === "Edge Title" && "bottom-5 left-5 max-w-[82%] @[640px]:bottom-8 @[640px]:left-8 @[640px]:max-w-[64%]",
            design.cover === "Fine Art" && "bottom-[16%] left-1/2 w-[70%] -translate-x-1/2 text-center",
            design.cover === "Magazine" && "left-4 top-1/2 max-w-[48%] -translate-y-1/2 text-[#222] [text-shadow:none] @[640px]:left-6 @[640px]:max-w-[36%]",
            design.cover === "Mono Frame" && "right-5 top-5 max-w-[70%] text-right @[640px]:right-8 @[640px]:top-8 @[640px]:max-w-[52%]",
            design.cover === "Quiet Luxury" && "bottom-[20%] left-[8%] max-w-[78%] @[640px]:left-[10%] @[640px]:max-w-[62%]",
            compact && "p-2",
          )}
        >
          {text}
        </div>
      </div>
    );
  }

  if (design.cover === "Novel") {
    return (
      <div className={cn("cover-preview-root relative grid h-full min-h-[62vh] grid-cols-1 bg-white text-[#222] @[640px]:grid-cols-2", compact && "min-h-0", className)}>
        <div className={cn("flex items-center justify-center p-4 text-center", compact && "p-2")}>{text}</div>
        <CoverMedia design={design} disabled={compact} src={src} mediaType={resolvedMediaType} style={imageStyle} className={cn("h-full w-full object-cover p-3", compact && "p-2")} />
      </div>
    );
  }

  if (design.cover === "Split" || design.cover === "Journal" || design.cover === "Editorial") {
    return (
      <div className={cn("cover-preview-root relative grid h-full min-h-[62vh] grid-cols-1 bg-white text-[#222] @[640px]:grid-cols-2", compact && "min-h-0", className)}>
        <CoverMedia design={design} disabled={compact} src={src} mediaType={resolvedMediaType} className="h-full w-full object-cover" style={imageStyle} />
        <div className={cn("flex items-center p-6", design.cover === "Journal" ? "justify-start" : "justify-center text-center", compact && "p-2")}>{text}</div>
      </div>
    );
  }

  if (design.cover === "Stamp" || design.cover === "Minimal") {
    return (
      <div className={cn("cover-preview-root relative flex h-full min-h-[62vh] flex-col items-center justify-center gap-5 bg-white text-center text-[#222]", compact && "min-h-0 gap-2", className)}>
        <CoverMedia design={design} disabled={compact} src={src} mediaType={resolvedMediaType} style={imageStyle} className={cn("aspect-square w-[34%] object-cover", compact && "w-[32%]")} />
        {text}
      </div>
    );
  }

  if (design.cover === "Stripe") {
    return (
      <div className={cn("cover-preview-root relative h-full min-h-[62vh] overflow-hidden bg-[#222] text-white", compact && "min-h-0", className)}>
        <CoverMedia design={design} disabled={compact} src={src} mediaType={resolvedMediaType} className="h-full w-full object-cover" style={imageStyle} />
        <div className="absolute inset-0 bg-black/28" />
        <div className="absolute left-[12%] right-[12%] top-[22%] border-t border-white" />
        <div className="absolute bottom-[22%] left-[12%] right-[12%] border-t border-white" />
        <div className={cn("absolute bottom-[22%] left-[12%] right-[12%] top-[22%] flex items-center justify-center p-6 text-center [text-shadow:0_2px_14px_rgba(0,0,0,0.55)]", compact && "p-3")}>
          <div className={cn("flex max-w-full flex-col items-center gap-3", compact && "gap-1")}>
            {!compact && showSmall && <AnimatedCoverText as="p" target="smallTitle" text={smallTitle} design={design} disabled={compact} className="uppercase tracking-[0.28em]" style={{ ...sized(design.coverSmallTitleFontSizePx, 12), color: smallTitleColor || undefined, fontFamily }} />}
            {showTitle && <AnimatedCoverText as="h3" target="title" text={sampleTitle} design={design} disabled={compact} className="break-words font-semibold uppercase tracking-[0.18em]" style={{ ...sized(design.coverTitleFontSizePx, 60), color: titleColor || undefined, fontFamily }} />}
            {!compact && showDate && <AnimatedCoverText as="p" target="date" text={date} design={design} disabled={compact} className="uppercase tracking-[0.22em]" style={{ ...sized(design.coverDateFontSizePx, 14), color: dateColor || undefined, fontFamily }} />}
            {!compact && showButton && (
              <AnimatedCoverText as="span" target="button" text={buttonText} design={design} disabled={compact} className="cover-action-label mt-2 inline-block w-fit max-w-full border font-semibold uppercase" style={{ ...sized(design.coverButtonFontSizePx, 12), color: buttonColor || undefined, borderColor: buttonColor || undefined, fontFamily }} />
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={cn("cover-preview-root relative h-full min-h-[62vh] overflow-hidden bg-[#222] text-white", compact && "min-h-0", className)}>
      <CoverMedia design={design} disabled={compact} src={src} mediaType={resolvedMediaType} className="h-full w-full object-cover" style={imageStyle} />
      <div className={cn("absolute inset-0", design.cover === "Vintage" ? "bg-white/55" : "bg-black/28")} />
      {design.cover === "Frame" && <div className={cn("absolute inset-4 border border-white", compact && "inset-2")} />}
      {design.cover === "Divider" && <div className="absolute bottom-0 left-1/2 top-0 border-l border-white" />}
      {design.cover === "Outline" && <div className={cn("absolute inset-[18%] border border-white", compact && "inset-[16%]")} />}
      {design.cover === "Banner" && <div className="absolute inset-x-0 bottom-[18%] bg-white/88 py-3 text-center text-[#222]" />}
      {design.cover === "Portal" && <div className="absolute inset-[13%] rounded-full border border-white/85" />}
      <div
        className={cn(
          "absolute min-w-0 max-w-[94%] p-[clamp(6px,3cqw,24px)]",
          ["Center", "Frame", "Outline", "Portal"].includes(design.cover) && "left-1/2 top-1/2 w-[80%] -translate-x-1/2 -translate-y-1/2 text-center",
          ["Left", "Classic"].includes(design.cover) && "bottom-5 left-5 max-w-[82%] text-left @[640px]:bottom-8 @[640px]:left-8 @[640px]:max-w-none",
          ["Vintage", "Gallery"].includes(design.cover) && "bottom-5 left-1/2 max-w-[88%] -translate-x-1/2 text-center text-[#222] @[640px]:bottom-8 @[640px]:max-w-none",
          design.cover === "Divider" && "bottom-5 left-5 max-w-[82%] text-left @[640px]:bottom-8 @[640px]:left-8 @[640px]:max-w-none",
          design.cover === "Banner" && "bottom-[18%] left-1/2 w-[88%] -translate-x-1/2 translate-y-1/2 text-center text-[#222]",
          design.cover === "Maison" && "right-5 top-5 max-w-[82%] text-right @[640px]:right-8 @[640px]:top-8 @[640px]:max-w-none",
          !["Vintage", "Gallery", "Banner"].includes(design.cover) && "[text-shadow:0_2px_14px_rgba(0,0,0,0.55)]",
          compact && "p-3"
        )}
      >
        {text}
      </div>
    </div>
  );
}

function CustomCoverPreview({
  branding,
  animationDesign,
  buttonText,
  className,
  compact,
  date,
  fontFamily,
  fontSizes,
  focalX,
  focalY,
  image,
  mediaType,
  subtitle,
  template,
  textColor,
  textColors,
  title,
  visibility,
}: {
  branding?: Partial<BrandSettings>;
  animationDesign: CoverAnimationDesign;
  buttonText?: string;
  className?: string;
  compact?: boolean;
  date?: string;
  fontFamily?: string;
  fontSizes?: Partial<Record<"title" | "subtitle" | "date" | "button", number>>;
  focalX?: number;
  focalY?: number;
  textColor?: string;
  textColors?: Partial<Record<"title" | "subtitle" | "date" | "button", string>>;
  image?: string;
  mediaType?: "image" | "video";
  subtitle?: string;
  template: CustomCoverTemplate;
  title?: string;
  visibility?: Partial<Record<"title" | "subtitle" | "date" | "button", boolean>>;
}) {
  const src = image || template.backgroundImage || coverOptions[0][1];
  const textMap = {
    title: title || "",
    subtitle: subtitle || branding?.brandText || "",
    date: date || "",
    button: buttonText || "",
    brandText: branding?.brandText || template.elements.find((item) => item.type === "brandText")?.text || "Brand",
    logo: "",
    line: "",
  };

  return (
    <div className={cn("cover-preview-root relative h-full min-h-[62vh] overflow-hidden bg-[#111] text-white", compact && "min-h-0", className)}>
      <CoverMedia design={animationDesign} disabled={compact} src={src} mediaType={mediaType} className="h-full w-full object-cover" style={{ objectPosition: `${Math.min(100, Math.max(0, Number(focalX ?? 50)))}% ${Math.min(100, Math.max(0, Number(focalY ?? 50)))}%` }} />
      <div className="absolute inset-0 bg-black" style={{ opacity: template.overlayOpacity / 100 }} />
      {template.gridOpacity > 0 && (
        <div
          className="absolute inset-0"
          style={{
            opacity: template.gridOpacity / 100,
            backgroundImage:
              "linear-gradient(to right, rgba(255,255,255,.55) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,.55) 1px, transparent 1px)",
            backgroundSize: compact ? "28px 28px" : "64px 64px",
          }}
        />
      )}
      {template.elements.map((element) => {
        if (visibility?.[element.type as keyof NonNullable<typeof visibility>] === false) return null;
        const customFontSize =
          element.type === "title" || element.type === "subtitle" || element.type === "date" || element.type === "button"
            ? fontSizes?.[element.type]
            : undefined;
        const elementTextColor =
          element.type === "title" || element.type === "subtitle" || element.type === "date" || element.type === "button"
            ? textColors?.[element.type]
            : undefined;
        const common: CSSProperties = {
          left: `${element.x}%`,
          top: `${element.y}%`,
          width: `${element.width}%`,
          height: `${element.height}%`,
          opacity: element.opacity / 100,
          color: elementTextColor || textColor || element.color,
          fontFamily,
          transform: "translate(-50%, -50%)",
        };
        const animationTarget: CoverAnimationTarget =
          element.type === "subtitle" ? "smallTitle" :
          element.type === "title" ? "title" :
          element.type === "date" ? "date" :
          element.type === "button" ? "button" :
          element.type === "brandText" ? "brandText" :
          element.type === "logo" ? "logo" : "line";

        if (element.type === "logo") {
          return branding?.logoUrl ? (
            <span key={element.id} className="absolute block" style={common}>
              <AnimatedCoverBox target="logo" design={animationDesign} disabled={compact} className="h-full w-full">
                <img src={branding.logoUrl} alt="" className="h-full w-full object-contain" />
              </AnimatedCoverBox>
            </span>
          ) : null;
        }
        if (element.type === "line") {
          return (
            <span key={element.id} className="absolute block" style={{ ...common, opacity: (element.opacity * template.lineOpacity) / 10000 }}>
              <AnimatedCoverBox target="line" design={animationDesign} disabled={compact} className="h-full w-full">
                <span className="block h-full w-full border-t" style={{ borderColor: element.color }} />
              </AnimatedCoverBox>
            </span>
          );
        }
        const requested = Math.max(1, customFontSize ?? element.fontSize);
        const isButton = element.type === "button";
        const minimum = Math.min(requested, element.type === "title" ? 16 : 9);
        const fluidTarget = Math.min(requested, element.type === "title" ? 88 : 28);
        return (
          <span
            key={element.id}
            data-cover-fit-box="true"
            className={cn("absolute flex min-w-0 items-center", isButton && "cover-custom-action border")}
            style={{ ...common, ...(isButton ? { borderColor: elementTextColor || textColor || element.color, left: "clamp(" + element.width / 2 + "%, " + element.x + "%, " + (100 - element.width / 2) + "%)", top: "clamp(" + element.height / 2 + "%, " + element.y + "%, " + (100 - element.height / 2) + "%)" } : {}), fontSize: `clamp(${minimum}px, ${(fluidTarget / 7.68).toFixed(3)}cqw, ${requested}px)` }}
          >
            <AnimatedCoverText
              as="span"
              target={animationTarget}
              text={textMap[element.type] || element.text || (element.type === "button" ? "View Gallery" : element.type === "title" ? "Gallery Title" : "")}
              design={animationDesign}
              disabled={compact}
              className={cn("block w-full min-w-0 break-words leading-tight", isButton && "cover-custom-action-text font-semibold uppercase")}
              style={{
                textAlign: isButton ? "center" : element.align ?? "center",
                fontFamily,
              }}
            />
          </span>
        );
      })}
    </div>
  );
}
