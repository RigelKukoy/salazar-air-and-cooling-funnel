// Single source for the business facts the page, the booking form and /api/book share.
// Demo facts (PRODUCT.md "## Demo facts") live here once; swap them here for a real client.
// Enforced by: lib/business.test.ts (seo.json openingHours parity, ZIP rule, service allowlist).

export const PHONE = {
  display: "(512) 555-0148",
  href: "tel:+15125550148",
} as const;

/** Demo shop address and inbox (made up). The contact section, footer and map embed read these. */
export const ADDRESS = {
  street: "2417 Ferndale Ln, Suite B",
  city: "Austin, TX 78745",
  oneLine: "2417 Ferndale Ln, Suite B, Austin, TX 78745",
  /** Keyless Google Maps embed centred on South Austin 78745 (the street is fictional). */
  mapEmbed: "https://www.google.com/maps?q=South+Austin,+TX+78745&z=13&output=embed",
} as const;

export const EMAIL = {
  display: "hello@salazar-air.example",
  href: "mailto:hello@salazar-air.example",
} as const;

/** The three services: card titles, the form's "Service Needed" options and the server allowlist. */
export const SERVICES = ["AC Repair & Emergency", "Maintenance & Cleaning", "New Unit Quote"] as const;
export type Service = (typeof SERVICES)[number];

export function isService(value: unknown): value is Service {
  return typeof value === "string" && (SERVICES as readonly string[]).includes(value);
}

/** South Austin only: this exact list, never a prefix. Client and server both call this. */
export const ZIP_ALLOWLIST = ["78704", "78744", "78745", "78748", "78749"] as const;
export const ZIP_MESSAGE =
  "We serve South Austin ZIPs 78704, 78744, 78745, 78748, 78749. Not sure? Call (512) 555-0148.";

export function isServedZip(value: unknown): value is string {
  return typeof value === "string" && (ZIP_ALLOWLIST as readonly string[]).includes(value);
}

/** Approximate AC age. The second option uses an en dash; the client and n8n match it exactly. */
export const UNIT_AGES = ["Under 5 yrs", "5–10 yrs", "10+ yrs", "Not sure"] as const;
export type UnitAge = (typeof UNIT_AGES)[number];

export function isUnitAge(value: unknown): value is UnitAge {
  return typeof value === "string" && (UNIT_AGES as readonly string[]).includes(value);
}

/** Opening hours in the shop's zone. Feeds the footer, the afterHours check in /api/book and
 * (by parity test) seo.json `business.openingHours`. Sunday is closed except emergencies. */
export const HOURS = {
  timeZone: "America/Chicago",
  /** Weekday short names as Intl "en-US" `weekday: "short"` prints them. */
  openDays: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
  /** 24 h clock, opening hour inclusive, closing hour exclusive. */
  openHour: 7,
  closeHour: 19,
  /** schema.org openingHours form of the same rule. */
  schemaOrg: "Mo-Sa 07:00-19:00",
  display: {
    days: "Mon–Sat 7 AM–7 PM",
    sunday: "Sunday closed except emergencies",
    emergency: "Emergency line 24/7",
  },
} as const;

/** In-page anchors. Every "Book Now" / "Book this →" is `<a href="#book" data-book>`; a service
 * card adds `data-book-service="<one of SERVICES>"`. The booking island owns the click handling. */
export const ANCHORS = {
  top: "top",
  services: "services",
  about: "about",
  reviews: "reviews",
  book: "book",
  faq: "faq",
  promise: "promise",
} as const;
