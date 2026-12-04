/** Template-level studio name wins; existing templates inherit branding. */
export function resolveTemplateStudioName(template: { studioName?: string } | undefined, ...fallbacks: (string | undefined)[]): string {
  return [template?.studioName, ...fallbacks].map((name) => typeof name === "string" ? name.replace(/[\r\n]+/g, " ").trim().slice(0, 120) : "").find(Boolean) || "";
}
