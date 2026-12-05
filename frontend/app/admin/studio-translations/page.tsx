import { redirect } from "next/navigation";
import { getUser } from "@/actions/auth";
import { getAdminStudioLanguage } from "@/actions/admin";
import { AdminStudioTranslationsPage } from "@/components/dashboard/admin-studio-translations-page";

export default async function Page(){
  const user=await getUser();
  if(user?.role!=="admin")redirect("/login");
  return <AdminStudioTranslationsPage initial={await getAdminStudioLanguage()}/>;
}
