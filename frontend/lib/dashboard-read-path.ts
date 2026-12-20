// A small, explicit list of owner-dashboard JSON reads. Never proxy arbitrary URLs.
export function isDashboardReadPath(value: string): boolean {
  if (!value || value.length > 4096 || !value.startsWith("/") || value.startsWith("//") || /[\\#\r\n]/.test(value)) return false;
  const pathname = value.split("?")[0];
  if (pathname.includes("%") || pathname.includes("..") || pathname.includes("//")) return false;
  return /^(?:\/collections(?:\/(?:dashboard-overview|dashboard-notifications|[a-f\d]{24}(?:\/(?:activity|images|face-reindex-status|images\/direct-upload\/status|upload-processing-status|store-catalog))?))?|\/user\/get-my-profile|\/homepages\/me|\/settings\/(?:watermark|preset|email-template|branding|preference|integration|marketing|album-design|blog-post)|\/store\/(?:orders|dashboard|collection\/[a-f\d]{24}\/catalog|catalog\/price-sheets(?:\/[a-f\d]{24}(?:\/galleries)?)?))$/i.test(pathname);
}
