import { redirect } from "next/navigation";
import { getAdminDashboard } from "@/actions/admin";
import { getUser } from "@/actions/auth";
import { AdminPlanEditor } from "@/components/dashboard/admin-plan-editor";

export default async function NewAdminPlanPage() {
  const user = await getUser();
  if (user?.role !== "admin") redirect("/login");
  const data = await getAdminDashboard();
  return <AdminPlanEditor studioPlans={data.plans.filter(p=>p.productType==="studio-manager"&&p.active)} />;
}
