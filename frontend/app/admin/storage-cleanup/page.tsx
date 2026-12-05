import { redirect } from "next/navigation";
import { getUser } from "@/actions/auth";
import { getAdminThumbnailCleanup } from "@/actions/admin";
import { AdminStorageCleanupPage } from "@/components/dashboard/admin-storage-cleanup-page";

export default async function Page() {
  const user = await getUser();
  if (user?.role !== "admin") redirect("/login");
  const initialStatus = await getAdminThumbnailCleanup();
  return <AdminStorageCleanupPage initialStatus={initialStatus} />;
}
