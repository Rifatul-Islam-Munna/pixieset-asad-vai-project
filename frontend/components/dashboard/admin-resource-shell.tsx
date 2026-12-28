"use client";

import type { ReactNode } from "react";
import { AdminSidebar } from "@/components/dashboard/admin-sidebar";

export function AdminResourceShell({ active, title, subtitle, action, children }: {
  active: "covers" | "emails" | "products" | "blogs" | "pages" | "purchases" | "system" | "storage" | "studio-translations" | "expiry-reminders";
  title: string;
  subtitle: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <main className="min-h-screen bg-[#f3f3f1] text-[#171717]" data-admin-resource={active}>
      <div className="grid min-h-screen lg:grid-cols-[270px_minmax(0,1fr)]">
        <aside className="border-b border-[#eeeaf3] bg-white p-4 lg:sticky lg:top-0 lg:h-screen lg:overflow-y-auto lg:border-b-0 lg:border-r">
          <AdminSidebar brandText="Gallerista" />
        </aside>
        <section className="min-w-0 p-4 sm:p-7 lg:p-10">
          <div className="flex flex-wrap items-start justify-between gap-5 border-b border-[#e7e3ec] pb-6">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#777]">Admin management</p>
              <h1 className="mt-2 text-3xl font-semibold tracking-tight">{title}</h1>
              <p className="mt-3 max-w-2xl text-sm leading-6 text-[#666]">{subtitle}</p>
            </div>
            {action}
          </div>
          <div className="mt-7">{children}</div>
        </section>
      </div>
    </main>
  );
}
