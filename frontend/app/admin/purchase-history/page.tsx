import { redirect } from "next/navigation";
import { getAdminPurchaseHistory } from "@/actions/admin";
import { getUser } from "@/actions/auth";
import { AdminPurchaseHistoryPage } from "@/components/dashboard/admin-purchase-history-page";

export default async function Page() {
  const user = await getUser();
  if (user?.role !== "admin") redirect("/login");
  const initialData = await getAdminPurchaseHistory({ page: 1, limit: 25 });
  return <AdminPurchaseHistoryPage initialData={initialData} />;
}
