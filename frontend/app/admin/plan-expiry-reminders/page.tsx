import { redirect } from "next/navigation";
import { getUser } from "@/actions/auth";
import { getAdminExpiryReminders } from "@/actions/admin";
import { AdminExpiryRemindersPage } from "@/components/dashboard/admin-expiry-reminders-page";

export default async function Page(){
  const user=await getUser();
  if(user?.role!=="admin")redirect("/login");
  return <AdminExpiryRemindersPage initial={await getAdminExpiryReminders()}/>;
}
