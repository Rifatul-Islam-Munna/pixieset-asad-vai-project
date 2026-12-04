export type CollectionAudience = "subscribers" | "access" | "participants";
export type CollectionCampaignScope = { collectionId: string; name: string; publicLink: string; allowedEmails: string[]; clientEmails: string[] };
export type CollectionAudienceContact = { _id: string; email: string; collectionName: string; source: string; marketingOptIn: boolean };

export function collectionEmailAudience(scope: CollectionCampaignScope, registrations: readonly { collectionId: string; email: string; marketingOptIn: boolean; source?: string; sources?: string[] }[], audience: CollectionAudience, participantEmails: readonly string[] = []): CollectionAudienceContact[] {
  const rows = new Map<string, CollectionAudienceContact>();
  const add = (email: string, source: string, optedIn: boolean) => {
    const address = String(email ?? "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) return;
    const existing = rows.get(address);
    rows.set(address, { _id: address, email: address, collectionName: scope.name, source: existing?.source || source, marketingOptIn: Boolean(existing?.marketingOptIn || optedIn) });
  };
  const scoped = registrations.filter((row) => String(row.collectionId) === String(scope.collectionId));
  const subscribers = new Set(scoped.filter((row) => row.marketingOptIn).map((row) => row.email.trim().toLowerCase()));
  if (audience === "subscribers") {
    scoped.filter((row) => row.marketingOptIn).forEach((row) => add(row.email, "Marketing subscriber", true));
  } else if (audience === "access") {
    const addAccess = (email: string) => add(email, "Email access / assigned client", subscribers.has(email.trim().toLowerCase()));
    scope.allowedEmails.forEach(addAccess);
    scope.clientEmails.forEach(addAccess);
    scoped.filter((row) => [row.source, ...(row.sources ?? [])].some((source) => /email-registration|email-access|gallery-access/i.test(source || ""))).forEach((row) => addAccess(row.email));
  } else {
    scoped.forEach((row) => add(row.email, "Gallery participant", row.marketingOptIn));
    scope.allowedEmails.forEach((email) => add(email, "Email access / assigned client", subscribers.has(email.trim().toLowerCase())));
    scope.clientEmails.forEach((email) => add(email, "Assigned client", subscribers.has(email.trim().toLowerCase())));
    participantEmails.forEach((email) => add(email, "Gallery participant", subscribers.has(email.trim().toLowerCase())));
  }
  return [...rows.values()].sort((a, b) => a.email.localeCompare(b.email));
}

export function selectedAudienceEmails(selected: readonly string[], contacts: readonly { email: string }[]) {
  const permitted = new Set(contacts.map((contact) => contact.email.trim().toLowerCase()));
  return [...new Set(selected.map((email) => email.trim().toLowerCase()))].filter((email) => permitted.has(email));
}
