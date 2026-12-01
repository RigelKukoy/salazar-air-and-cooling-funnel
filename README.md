# Salazar Air & Cooling — Conversion Funnel & AI Dispatch Automation

> **Live Demo:** [salazar-air-and-cooling-home.studio-site-salazar-air-and-cooling-home.workers.dev](https://salazar-air-and-cooling-home.studio-site-salazar-air-and-cooling-home.workers.dev)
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
