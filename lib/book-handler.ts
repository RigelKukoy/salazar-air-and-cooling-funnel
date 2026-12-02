// /api/book core, kept free of astro imports so it is testable with plain Request/Response.
// Order is the contract: method → content type → size cap → JSON → bot → validate → ZIP gate →
// config → edge reply + background n8n handoff.
// The visitor's reply never waits on n8n: the POST is passed to `deps.waitUntil` and its outcome is
// logged with the requestId only. Never echoes or logs the secret, the webhook URL, or visitor PII.
// Enforced by: lib/book-handler.test.ts.
import { isServedZip } from "./business";
import {
  bannerTierFor,
  isAfterHours,
  isBot,
  safeCalUrl,
  validateBooking,
  withPrefill,
  type BookReply,
  type BookingRequest,
} from "./booking";

export const MAX_BODY_BYTES = 16 * 1024;

export interface BookDeps {
  webhookUrl: string | undefined;
  /** Optional secondary webhook for the 3-min unbooked form-lead recovery workflow. */
  recoveryWebhookUrl?: string | undefined;
  secret: string | undefined;
  /** Cal.com /book event; the owner handle is configuration, never a literal in this repo. */
  calUrl: string | undefined;
  fetch: typeof fetch;
  now: () => Date;
  log: (msg: string, data?: unknown) => void;
  /** Hands the n8n POST to the platform (`ctx.waitUntil`) without blocking the visitor's reply. */
  waitUntil: (promise: Promise<unknown>) => void;
}

function reply(status: number, body: BookReply, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });
}

/** Reads at most `max` bytes; null when the stream is longer. */
async function readCapped(body: ReadableStream<Uint8Array> | null, max: number): Promise<string | null> {
  if (body === null) return "";
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder().decode(all);
}

/** https only, except plain http to a loopback host for local n8n. */
function usableWebhook(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol === "https:") return u.href;
    if (u.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname)) return u.href;
  } catch {
    // fall through
  }
  return null;
}

/** Fire-and-forget n8n POST. Never rejects: a dead tunnel must not surface as an unhandled rejection
 * inside waitUntil, and the visitor has already been answered either way. */
async function forward(booking: BookingRequest, webhook: string, secret: string, deps: BookDeps): Promise<void> {
  try {
    const upstream = await deps.fetch(webhook, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Booking-Secret": secret },
      body: JSON.stringify(booking),
    });
    // The ack body is informational; dropping it frees the connection without parsing anything.
    await upstream.body?.cancel().catch(() => {});
    if (upstream.status < 200 || upstream.status > 299) {
      deps.log("book: n8n non-2xx", { requestId: booking.requestId, status: upstream.status });
    }
  } catch (err) {
    // Error messages can embed the URL; log the error class only.
    deps.log("book: n8n unreachable", { requestId: booking.requestId, error: err instanceof Error ? err.name : "unknown" });
  }
}

export async function handleBook(request: Request, deps: BookDeps): Promise<Response> {
  const afterHours = isAfterHours(deps.now());

  if (request.method !== "POST") {
    return reply(405, { status: "bad_request", afterHours }, { Allow: "POST" });
  }

  const mediaType = (request.headers.get("Content-Type") ?? "").split(";")[0]!.trim().toLowerCase();
  if (mediaType !== "application/json") {
    return reply(415, { status: "bad_request", afterHours });
  }

  const declared = Number(request.headers.get("Content-Length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return reply(413, { status: "bad_request", afterHours });
  }
  const text = await readCapped(request.body, MAX_BODY_BYTES);
  if (text === null) return reply(413, { status: "bad_request", afterHours });

  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return reply(400, { status: "bad_request", afterHours });
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return reply(400, { status: "bad_request", afterHours });
  }

  // Bots get a fake success, so the trap is not observable, and never touch n8n.
  if (isBot(body as Record<string, unknown>)) {
    return reply(200, { status: "bot_ignored", afterHours });
  }

  const checked = validateBooking(body);
  if (!checked.ok) return reply(422, { status: "invalid", issues: checked.issues, afterHours });
  const fields = checked.value;

  // Territory is an edge answer, not a field error: no calendar, no n8n, no truck roll.
  if (!isServedZip(fields.zip)) {
    return reply(200, { status: "out_of_area", afterHours });
  }

  // Fail closed: never promise a calendar or forward a lead without all three pieces of config.
  const webhook = usableWebhook(deps.webhookUrl);
  const secret = deps.secret;
  const calUrl = safeCalUrl(deps.calUrl);
  if (webhook === null || !secret || calUrl === null) {
    deps.log("book: booking config missing", { requestId: fields.requestId });
    return reply(503, { status: "unavailable", afterHours });
  }

  const booking: BookingRequest = { ...fields, afterHours };
  deps.waitUntil(forward(booking, webhook, secret, deps));

  const recoveryWebhook = usableWebhook(deps.recoveryWebhookUrl);
  if (recoveryWebhook !== null) {
    deps.waitUntil(
      forward(
        {
          ...booking,
          name: fields.name,
          email: fields.email,
          phone: fields.phone,
          service: fields.service,
          zip: fields.zip,
        },
        recoveryWebhook,
        secret,
        deps,
      ),
    );
  }

  return reply(200, {
    status: "ok",
    bannerTier: bannerTierFor(fields.service),
    afterHours,
    calUrl: withPrefill(calUrl, fields.name, fields.email),
  });
}
