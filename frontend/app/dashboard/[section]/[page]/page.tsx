import {
  ClientDashboard,
  type DashboardPage,
  type DashboardSection,
} from "@/components/dashboard/client-dashboard";
import { notFound, redirect } from "next/navigation";

const sections = ["client-gallery", "store-gallery"];
const pages = [
  "dashboard",
  "collections",
  "collection-new",
  "library",
  "starred",
  "homepage",
  "email-templates",
  "album-design",
  "blog",
  "bookings",
  "marketing",
  "settings",
  "storage",
  "support",
  "account",
  "get-started",
  "storefront",
  "pricing",
  "products",
  "orders",
  "customers",
  "taxes",
  "shipping",
  "coupons",
];

export default async function DashboardSectionPage({
  params,
  searchParams,
}: {
  params: Promise<{ section: string; page: string }>;
  searchParams: Promise<{ collectionId?: string; template?: string }>;
}) {
  const { section, page } = await params;
  const { template } = await searchParams;
  if (!sections.includes(section)) notFound();
  if (section === "client-gallery" && page === "favorites") {
    redirect("/dashboard/client-gallery/collections");
  }
  if (!pages.includes(page)) notFound();
  if (section === "store-gallery" && page === "email-templates") redirect("/dashboard/client-gallery/email-templates" + (template ? "?template=" + encodeURIComponent(template) : ""));
  if (section === "store-gallery" && page === "pricing") {
    redirect("/dashboard/store-gallery/products");
  }

  return (
    <ClientDashboard
      section={section as DashboardSection}
      page={page as DashboardPage}
      emailTemplateId={page === "email-templates" && typeof template === "string" ? template : undefined}
    />
  );
}
