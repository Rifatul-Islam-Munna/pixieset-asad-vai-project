import { redirect } from "next/navigation";
import { getAdminMailTestStatus } from "@/actions/admin";
import { getUser } from "@/actions/auth";
import { AdminSystemTestingPage } from "@/components/dashboard/admin-system-testing-page";

export default async function Page() {
  const user = await getUser();
  if (user?.role !== "admin") redirect("/login");
  const initialStatus = await getAdminMailTestStatus();
  return <AdminSystemTestingPage initialStatus={initialStatus} />;
}
