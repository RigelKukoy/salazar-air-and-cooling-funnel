// Booking rules shared by the form island (components/BookingForm.tsx) and /api/book
// (lib/book-handler.ts). Pure and isomorphic: no DOM, no astro imports, web-standard APIs only.
// Edge-first: /api/book answers from these rules alone and hands the n8n POST to the platform in the
// background, so nothing here may wait on, or parse, a webhook reply.
// Enforced by: lib/booking.test.ts (every boundary, envelope and hours edge) and
// lib/book-handler.test.ts (the server re-applies these before anything reaches n8n).
import { HOURS, isService, isUnitAge, ZIP_MESSAGE, type Service, type UnitAge } from "./business";

/** Field caps. The client mirrors them as maxLength so a typo never hits the server. */
export const LIMITS = {
  name: 100,
  email: 254,
  /** Raw phone input before stripping formatting. */
  phoneRaw: 30,
  issue: 1000,
  utm: 200,
  pageUrl: 2000,
  /** Cap on the Cal.com booking URL the edge hands back. */
  calUrl: 2000,
} as const;

/** D10: a submit sooner than this after the form loaded is a bot. */
export const BOT_MIN_ELAPSED_MS = 3000;
/** The browser gives /api/book this long; the edge itself answers in one frame. */
export const CLIENT_TIMEOUT_MS = 10_000;

export const LEADS = ["urgent", "hot", "warm"] as const;
export type Lead = (typeof LEADS)[number];
export const CAL_HOSTS = ["cal.com", "app.cal.com"] as const;

/** Fields the visitor types; the rest are filled by the island. */
export const VISIBLE_FIELDS = ["name", "email", "phone", "zip", "service", "unit_age", "issue"] as const;
export type VisibleField = (typeof VISIBLE_FIELDS)[number];

/** Everything the visitor sent, after validation. */
export interface BookingFields {
  name: string;
  email: string;
  /** 7–15 digits, formatting stripped; a leading `+` is kept for international numbers. */
  phone: string;
  zip: string;
  service: Service;
  /** Always sent; an untouched select arrives as "Not sure". */
  unit_age: UnitAge;
  issue: string;
  utm_source: string;
  utm_medium: string;
  utm_campaign: string;
  page_url: string;
  /** UTC ISO instant ending in Z. */
  submitted_at: string;
  /** UUID v4, lower-case. n8n dedups on it for 24 h. */
  requestId: string;
}

/** The n8n payload: validated fields plus the edge-computed afterHours flag. */
export interface BookingRequest extends BookingFields {
  /** Computed at the edge from the shop clock, never read from the visitor's body. */
  afterHours: boolean;
}
export type BookingField = keyof BookingFields;
export type FieldIssues = Partial<Record<BookingField, string>>;
export type Result<T, E> = { ok: true; value: T } | { ok: false; issues: E };

/** Inline messages. ZIP is the PRODUCT.md copy; the rest are functional defaults pending copy. */
export const FIELD_MESSAGES: Record<BookingField, string> = {
  name: "Enter your full name.",
  email: "Enter an email address like name@example.com.",
  phone: "Enter a phone number with 7 to 15 digits.",
  zip: ZIP_MESSAGE,
  service: "Choose a service.",
  unit_age: "Choose your unit's age.",
  issue: `Tell us what's happening in ${LIMITS.issue} characters or fewer.`,
  utm_source: "Invalid value.",
  utm_medium: "Invalid value.",
  utm_campaign: "Invalid value.",
  page_url: "Invalid value.",
  submitted_at: "Invalid value.",
  requestId: "Invalid value.",
};

/** The only shapes /api/book returns. n8n's background ack is never forwarded to the browser. */
export type BookReply =
  | { status: "ok"; bannerTier: Lead; afterHours: boolean; calUrl: string }
  | { status: "out_of_area"; afterHours: boolean }
  | { status: "bot_ignored"; afterHours: boolean }
  | { status: "invalid"; issues: FieldIssues; afterHours: boolean }
  | { status: "unavailable"; afterHours: boolean }
  | { status: "bad_request"; afterHours: boolean };

