"use client";

import Link from "next/link";
import { DropdownMenu as Menu } from "radix-ui";
import { CalendarDays, ChevronDown, Images, LayoutGrid, Smartphone, Store } from "lucide-react";
import { cn } from "@/lib/utils";

const products = [
  { key: "client-gallery", title: "Client Gallery", description: "Better way to share, deliver, proof and sell", href: "/dashboard/client-gallery", icon: Images },
  { key: "store-gallery", title: "Store Gallery", description: "Your online store for prints and downloads", href: "/dashboard/store-gallery", icon: Store },
  { key: "mobile-gallery", title: "Mobile Gallery App", description: "Create installable mobile-first photo apps", href: "/dashboard/mobile-gallery", icon: Smartphone },
  { key: "studio-management", title: "Studio Manager", description: "Projects, contacts, payments, bookings and documents", href: "/dashboard/studio-management/home", icon: CalendarDays },
] as const;

type ProductKey = (typeof products)[number]["key"] | "overview";

const iconStyle = "grid shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#5527c9] to-[#8a5cf0] text-white";

export function DashboardProductSwitcher({
  active,
  collapsed = false,
  onNavigate,
  className, translateStudio,
}: {
  active: ProductKey;
  collapsed?: boolean;
  onNavigate?: () => void;
  className?: string;
  translateStudio?: (value: string) => string;
}) {
  const current = products.find((product) => product.key === active);
  const Icon = current?.icon ?? LayoutGrid;
  const title = current?.title ?? "Overview";
  const displayTitle = active==="studio-management" && translateStudio ? translateStudio(title) : title;
  return (
    <Menu.Root>
      <Menu.Trigger asChild>
        <button
          type="button"
          aria-label={"Switch product: " + displayTitle}
          title={collapsed ? displayTitle : undefined}
          className={cn("flex h-11 min-w-0 items-center rounded-md text-left text-sm font-semibold leading-5 text-[#151515] outline-none transition hover:bg-[#f7f7f7] focus-visible:ring-2 focus-visible:ring-[#6337d8]", collapsed ? "w-11 justify-center" : "gap-3 px-2", className)}
        >
          <span className={cn(iconStyle, "size-8")}><Icon className="size-4" /></span>
          {!collapsed && <><span className="min-w-0">{displayTitle}</span><ChevronDown className="size-3 shrink-0 text-[#777]" /></>}
        </button>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content
          data-product-switcher
          align="start"
          alignOffset={-1}
          sideOffset={3}
          collisionPadding={16}
          className="z-[90] max-h-[var(--radix-dropdown-menu-content-available-height)] w-[342px] max-w-[calc(100vw-32px)] overflow-y-auto border border-[#e5e5e5] bg-white text-[#151515] shadow-[0_18px_45px_rgba(0,0,0,0.12)] outline-none"
        >
          <Menu.Group className="p-5">
            {products.map(({ key, title, description, href, icon: ProductIcon }) => (
              <Menu.Item asChild key={key} className="outline-none" onSelect={onNavigate}>
                <Link href={href} aria-current={active === key ? "page" : undefined} className="flex cursor-pointer items-start gap-4 px-2 py-4 transition-colors hover:bg-[#fafafa] data-[highlighted]:bg-[#f7f7f7]">
                  <span className={cn(iconStyle, "mt-1 grid size-10")}><ProductIcon className="size-5" /></span>
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="text-sm font-semibold leading-5 text-[#151515]">{key==="studio-management"&&translateStudio?translateStudio(title):title}</span>
                    <span className="text-xs font-normal leading-5 text-[#777]">{key==="studio-management"&&translateStudio?translateStudio(description):description}</span>
                  </span>
                </Link>
              </Menu.Item>
            ))}
          </Menu.Group>
          <Menu.Item asChild onSelect={onNavigate} className="outline-none">
            <Link href="/dashboard/overview" aria-current={active === "overview" ? "page" : undefined} className="flex min-h-16 items-center justify-center gap-2 bg-[#f7f7f7] px-5 py-5 text-sm font-normal text-[#333] transition-colors hover:bg-[#f0f0f0] data-[highlighted]:bg-[#f0f0f0]">
              <LayoutGrid className="size-4 text-[#999]" /> View Overview
            </Link>
          </Menu.Item>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
