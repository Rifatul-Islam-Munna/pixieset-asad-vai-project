import { cookies } from "next/headers";

export const HOMEPAGE_ACCESS_SECONDS = 12 * 60 * 60;
export function homepageAccessCookie(slug: string) {
  return "homepage_access_" + slug.toLowerCase();
}

export async function homepageAccessHeaders(slug: string): Promise<Record<string, string>> {
  const token = (await cookies()).get(homepageAccessCookie(slug))?.value;
  return token ? { "x-homepage-access": token } : {};
}