const EMAIL = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;
const ZIP_FORMAT = /^\d{5}$/;
/** Digits with an optional single leading `+`; spaces, dashes, dots and parens are formatting. */
const PHONE_CHARS = /^\+?[\d\s().-]+$/;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function boundedText(v: unknown, max: number, min = 1): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t.length >= min && t.length <= max ? t : null;
}

/** 7–15 digits (E.164-ish). Formatting is stripped; a leading `+` survives so +63 numbers stay
 * unambiguous for n8n. No country-code guessing: a bare 11-digit number keeps all its digits. */
export function normalizePhone(v: unknown): string | null {
  if (typeof v !== "string" || v.length > LIMITS.phoneRaw) return null;
  const raw = v.trim();
  if (!PHONE_CHARS.test(raw)) return null;
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 7 || digits.length > 15) return null;
  return raw.startsWith("+") ? `+${digits}` : digits;
}

function httpUrlOrEmpty(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  if (t === "") return "";
  if (t.length > LIMITS.pageUrl) return null;
  try {
    const u = new URL(t);
    return u.protocol === "https:" || u.protocol === "http:" ? t : null;
  } catch {
    return null;
  }
}

function utcInstant(v: unknown): string | null {
  if (typeof v !== "string" || !ISO_UTC.test(v)) return null;
  const d = new Date(v);
  // Round-trip rejects impossible calendar dates (Feb 30 rolls over to Mar 2).
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 19) === v.slice(0, 19) ? v : null;
}

/** Shape-validates every field. Unknown keys are dropped, never forwarded — `afterHours` included:
 * the edge computes it, so a visitor cannot claim after-hours. ZIP is checked for shape only; the
 * South Austin territory gate lives in the handler and answers `out_of_area`, not a field error. */
export function validateBooking(input: unknown): Result<BookingFields, FieldIssues> {
  const src = isRecord(input) ? input : {};
  const issues: FieldIssues = {};
  const pick = <T>(field: BookingField, value: T | null): T => {
    if (value === null) issues[field] = FIELD_MESSAGES[field];
    return value as T;
  };

  const emailRaw = boundedText(src.email, LIMITS.email);
  const value: BookingFields = {
    name: pick("name", boundedText(src.name, LIMITS.name)),
    email: pick("email", emailRaw !== null && EMAIL.test(emailRaw) ? emailRaw : null),
    phone: pick("phone", normalizePhone(src.phone)),
    zip: pick("zip", typeof src.zip === "string" && ZIP_FORMAT.test(src.zip.trim()) ? src.zip.trim() : null),
    service: pick("service", isService(src.service) ? src.service : null),
    unit_age: pick("unit_age", isUnitAge(src.unit_age) ? src.unit_age : null),
    issue: pick("issue", boundedText(src.issue, LIMITS.issue)),
    utm_source: pick("utm_source", boundedText(src.utm_source, LIMITS.utm, 0)),
    utm_medium: pick("utm_medium", boundedText(src.utm_medium, LIMITS.utm, 0)),
    utm_campaign: pick("utm_campaign", boundedText(src.utm_campaign, LIMITS.utm, 0)),
    page_url: pick("page_url", httpUrlOrEmpty(src.page_url)),
    submitted_at: pick("submitted_at", utcInstant(src.submitted_at)),
    requestId: pick("requestId", typeof src.requestId === "string" && UUID_V4.test(src.requestId) ? src.requestId.toLowerCase() : null),
  };

  if (!isRecord(input)) return { ok: false, issues };
  return Object.keys(issues).length === 0 ? { ok: true, value } : { ok: false, issues };
}

/** D10: honeypot filled, or submitted under 3 s after load, or timing missing ⇒ bot (fail closed). */
export function isBot(body: Record<string, unknown>): boolean {
  const honeypot = body.fax_extension;
  if (honeypot !== undefined && honeypot !== "") return true;
  const elapsed = body.elapsed_ms;
  return typeof elapsed !== "number" || !Number.isFinite(elapsed) || elapsed < BOT_MIN_ELAPSED_MS;
}

