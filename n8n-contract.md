# Booking contract: site ↔ n8n (edge-first)

The booking form posts to the site's own `/api/book` (Cloudflare Worker, `app/pages/api/book.ts` → `lib/book-handler.ts`). Only that endpoint talks to n8n. The browser never sees the webhook URL or the secret.

The Worker answers the visitor from the edge — bot check, field validation, South Austin ZIP gate, `afterHours`, banner tier, Cal.com URL — and hands the n8n POST to `ctx.waitUntil`. Nothing waits on n8n: not the visitor, not the reply, not the worker's lifetime budget.

```
Browser ──POST /api/book──▶ Worker ──▶ edge answer in one frame
                                     └─ ctx.waitUntil ──POST N8N_WEBHOOK_URL (X-Booking-Secret)──▶ n8n
                                                                 ◀── { received: true, requestId } ── (ignored)
```

## 1. Request: Worker → n8n (background)

`POST <N8N_WEBHOOK_URL>`

| Header | Value |
|---|---|
| `Content-Type` | `application/json` |
| `X-Booking-Secret` | value of `BOOKING_SECRET` |

The workflow's first node compares `X-Booking-Secret` with its stored copy and stops on a mismatch or missing header. Use a constant-time compare if the node offers one.

Body. Every field is always present; the Worker has already validated and normalised it (`lib/booking.ts` `validateBooking`), and unknown fields are dropped.

| Field | Type | Rule |
|---|---|---|
| `name` | string | trimmed, 1–100 chars |
| `email` | string | trimmed, ≤ 254 chars, `local@domain.tld` shape |
| `phone` | string | 7–15 digits, spaces/dashes/dots/parens stripped; a leading `+` is kept, so `+63 917 123 4567` arrives as `+639171234567` and `(512) 555-0199` as `5125550199` |
| `zip` | string | exactly 5 digits. The Worker already rejected every ZIP outside `78704`, `78744`, `78745`, `78748`, `78749` with `out_of_area`, so n8n never sees an out-of-area lead |
| `service` | string | exactly one of `AC Repair & Emergency`, `Maintenance & Cleaning`, `New Unit Quote` |
| `unit_age` | string | exactly one of `Under 5 yrs`, `5–10 yrs` (en dash), `10+ yrs`, `Not sure`. The form always sends one; an untouched select sends `Not sure` |
| `issue` | string | trimmed, 1–1000 chars |
| `afterHours` | boolean | computed at the edge from the shop clock (`America/Chicago`): Sunday all day, or outside Mon–Sat 07:00–18:59. A visitor cannot set it |
| `utm_source` | string | ≤ 200 chars, may be `""` |
| `utm_medium` | string | ≤ 200 chars, may be `""` |
| `utm_campaign` | string | ≤ 200 chars, may be `""` |
| `page_url` | string | http(s) origin + path of the page the form was on, ≤ 2000 chars, may be `""` |
| `submitted_at` | string | UTC ISO-8601 instant ending in `Z` (browser clock at submit) |
| `requestId` | string | UUID v4, lower-case. Same value on a retry of the same inputs |

Anything outside those allowlists is a 422 at `/api/book` and never reaches n8n. The retired `message` field and the old `Emergency Repair` service are rejected.

Bots (filled `fax_extension` honeypot, or a submit under 3 s after the form loaded) get a fake success and are never forwarded. Out-of-area ZIPs are answered at the edge and never forwarded either.

Example:

```json
{
  "name": "Maria Lopez",
  "email": "maria@example.com",
  "phone": "+15125550199",
  "zip": "78745",
  "service": "AC Repair & Emergency",
  "unit_age": "10+ yrs",
  "issue": "Bedroom split AC stopped cooling this morning and water is dripping down the wall.",
  "afterHours": false,
  "utm_source": "google",
  "utm_medium": "cpc",
  "utm_campaign": "summer-repair",
  "page_url": "https://salazar.example/",
  "submitted_at": "2026-07-20T15:04:05.123Z",
  "requestId": "3f2b8c1e-9d4a-4b7e-8f21-6a5c0d9e1b23"
}
```

