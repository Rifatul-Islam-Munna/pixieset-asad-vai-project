import type { Metadata } from "next";
import { DashboardHelp } from "@/components/dashboard/dashboard-help";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return <>{children}<DashboardHelp /></>;
}