export function isLead(v: unknown): v is Lead {
  return typeof v === "string" && (LEADS as readonly string[]).includes(v);
}

/** A Cal.com booking URL: https, host exactly cal.com or app.cal.com, no userinfo or port. */
export function safeCalUrl(v: unknown): string | null {
  if (typeof v !== "string" || v.length > LIMITS.calUrl) return null;
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    return null;
  }
  if (u.protocol !== "https:") return null;
  if (!(CAL_HOSTS as readonly string[]).includes(u.hostname)) return null;
  if (u.username !== "" || u.password !== "" || u.port !== "") return null;
  return u.href;
}

/** Cal.com prefill. searchParams.set encodes and replaces any existing value. */
export function withPrefill(calUrl: string, name: string, email: string): string {
  const u = new URL(calUrl);
  u.searchParams.set("name", name);
  u.searchParams.set("email", email);
  return u.href;
}

/** Visitor banner tier: a fixed service map computed at the edge. n8n's AI `lead` drives Slack,
 * HubSpot and Resend only; it never changes what the visitor sees. */
export const BANNER_TIERS: Record<Service, Lead> = {
  "AC Repair & Emergency": "urgent",
  "New Unit Quote": "hot",
  "Maintenance & Cleaning": "warm",
};

export function bannerTierFor(service: Service): Lead {
  return BANNER_TIERS[service];
}

// Module scope: one formatter per isolate, not one per request.
const CHICAGO = new Intl.DateTimeFormat("en-US", {
  timeZone: HOURS.timeZone,
  weekday: "short",
  hour: "numeric",
  hourCycle: "h23",
});

/** D11 on Intl parts: Sunday all day, and outside Mon–Sat 07:00–18:59 shop time. */
export function isClosedAt(weekday: string, hour: number): boolean {
  const h = hour === 24 ? 0 : hour; // some engines print midnight as 24 even with h23
  if (!(HOURS.openDays as readonly string[]).includes(weekday) || !Number.isInteger(h)) return true;
  return h < HOURS.openHour || h >= HOURS.closeHour;
}

export function isAfterHours(date: Date): boolean {
  let weekday = "";
  let hour = Number.NaN;
  for (const p of CHICAGO.formatToParts(date)) {
    if (p.type === "weekday") weekday = p.value;
    if (p.type === "hour") hour = Number(p.value);
  }
  return isClosedAt(weekday, hour);
}

/** What the island renders after a reply from /api/book. */
export type ClientOutcome =
  | { kind: "booked"; tier: Lead; calUrl: string; afterHours: boolean }
  | { kind: "received"; afterHours: boolean }
  | { kind: "out_of_area"; afterHours: boolean }
  | { kind: "invalid"; issues: Partial<Record<VisibleField, string>> }
  | { kind: "failed"; afterHours: boolean };

/** Client guardrail on the edge envelope. The browser re-checks the tier and calUrl before it
 * renders a calendar: an `ok` without both degrades to `failed` (amber + Try again), never to a
 * received-with-link state. Anything that is not the edge envelope — a legacy `{ lead, calUrl }`,
 * a proxy page, a 5xx — is `failed` too. */
export function interpretBookReply(status: number, json: unknown): ClientOutcome {
  const body = isRecord(json) ? json : {};
  const afterHours = body.afterHours === true;
  if (status === 200) {
    if (body.status === "ok") {
      const calUrl = safeCalUrl(body.calUrl);
      if (isLead(body.bannerTier) && calUrl !== null) return { kind: "booked", tier: body.bannerTier, calUrl, afterHours };
      return { kind: "failed", afterHours };
    }
    if (body.status === "out_of_area") return { kind: "out_of_area", afterHours };
    if (body.status === "bot_ignored") return { kind: "received", afterHours };
  }
  if (status === 422 && body.status === "invalid" && isRecord(body.issues)) {
    const issues: Partial<Record<VisibleField, string>> = {};
    for (const f of VISIBLE_FIELDS) if (f in body.issues) issues[f] = FIELD_MESSAGES[f];
    if (Object.keys(issues).length > 0) return { kind: "invalid", issues };
  }
  return { kind: "failed", afterHours };
}