## 2. Reply: n8n → Worker (acknowledgement only)

```json
{ "received": true, "requestId": "3f2b8c1e-9d4a-4b7e-8f21-6a5c0d9e1b23" }
```

That is the whole reply contract. The Worker cancels the response body without parsing it, so the ack cannot change what the visitor sees, cannot time out, and cannot fail a booking. There is **no** `status`, no `lead`, no `calUrl` in it — those are edge facts now.

- **No Respond to Webhook nodes anywhere in the workflow.** The webhook node's own response is the ack; nothing downstream needs to answer.
- No timeout budget to design for: the Worker does not wait. A slow AI call, a slow HubSpot call or a cold start delays only the automation, never the visitor.
- Keep the ack small, JSON, and non-redirecting.

## 3. Dedup and replay (n8n must implement)

The browser keeps `requestId` across "Try again" and only makes a new one when an input changes. A background POST can be retried or re-delivered, so the same request can arrive twice.

1. After the secret check, look up `requestId` in a store that lives at least 24 h (n8n Data Table, Redis, Postgres, a Google Sheet keyed on the column).
2. Found: **stop immediately.** No second Slack card, no second HubSpot upsert, no second Resend email, no re-scoring. There is no reply to keep consistent, so stopping is the whole contract.
3. Not found: write the row (or a `processing` lock keyed on `requestId`) before the slow steps, then score, then notify.
4. Expire rows older than 24 h. On a downstream failure, release the lock so a retry is not blocked.
5. One error branch only: the workflow's error trigger logs the failed run and releases the lock.

## 4. AI is the single source of truth (no Switch)

`/api/book` already answered, so n8n has no reason to branch on the dropdown before the AI sees the lead.

```text
[1. Webhook POST] → [2. Secret Gate] → mismatch → stop
                   → [3. Dedup Get requestId] → hit → stop
                   → [4. Verified OEM Fault & Symptom Lookup]
                   → [5. AI Lead Scorer (temperature: 0)]
                        ├─ success → { lead, safety_flag, flip_opportunity, tech_brief, email_snippet }
                        └─ error / parse fail → [6. Deterministic Fallback] (maps service → lead + static copy)
                   → [7. Insert Row (requestId, ai_lead, zip, unit_age, tech_brief)]
                   → [8. Slack #leads | HubSpot Upsert | Resend confirmation]
```

- The AI's `lead` (`urgent | hot | warm`) drives Slack priority, HubSpot stage and Resend copy. It never drives the visitor's banner.
- The fallback node maps `AC Repair & Emergency` → `urgent`, `New Unit Quote` → `hot`, `Maintenance & Cleaning` → `warm`, and supplies clean static email copy.
- Dropdown wins ties on emergencies: never downgrade a customer who explicitly chose `AC Repair & Emergency`.
- `flip_opportunity` is deterministically `true` when `service === "AC Repair & Emergency"` and `unit_age === "10+ yrs"`.
- The AI prompt reads only `service`, `unit_age`, `issue`, `afterHours` and the verified lookup snippet. Never let it guess an HVAC fault code from raw memory.

The visitor's banner tier is a fixed edge map (`lib/booking.ts` `BANNER_TIERS`):

| `service` | `bannerTier` (edge) |
|---|---|
| `AC Repair & Emergency` | `urgent` |
| `New Unit Quote` | `hot` |
| `Maintenance & Cleaning` | `warm` |

So a maintenance request that the AI escalates to `urgent` (burning smell) still shows the calm warm banner while Slack goes red. That is intended: the visitor picked maintenance; dispatch decides urgency.

## 5. What the site does in each case

Every reply carries `afterHours` (boolean, edge clock). The n8n outcome is not part of any reply.

