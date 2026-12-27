import type { Metadata } from "next";
import { StudioManager } from "@/components/studio/studio-manager";

export const metadata: Metadata = {
  title: "Studio Manager | Gallerista",
  robots: { index: false, follow: false },
};

export default async function StudioManagerPage({
  params, searchParams,
}: {
  params: Promise<{ section?: string[] }>;
  searchParams: Promise<{ contactId?:string; communicationId?:string; eventId?:string; new?:string }>;
}) {
  const { section } = await params;
  const query=await searchParams;
  return <StudioManager key={(section||[]).join("/")+"|"+String(query.new||"")+"|"+String(query.contactId||"")+"|"+String(query.communicationId||"")+"|"+String(query.eventId||"")}
    page={section?.[0] || "home"}
    projectId={section?.[0] === "projects" ? section?.[1] : undefined}
    sessionTypeId={section?.[0] === "session-types" ? section?.[1] : undefined}
    initialContactId={typeof query.contactId==="string"?query.contactId:undefined}
    initialCommunicationId={typeof query.communicationId==="string"?query.communicationId:undefined}
    initialEventId={typeof query.eventId==="string"?query.eventId:undefined}
    newContact={query.new==="1"}
  />;
}
