# Salazar Air & Cooling — Conversion Funnel + AI Dispatch Automation

> **Interactive Portfolio Demo:** A conversion-focused residential HVAC landing page wired to instant edge territory validation, a unified 2-hour arrival window booking calendar, and an asynchronous `n8n` AI lead-scoring & dispatch pipeline (HubSpot + Slack + Resend) with zero duplicate leads.

## Architecture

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

## Key Engineering Highlights
- **Edge-First UX (`<50ms`):** `/api/book` validates honeypot, speed check, and South Austin ZIP allowlist (`78704, 78744, 78745, 78748, 78749`) at the Cloudflare edge, revealing the 2-hour arrival window calendar immediately while handing off to `n8n` via `ctx.waitUntil()`.
- **Zero Duplicate Leads:** Client generates a `requestId` (`crypto.randomUUID()`) preserved across retries; `n8n` deduplicates on `requestId` before touching HubSpot, Slack, or Resend.
- **Resilient AI Triage:** `review_status === 'ok'` gating with a deterministic `holding` fallback ensures invalid or failed AI runs never break customer communications.
- **Branded Transactional Email:** Responsive, Gmail-safe HTML email (Anchored `#00669d` Brand Header + Architectural Hairline Frame) tailored to `urgent`, `hot`, `warm`, and `holding` tiers.

## Repository Contents
- `n8n/salazar-ac-workflow.sanitized.json` — Main asynchronous AI lead scoring & dispatch workflow (secrets & IDs stripped).
- `n8n/salazar-leads-error.sanitized.json` — Dedicated error-trigger workflow wired to Slack.
- `n8n-contract.md` — Request/response contract between `/api/book` and `n8n`.

## Local Development & Deployment
```bash
bun install
bun run build
bun x wrangler login
bun x wrangler deploy
```