| Situation | `/api/book` reply | Visitor sees |
|---|---|---|
| Bot (honeypot / < 3 s) | 200 `{ status: "bot_ignored", afterHours }`, nothing forwarded | "Got it, {name}!…" receipt box, no calendar |
| ZIP outside the South Austin allowlist | 200 `{ status: "out_of_area", afterHours }`, nothing forwarded | boundary card listing `78704, 78744, 78745, 78748, 78749` + tap-to-call `(512) 555-0148`; no calendar |
| In area, all config present | 200 `{ status: "ok", bannerTier, afterHours, calUrl }` **immediately**; n8n fired in the background | tier banner (urgent / hot / warm) + the single `/book` calendar, prefilled with name and email; after-hours line when `afterHours` and the tier is urgent or hot |
| Invalid field (ZIP not 5 digits, unknown service or unit age, `issue` outside 1–1000, …) | 422 `{ status: "invalid", issues, afterHours }` | inline field messages |
| `N8N_WEBHOOK_URL`, `BOOKING_SECRET` or `CAL_BOOK_URL` missing/unusable | 503 `{ status: "unavailable", afterHours }`, nothing forwarded | amber box with the phone number + "Try again", inputs kept |
| Wrong method / content type / body > 16 KB / bad JSON | 405 / 415 / 413 / 400 `{ status: "bad_request", afterHours }` | amber box |
| `/api/book` unreachable or offline | (none) | amber box, no after-hours line |

The browser re-checks the envelope before it renders anything: an `ok` needs a known tier and a Cal.com URL that passes `safeCalUrl` (https, `cal.com` / `app.cal.com`, no userinfo, no port), or it degrades to the amber "Try again" box. Legacy shapes (`{ lead, calUrl }`, `{ ok: true, kind: … }`) are failures, never a received-with-link state.

## 6. Zapier / Make parity

Nothing in `/api/book` changes: point `N8N_WEBHOOK_URL` at a Catch Hook and the same fire-and-forget JSON arrives. Validation and the territory gate stay upstream — the automation never re-validates.

- No `Return Response` step: there is no reply to shape.
- Dedupe on `requestId` in an external table/sheet (Zapier has no workflow static data), same lock-and-release discipline.
- Same AI prompt (`temperature: 0`) with a deterministic fallback step, same downstream stages.

## 7. Configuration

Three Worker secrets, all declared in `astro.config.mjs` `env.schema` as optional server secrets so a missing one fails closed at request time (503) rather than breaking the build:

| Key | Value |
|---|---|
| `N8N_WEBHOOK_URL` | the n8n production webhook URL; must be `https:` (plain `http:` is allowed only for `localhost`) |
| `BOOKING_SECRET` | a long random string, e.g. `openssl rand -hex 32`; same value stored in the n8n workflow |
| `CAL_BOOK_URL` | the single Cal.com `/book` event, e.g. `https://cal.com/<owner-handle>/book`. Replace `<owner-handle>` with the account that owns the event; never ship a hard-coded handle, and never use `salazar` (that is a third party's account and `/salazar/book` 404s) |

Local dev: copy `.dev.vars.example` to `.dev.vars` (gitignored) and fill all three. If n8n runs on your machine, either point at `http://localhost:5678/webhook/…` or expose it with a Cloudflare Tunnel (`cloudflared tunnel --url http://localhost:5678`) and use the tunnel's https URL.

Production:

```sh
npx wrangler secret put N8N_WEBHOOK_URL
npx wrangler secret put BOOKING_SECRET
npx wrangler secret put CAL_BOOK_URL
```

Never put any of the three in `wrangler.jsonc` `vars`, in client code, or in a `PUBLIC_` variable.

## 8. Before launch

- n8n on an always-on host (n8n Cloud or a small VPS with HTTPS). Because the visitor is no longer blocked, a sleeping tunnel costs you the automation, not the booking — but it still costs you the lead.
- Confirm the Cal.com owner handle, then set `CAL_BOOK_URL`.
- Exercise the AI's parse-failure path once and confirm the deterministic fallback still posts Slack, HubSpot and Resend.
