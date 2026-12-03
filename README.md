# Salazar Air & Cooling — Conversion Funnel & AI Dispatch Automation

> **Live Demo:** [salazar-hvac.rigelworks.workers.dev](https://salazar-hvac.rigelworks.workers.dev)
>
> A conversion-focused residential HVAC booking funnel wired to **instant Cloudflare edge territory validation**, a **unified 2-hour arrival window calendar**, and an **asynchronous `n8n` AI lead-scoring & dispatch pipeline** (HubSpot + Slack + Resend) — engineered for **100/100/100/100 Desktop PageSpeed** and **zero duplicate leads**.

---

## Why This Exists (The Business Problem)
Most local service websites leak leads in three places:
1. **Slow pages & voicemail traps** — homeowners with a broken AC in 102°F heat bounce if a form spins or says *"we'll call you back."*
2. **Wasted truck rolls & duplicate CRM records** — out-of-area requests book calendar slots, and double-clicks create 3 copies of the same lead in HubSpot/Slack.
3. **Unprioritized dispatch** — a routine tune-up and a burning-smell emergency sit in the same inbox with no technician brief.

**How this funnel solves all three:**
- **Instant Edge Gating (`<50ms`):** `/api/book` validates honeypot, speed check, and the South Austin ZIP allowlist (`78704, 78744, 78745, 78748, 78749`) at the Cloudflare edge. In-area leads unlock live 2-hour arrival windows immediately while `ctx.waitUntil()` triggers `n8n` in the background.
- **Zero Duplicate Leads:** Every form session generates a `requestId` (`crypto.randomUUID()`) preserved across retries; `n8n` deduplicates on `requestId` before touching HubSpot, Slack, or Resend.
- **Resilient AI Triage:** AI scores every lead (`urgent` / `hot` / `warm`), flags safety hazards and `10+ yr` replacement-flip opportunities, and writes a structured technician brief — backed by a deterministic `holding` fallback (`review_status === 'ok'`) and a dedicated `Salazar-leads-error` Slack alert workflow.

---

## Performance Proof (Google PageSpeed Insights)

| Desktop — **100 / 100 / 100 / 100** (`0.4s` LCP) | Mobile — **96 / 100 / 100 / 100** (`2.3s` LCP) |
| :---: | :---: |
| ![PageSpeed Desktop 100](docs/pagespeed-desktop.jpg) | ![PageSpeed Mobile 96](docs/pagespeed-mobile.png) |

---

## System Architecture

```mermaid
flowchart LR
  A["Visitor submits 7-field form"] --> B["/api/book (Cloudflare Worker)"]
  B -->|"ZIP outside South Austin"| C["Polite Out-of-Area Card (no calendar)"]
  B -->|"In-area (<50ms)"| D["Instant 2-Hr Arrival Window (Cal.com)"]
  B -->|"ctx.waitUntil() async"| E["n8n Webhook + Secret Gate"]
  E --> F["requestId Deduplication"]
  F --> G["AI Lead Scorer + Deterministic Fallback"]
  G --> H["HubSpot Upsert"]
  G --> I["Slack #leads Dispatch Card"]
  G --> J["Resend Branded Confirmation Email"]
  E -.->|"On any failure"| K["Salazar-leads-error -> Slack Alert"]
```

---

## `n8n` AI Lead Scoring & Dispatch Workflow (16 Nodes)

![n8n SalazarAC Workflow](docs/n8n-workflow.png)

- **Main workflow (sanitized):** [`n8n/salazar-ac-workflow.sanitized.json`](n8n/salazar-ac-workflow.sanitized.json)
- **Error workflow (sanitized):** [`n8n/salazar-leads-error.sanitized.json`](n8n/salazar-leads-error.sanitized.json)
- **API contract:** [`n8n-contract.md`](n8n-contract.md)

---

## Missed-Call & After-Hours AI Voice Receptionist ("Sal")

Extending the same backend into a 24/7 bilingual (English / Spanish) phone receptionist powered by **Vapi + Deepgram Flux + n8n + Cal.com + HubSpot + Resend + Slack**:

```mermaid
flowchart LR
  A["Inbound Call (24/7)"] --> B["Vapi Voice Agent ('Sal')"]
  B -->|"Mid-call tool: book_appointment"| C["n8n: Vapi-tools -> Cal.com 2-Hr Slot"]
  B -->|"Safety hazard"| D["Thermostat & Breaker OFF -> handoff_to_human"]
  B -->|"end-of-call-report"| E["n8n: Voice-call-summary"]
  E --> F["callSid Dedup + Ledger Join + Level 2 Email Cleanup"]
  F --> G["Confidence-Gated Post-Call Booking (>= 0.8)"]
  G --> H["HubSpot Contact + Linked Ticket"]
  G --> I["Slack #leads (Booked Only)"]
  G --> J["Resend Branded Email (Booked vs. Recovery Link)"]
  K["Cal.com BOOKING_CREATED"] --> L["n8n: Cal-Booking-Confirmed -> Email + Slack + HubSpot"]
```

![n8n Voice Call Summary Workflow](docs/voice-call-summary-workflow.jpg)

<details>
<summary><strong>Step-by-Step Workflow Breakdown (7 Stages)</strong></summary>

1. **Webhook Intake, Auth & Idempotency**
   ![Stage 1: Intake & Auth](docs/voice-step-1-intake.png)
2. **Ledger Join & AI Dispatch Brief (Level 2 Email Cleanup)**
   ![Stage 2: Ledger & AI Summary](docs/voice-step-2-ledger-ai.png)
3. **Confidence-Gated Post-Call Booking (`>= 0.8`)**
   ![Stage 3: Post-Call Booking](docs/voice-step-3-postcall-booking.png)
4. **Slack `#leads` (Booked Only)**
   ![Stage 4: Slack Alert](docs/voice-step-4-slack.png)
5. **HubSpot CRM (Contact Upsert + Linked Ticket)**
   ![Stage 5: HubSpot CRM](docs/voice-step-5-hubspot.png)
6. **Resend Branded Email (Booked vs. Recovery)**
   ![Stage 6: Resend Email](docs/voice-step-6-resend.png)
7. **Finalize & Mark Done**
   ![Stage 7: Finalize](docs/voice-step-7-finalize.png)

</details>

- **Voice Call Summary (sanitized):** [`n8n/voice-call-summary.sanitized.json`](n8n/voice-call-summary.sanitized.json)
- **Vapi Mid-Call Tools (sanitized):** [`n8n/vapi-tools.sanitized.json`](n8n/vapi-tools.sanitized.json)
- **Web Form 3-Min Churn Recovery (sanitized):** [`n8n/web-form-booking-recovery.sanitized.json`](n8n/web-form-booking-recovery.sanitized.json)
- **Cal.com Closed-Loop Confirmation (sanitized):** [`n8n/cal-booking-confirmed.sanitized.json`](n8n/cal-booking-confirmed.sanitized.json)

### Key Engineering Highlights
- **3 Live Tools + Guardrails:** `book_appointment` (ZIP + future-date + 2-hr notice validation), `capture_details` (fallback), and `handoff_to_human` (strict affirmative-hazard rule: burning smell, sparks, gas odor, flooding).
- **Confidence-Gated Post-Call Fallback:** If live booking fails but the transcript shows a clear requested slot (`booking_confidence >= 0.8`), `Voice-call-summary` automatically books the slot post-call.
- **Level 2 Post-Call Email Cleanup:** Extracts and cleans spoken email artifacts from the full transcript before writing to HubSpot or Resend.
- **Closed-Loop Recovery:** Unbooked callers and web-form leads (after a 3-minute churn-catch wait) receive a branded recovery email with a 1-click Cal.com link; booked leads receive a clean confirmation email with no booking link.

---

## Branded Transactional Confirmation Email (Resend)

Tailored dynamically across all 3 lead tiers (`urgent` / `hot` / `warm`) plus a `holding` fallback, styled with Salazar's exact design tokens (`#00669d` anchored brand header, `#fcf6ed` warm paper CTA & footer bands, `#d6cdbf` hairline frame) for crisp rendering in Gmail light mode:

<p align="center">
  <img src="docs/resend-email-preview.png" alt="Salazar Air & Cooling Resend Confirmation Email" width="540" />
</p>

---

## Verification & Reliability
- **End-to-End Playwright Suite:** Verified all 3 happy paths (`urgent` / `hot` / `warm` live through `/api/book` → `n8n` → HubSpot → Slack → Resend) plus resilience tests (AI failure quarantine → `holding` fallback email, and `Salazar-leads-error` wiring).
- **Zero-Downtime Demo Resilience:** Because `/api/book` uses `ctx.waitUntil()`, visitors always get their instant booking calendar even when local `n8n` is offline.

## Local Development & Deployment
```bash
bun install
bun run build
bun x wrangler login
bun x wrangler deploy
```
