import type { Metadata } from "next";
import { Alegreya, EB_Garamond, Inter, GFS_Didot, GFS_Neohellenic, Fira_Sans, Roboto, Noto_Serif_Display, Geist_Mono, Manrope, Noto_Naskh_Arabic, Noto_Sans, Noto_Sans_Arabic, Noto_Serif } from "next/font/google";
import { cookies } from "next/headers";
import { CookieConsent } from "@/components/cookie-consent";
import { BrowserStorageSync } from "@/components/browser-storage-sync";
import "./globals.css";
import { cn } from "@/lib/utils";
import { TooltipProvider } from "@/components/ui/tooltip";
import QueryClint from "@/lib/queryclient";
import { Toaster } from "@/components/ui/sonner";
import { AppDialogHost } from "@/components/ui/app-dialog-host";
import { getHomeCmsShell } from "@/lib/home-cms-server";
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

const greekSans = Noto_Sans({ subsets: ["latin", "greek", "greek-ext", "cyrillic"], variable: "--font-greek-sans", display: "swap", adjustFontFallback: false, preload: false });
const greekSerif = Noto_Serif({ subsets: ["latin", "greek", "greek-ext", "cyrillic"], variable: "--font-greek-serif", display: "swap", adjustFontFallback: false, preload: false });

const coverAlegreya = Alegreya({ subsets: ["greek", "greek-ext", "latin"], variable: "--font-cover-alegreya", display: "swap", adjustFontFallback: false, preload: false });
const coverGaramond = EB_Garamond({ subsets: ["greek", "greek-ext", "latin"], variable: "--font-cover-garamond", display: "swap", adjustFontFallback: false, preload: false });
const coverInter = Inter({ subsets: ["greek", "greek-ext", "latin"], variable: "--font-cover-inter", display: "swap", adjustFontFallback: false, preload: false });
const coverDidot = GFS_Didot({ subsets: ["greek", "greek-ext", "latin"], weight: "400", variable: "--font-cover-didot", display: "swap", adjustFontFallback: false, preload: false });
const coverNeohellenic = GFS_Neohellenic({ subsets: ["greek", "greek-ext", "latin"], weight: ["400", "700"], variable: "--font-cover-neohellenic", display: "swap", adjustFontFallback: false, preload: false });
const coverFira = Fira_Sans({ subsets: ["greek", "greek-ext", "latin"], weight: ["400", "600", "700"], variable: "--font-cover-fira", display: "swap", adjustFontFallback: false, preload: false });
const coverRoboto = Roboto({ subsets: ["greek", "greek-ext", "latin"], variable: "--font-cover-roboto", display: "swap", adjustFontFallback: false, preload: false });
const coverSerifDisplay = Noto_Serif_Display({ subsets: ["greek", "greek-ext", "latin"], variable: "--font-cover-serif-display", display: "swap", adjustFontFallback: false, preload: false });
const arabicSans = Noto_Sans_Arabic({ subsets: ["arabic"], variable: "--font-arabic-sans", display: "swap", preload: false });
const arabicSerif = Noto_Naskh_Arabic({ subsets: ["arabic"], variable: "--font-arabic-serif", display: "swap", preload: false });

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  preload: false,
  subsets: ["latin"],
});

export async function generateMetadata(): Promise<Metadata> {
  const cms = await getHomeCmsShell();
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
  const cms = await getHomeCmsShell();
  const savedLanguage = (await cookies()).get("home_language")?.value;
  const language = (savedLanguage || cms.defaultLanguage) === "gr" ? "gr" : "en";
  const policy = cms.legal[language].cookies;
  const rootDomain = String(process.env.ROOT_DOMAIN || process.env.NEXT_PUBLIC_ROOT_DOMAIN || "gallerista.app")
    .trim().toLowerCase().replace(/^https?:\/\//, "").split(/[/:]/)[0];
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
        coverAlegreya.variable,
        coverGaramond.variable,
        coverInter.variable,
        coverDidot.variable,
        coverNeohellenic.variable,
        coverFira.variable,
        coverRoboto.variable,
        coverSerifDisplay.variable,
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
        <BrowserStorageSync />
        <CookieConsent gtmId={gtmId} rootDomain={rootDomain} language={language} banner={{ title: policy.bannerTitle, message: policy.bannerMessage }}>
          <QueryClint>
            <TooltipProvider>{children}</TooltipProvider>
          </QueryClint>
        </CookieConsent>
        <AppDialogHost />
        <Toaster position="top-right" richColors />
      </body>
    </html>
  );
}
