export const EVENT_TYPES: [string, string][] = [
  ["wedding", "Wedding"], ["baptism", "Baptism"], ["wedding-baptism", "Wedding & Baptism"],
  ["civil-wedding", "Civil Wedding"], ["corporate-event", "Corporate Event"], ["product-photography", "Product Photography"],
  ["portrait", "Portrait"], ["commercial", "Commercial"], ["family", "Family"], ["event", "Event"],
  ["meeting", "Meeting"], ["personal", "Personal"], ["other", "Other"],
];

const GENERIC_ROLES = ["Client", "Organizer", "Primary Contact", "Participant"] as const;

const ROLE_PRESETS: Record<string, readonly string[]> = {
  wedding: ["Groom", "Bride", "Partner", "Wedding Planner", "Best Man", "Maid of Honor", "Family Member"],
  baptism: ["Child", "Parent / Guardian", "Godparent", "Family Member"],
  "wedding-baptism": ["Groom", "Bride", "Partner", "Child", "Parent / Guardian", "Godparent", "Wedding Planner", "Family Member"],
  "civil-wedding": ["Groom", "Bride", "Partner", "Witness", "Wedding Planner", "Family Member"],
  "corporate-event": ["Organizer", "Company Representative", "Event Coordinator", "Speaker", "VIP Guest", "Attendee"],
  "product-photography": ["Client", "Brand Representative", "Product Manager", "Art Director", "Model", "Stylist"],
  portrait: ["Client", "Portrait Subject", "Model", "Parent / Guardian", "Stylist"],
  commercial: ["Client", "Brand Representative", "Agency Representative", "Art Director", "Producer", "Model", "Stylist"],
  family: ["Client", "Parent / Guardian", "Child", "Family Member", "Grandparent"],
  event: ["Organizer", "Host", "Guest of Honor", "Participant", "VIP Guest", "Venue Contact"],
  meeting: ["Client", "Organizer", "Company Representative", "Attendee", "Primary Contact"],
  personal: ["Client", "Primary Contact", "Subject", "Guest", "Family Member"],
  other: GENERIC_ROLES,
  birthday: ["Host", "Birthday Celebrant", "Parent / Guardian", "Organizer", "Guest"],
  graduation: ["Graduate", "Parent / Guardian", "Organizer", "Family Member"],
  sports: ["Athlete", "Coach", "Team Representative", "Organizer", "Participant"],
  conference: ["Organizer", "Speaker", "Sponsor Representative", "Attendee", "VIP Guest"],
  engagement: ["Partner", "Client", "Organizer", "Family Member"],
  newborn: ["Baby", "Parent / Guardian", "Family Member"],
  concert: ["Performer", "Artist Representative", "Organizer", "Venue Contact"],
  school: ["Student", "Parent / Guardian", "Teacher", "School Representative", "Organizer"],
};

const ALIASES: Record<string, string> = {
  "wedding-and-baptism": "wedding-baptism",
  corporate: "corporate-event",
  "corporate-photography": "corporate-event",
  product: "product-photography",
  "portrait-photography": "portrait",
  "portrait-session": "portrait",
  "commercial-photography": "commercial",
  "family-photography": "family",
  "family-session": "family",
  "birthday-party": "birthday",
  "graduation-photography": "graduation",
  "sports-event": "sports",
  "sports-photography": "sports",
  "engagement-photography": "engagement",
  "newborn-photography": "newborn",
  "school-photography": "school",
  "music-event": "concert",
};

export function normalizeStudioEventType(value: string) {
  return value.trim().toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

// Suggestions only: changing an event type never modifies its saved people.
export function suggestedEventPeopleRoles(eventType: string): string[] {
  const key = normalizeStudioEventType(eventType);
  const canonical = Object.hasOwn(ALIASES, key) ? ALIASES[key] : key;
  if (Object.hasOwn(ROLE_PRESETS, canonical)) return [...ROLE_PRESETS[canonical]];
  // Keep wedding/baptism suggestions for older custom labels without forcing
  // unrelated custom events into a wedding-specific form.
  const words = new Set(key.split("-"));
  if (words.has("wedding") && words.has("baptism")) return [...ROLE_PRESETS["wedding-baptism"]];
  if (words.has("wedding")) return [...ROLE_PRESETS.wedding];
  if (words.has("baptism")) return [...ROLE_PRESETS.baptism];
  return [...GENERIC_ROLES];
}

// Move a person's details to another role without overwriting an occupied slot.
export function moveStudioEventPerson<T extends {id?:string;role:string;firstName?:string;lastName?:string;mobile?:string;phone?:string;email?:string;address?:string;number?:string;postcode?:string;city?:string;contactId?:string}>(people:readonly T[],index:number,role:string):T[]{
  if(!people[index]||!role||role===people[index].role)return [...people];
  return people.map((person,i)=>i===index?{...person,role}:person).filter((person,i)=>i===index||!(person.role===role&&person.id?.startsWith("preset-")&&![person.firstName,person.lastName,person.mobile,person.phone,person.email,person.address,person.number,person.postcode,person.city,person.contactId].some(Boolean)));
}
