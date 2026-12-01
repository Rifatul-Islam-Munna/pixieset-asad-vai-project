import type { Metadata } from "next";
import { Geist_Mono, Manrope, Noto_Naskh_Arabic, Noto_Sans, Noto_Sans_Arabic, Noto_Serif } from "next/font/google";
import { GoogleTagManager } from "@next/third-parties/google";
import "./globals.css";
import { cn } from "@/lib/utils";
import { TooltipProvider } from "@/components/ui/tooltip";
import QueryClint from "@/lib/queryclient";
import { Toaster } from "@/components/ui/sonner";
import { AppDialogHost } from "@/components/ui/app-dialog-host";
import { GoogleTranslate } from "@/components/translation/google-translate";
import { ChatwootWidget } from "@/components/chatwoot-widget";
import { getHomeCms } from "@/lib/home-cms-server";
import {
  JsonLdScript,
  collectSeoText,
  defaultOrganizationJsonLd,
  parseJsonLd,
  siteMetadata,
} from "@/lib/seo";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const manrope = Manrope({
  subsets: ["latin", "greek"],
  variable: "--font-sans",
  display: "swap",
});

const greekSans = Noto_Sans({ subsets: ["latin", "greek", "cyrillic"], variable: "--font-greek-sans", display: "swap", preload: false });
const greekSerif = Noto_Serif({ subsets: ["latin", "greek", "cyrillic"], variable: "--font-greek-serif", display: "swap", preload: false });

const arabicSans = Noto_Sans_Arabic({ subsets: ["arabic"], variable: "--font-arabic-sans", display: "swap" });
const arabicSerif = Noto_Naskh_Arabic({ subsets: ["arabic"], variable: "--font-arabic-serif", display: "swap" });

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export async function generateMetadata(): Promise<Metadata> {
  const cms = await getHomeCms();
  return siteMetadata(
    cms.seo,
    collectSeoText({ auth: cms.auth, content: cms.content, media: cms.media }),
  );
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const cms = await getHomeCms();
  const autoJsonLd = defaultOrganizationJsonLd(cms.seo);
  const customJsonLd = parseJsonLd(cms.seo.jsonLd);
  const gtmId =
    String(cms.seo.googleTagManagerId ?? "")
      .trim()
      .match(/^GTM[-_][A-Z0-9]+$/i)?.[0] ?? "";

  return (
    <html
      lang="en"
      className={cn(
        "h-full",
        "antialiased",
        manrope.variable,
        greekSans.variable,
        greekSerif.variable,
        arabicSans.variable,
        arabicSerif.variable,
        geistMono.variable,
        "font-sans",
      )}
    >
      <head>
        {(Array.isArray(cms.seo.extraMetaTags)
          ? cms.seo.extraMetaTags
          : []
        ).map((tag, index) => {
          if (
            !String(tag?.key ?? "").trim() ||
            !String(tag?.value ?? "").trim()
          )
            return null;
          if (tag.type === "property")
            return (
              <meta
                key={`${tag.key}-${index}`}
                property={tag.key}
                content={tag.value}
              />
            );
          if (tag.type === "httpEquiv")
            return (
              <meta
                key={`${tag.key}-${index}`}
                httpEquiv={tag.key}
                content={tag.value}
              />
            );
          return (
            <meta
              key={`${tag.key}-${index}`}
              name={tag.key}
              content={tag.value}
            />
          );
        })}
        <JsonLdScript data={autoJsonLd} id="site-auto-json-ld" />
        {customJsonLd && <JsonLdScript data={customJsonLd} id="site-custom-json-ld" />}
      </head>
      <body suppressHydrationWarning className="min-h-full flex flex-col">
        {gtmId && <GoogleTagManager gtmId={gtmId} />}
        <ChatwootWidget />
        <GoogleTranslate />
        <QueryClint>
          <TooltipProvider>{children}</TooltipProvider>
        </QueryClint>
        <AppDialogHost />
        <Toaster position="top-right" richColors />
      </body>
    </html>
  );
}
