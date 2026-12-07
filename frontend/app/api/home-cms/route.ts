import { NextResponse } from "next/server";
import { getHomeCms, getHomeCmsEmailTemplates } from "@/lib/home-cms-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(request: Request) {
  const emailOnly = new URL(request.url).searchParams.get("scope") === "email-templates";
  const cms = emailOnly ? await getHomeCmsEmailTemplates() : await getHomeCms();
  const data = emailOnly ? { emailTemplates: cms.emailTemplates } : cms;
  return NextResponse.json(
    { data },
    {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
      },
    },
  );
}
