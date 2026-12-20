import Link from "next/link";
import { CookieSettingsButton } from "@/components/cookie-consent";
import { cookies } from "next/headers";
import { getHomeCmsShell } from "@/lib/home-cms-server";
import type { HomeLanguage } from "@/lib/home-cms";

export default async function CookiePolicyPage({ searchParams }: { searchParams: Promise<{ lang?: string }> }) {
  const [cms, params, cookieStore] = await Promise.all([getHomeCmsShell(), searchParams, cookies()]);
  const saved = cookieStore.get("home_language")?.value;
  const lang: HomeLanguage = params.lang === "gr" || (!params.lang && (saved || cms.defaultLanguage) === "gr") ? "gr" : "en";
  const page = cms.legal[lang].cookies;

  return (
    <main lang={lang === "gr" ? "el" : "en"} className="min-h-screen bg-neutral-100 px-4 py-10 text-neutral-950 sm:px-8 sm:py-16">
      <article className="mx-auto max-w-3xl rounded-2xl bg-white p-6 shadow-sm sm:p-12">
        <div className="flex items-center justify-between gap-4 text-sm">
          <a href="/" className="font-semibold underline">{lang === "gr" ? "Αρχική" : "Home"}</a>
          <div className="flex gap-4"><Link href="?lang=en">EN</Link><Link href="?lang=gr">ΕΛ</Link></div>
        </div>
        <h1 className="mt-8 text-3xl font-semibold sm:text-4xl">{page.title}</h1>
        <p className="mt-6 whitespace-pre-line text-base leading-7 text-neutral-700">{page.content}</p>
        <div className="mt-8"><CookieSettingsButton language={lang} /></div>
      </article>
    </main>
  );
}
