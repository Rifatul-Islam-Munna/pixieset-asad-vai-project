"use client";

import { useState, type ComponentType } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  BarChart3,
  ChevronDown,
  FileImage,
  FileText,
  FlaskConical,
  HardDrive,
  Images,
  Mail,
  MessageCircle,
  Newspaper,
  Package,
  ReceiptText,
  Search,
  ShieldCheck,
  ShoppingBag,
  Users,
  Wallet,
} from "lucide-react";
import { cn } from "@/lib/utils";

export type AdminSidebarTab =
  | "overview"
  | "users"
  | "collections"
  | "plans"
  | "free-plan"
  | "stripe"
  | "vip-support"
  | "cms"
  | "seo"
  | "terms"
  | "privacy"
  | "cookies";

type Item = {
  label: string;
  icon: ComponentType<{ className?: string }>;
  href?: string;
  tab?: AdminSidebarTab;
};

const groups: { id: string; label: string; items: Item[] }[] = [
  {
    id: "workspace",
    label: "Workspace",
    items: [
      { label: "Dashboard", icon: BarChart3, tab: "overview" },
      { label: "Users", icon: Users, tab: "users" },
      { label: "Collections", icon: Images, tab: "collections" },
      { label: "Storage Cleanup", icon: HardDrive, href: "/admin/storage-cleanup" },
      { label: "Studio Translations", icon: FileText, href: "/admin/studio-translations" },
    ],
  },
  {
    id: "commerce",
    label: "Sales & Billing",
    items: [
      { label: "Purchase History", icon: ReceiptText, href: "/admin/purchase-history" },
      { label: "Plans", icon: Package, tab: "plans" },
      { label: "Free Plan", icon: HardDrive, tab: "free-plan" },
      { label: "Payment Settings", icon: Wallet, tab: "stripe" },
      { label: "Default Products", icon: ShoppingBag, href: "/admin/default-products" },
    ],
  },
  {
    id: "communication",
    label: "Communication",
    items: [
      { label: "Email Templates", icon: Mail, href: "/admin/email-templates" },
      { label: "Plan Expiry Reminders", icon: Mail, href: "/admin/plan-expiry-reminders" },
      { label: "System Testing", icon: FlaskConical, href: "/admin/system-testing" },
      { label: "VIP Support", icon: MessageCircle, tab: "vip-support" },
    ],
  },
  {
    id: "website",
    label: "Website & Content",
    items: [
      { label: "Homepage Editor", icon: FileImage, tab: "cms" },
      { label: "Dynamic Pages", icon: FileText, href: "/admin/pages" },
      { label: "Cover Templates", icon: Images, href: "/admin/cover-templates" },
      { label: "Blog Posts", icon: Newspaper, href: "/admin/blogs" },
      { label: "SEO", icon: Search, tab: "seo" },
      { label: "Terms of Service", icon: FileText, tab: "terms" },
      { label: "Privacy Policy", icon: ShieldCheck, tab: "privacy" },
      { label: "Cookie Policy", icon: ShieldCheck, tab: "cookies" },
    ],
  },
];

function itemHref(item: Item) {
  return item.href ?? (item.tab === "overview" ? "/admin" : `/admin?tab=${item.tab}`);
}

export function AdminSidebar({
  activeTab,
  onTabChange,
  brandText = "Gallerista",
  brandLogo,
}: {
  activeTab?: AdminSidebarTab;
  onTabChange?: (tab: AdminSidebarTab) => void;
  brandText?: string;
  brandLogo?: string;
}) {
  const pathname = usePathname();
  const selectedTab = activeTab ?? "overview";
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    workspace: true,
    commerce: true,
    communication: true,
    website: true,
  });

  const isActive = (item: Item) =>
    item.tab
      ? pathname === "/admin" && selectedTab === item.tab
      : Boolean(item.href && (pathname === item.href || pathname.startsWith(item.href + "/")));

  return (
    <div className="flex min-h-full flex-col">
      <Link href="/admin" className="flex min-h-12 items-center gap-3 rounded-xl px-2" aria-label="Admin dashboard">
        {brandLogo ? (
          <img src={brandLogo} alt={brandText} className="max-h-9 max-w-[145px] object-contain" />
        ) : (
          <>
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#6337d8] text-white">
              <Activity className="size-4" />
            </span>
            <span className="truncate text-base font-bold tracking-tight text-[#24212e]">{brandText || "Gallerista"}</span>
          </>
        )}
      </Link>

      <div className="mt-7 px-3 text-[10px] font-bold uppercase tracking-[0.2em] text-[#a09ba9]">Administration</div>
      <nav className="mt-3 flex-1 space-y-3" aria-label="Admin navigation">
        {groups.map((group) => {
          const expanded = Boolean(openGroups[group.id]);
          const groupActive = group.items.some(isActive);
          return (
            <section key={group.id} className="rounded-xl">
              <button
                type="button"
                onClick={() => setOpenGroups((current) => ({ ...current, [group.id]: !expanded }))}
                aria-expanded={expanded}
                className={cn(
                  "flex h-9 w-full items-center justify-between rounded-lg px-3 text-left text-[10px] font-bold uppercase tracking-[0.16em] transition",
                  groupActive ? "text-[#6337d8]" : "text-[#8a8592] hover:bg-[#f7f5fb] hover:text-[#4c4658]",
                )}
              >
                {group.label}
                <ChevronDown className={cn("size-3.5 transition-transform", expanded && "rotate-180")} />
              </button>
              {expanded && (
                <div className="mt-1 space-y-1">
                  {group.items.map((item) => {
                    const active = isActive(item);
                    const Icon = item.icon;
                    const className = cn(
                      "flex min-h-10 items-center gap-3 rounded-lg px-3 text-left text-[13px] font-semibold transition",
                      active
                        ? "bg-[#6337d8] text-white shadow-[0_5px_14px_rgba(99,55,216,0.18)]"
                        : "text-[#55515e] hover:bg-[#f4f0fc] hover:text-[#6337d8]",
                    );
                    if (item.tab && onTabChange) {
                      return (
                        <button key={item.label} type="button" onClick={() => onTabChange(item.tab!)} className={cn("w-full", className)} aria-current={active ? "page" : undefined}>
                          <Icon className="size-4 shrink-0" />
                          <span>{item.label}</span>
                        </button>
                      );
                    }
                    return (
                      <Link key={item.label} href={itemHref(item)} className={className} aria-current={active ? "page" : undefined}>
                        <Icon className="size-4 shrink-0" />
                        <span>{item.label}</span>
                      </Link>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })}
      </nav>
      <div className="mt-6 rounded-xl border border-[#eeeaf5] bg-[#faf9fd] p-3">
        <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#8a8592]">Admin workspace</p>
        <p className="mt-1 text-xs leading-5 text-[#77717f]">Manage users, sales, communication and website content from one place.</p>
      </div>
    </div>
  );
}
