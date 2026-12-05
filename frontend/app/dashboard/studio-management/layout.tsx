import { cookies } from "next/headers";
import { StudioLanguageProvider } from "@/components/studio/studio-language-provider";
import { studioGetLanguageOverrides } from "@/actions/studio";
import type { ReactNode } from "react";

export default async function StudioManagementLayout({children}:{children:ReactNode}) {
  const cookie=(await cookies()).get("studio_ui_language")?.value;
  const language=cookie==="el"?"el":"en";
  const overrides=await studioGetLanguageOverrides().catch(()=>[]);
  return <StudioLanguageProvider initialLanguage={language} initialOverrides={overrides}>{children}</StudioLanguageProvider>;
}
