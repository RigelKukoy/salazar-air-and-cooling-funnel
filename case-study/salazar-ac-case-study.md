# Case Study: Turning Missed HVAC Calls into Prioritized, Zero-Duplicate Dispatch & Sales Opportunities

**Project:** Salazar Air & Cooling — Residential HVAC Conversion Funnel & AI Dispatch System  
**Live Demo:** [salazar-air-and-cooling-home.studio-site-salazar-air-and-cooling-home.workers.dev](https://salazar-air-and-cooling-home.studio-site-salazar-air-and-cooling-home.workers.dev)  
**Repository:** [github.com/RigelKukoy/salazar-air-and-cooling-funnel](https://github.com/RigelKukoy/salazar-air-and-cooling-funnel)

---

## 1. Executive Summary
Local home-service businesses (HVAC, plumbing, electrical) rarely have a *lead volume* problem—they have a **speed-to-lead, qualification, and dispatch-routing problem**. When an AC fails in 102°F Austin heat, the first company that confirms an arrival window wins the job.

This case study demonstrates an end-to-end **conversion funnel + asynchronous AI lead-management system** built for **Salazar Air & Cooling** (a South Austin residential HVAC demo company). It replaces slow contact forms and manual inbox triage with:
- **Sub-50ms edge territory qualification** (blocks out-of-area truck rolls before a calendar ever opens),
- **Instant 2-hour arrival window self-booking** (eliminates phone tag and voicemail drop-offs),
- **Asynchronous AI lead scoring & verified fault lookup** (flags safety emergencies and `$7k–$15k` replacement opportunities automatically),
- **Zero-duplicate CRM & Slack dispatch routing** (`requestId` idempotency + deterministic fallback + error alerting), and
- **Tier-specific branded confirmation emails** via Resend.

---

## 2. The Business Problem (Before)

| Bottleneck | What Happens Today | Revenue & Ops Impact |
| :--- | :--- | :--- |
| **Slow Mobile Pages & Voicemail Traps** | Homeowners submit a generic "Contact Us" form and wait hours for a callback—or hit voicemail after 5 PM. | High-intent emergency callers book the next competitor on Google within 5 minutes. |
| **Unqualified Out-of-Area Bookings** | Open booking links let homeowners 25 miles outside the service zone claim prime same-day slots. | Wasted dispatcher time canceling appointments and lost revenue from blocked local slots. |
| **Flat Inbox Triage** | A `$129` seasonal tune-up, a burning-smell electrical emergency, and a `10+ yr` failing unit (`$7k–$15k` replacement) all land in the same inbox. | Junior techs get sent to high-value replacement opportunities; urgent safety calls wait behind routine maintenance. |
| **Duplicate CRM Records & Fragile Forms** | Double-clicks or mobile retries create 2–3 duplicate contacts in HubSpot and duplicate Slack alerts; webhook outages break the form. | Dirty CRM pipeline, confused dispatchers calling the same customer twice, and lost leads when automation hiccups. |

---

## 3. The Solution Architecture (After)

```mermaid
flowchart LR
  A["7-Field Intake Form"] --> B["/api/book (Cloudflare Edge <50ms)"]
  B -->|"Outside South Austin ZIPs"| C["Polite Out-of-Area Card (No Calendar)"]
  B -->|"In-Area ZIP"| D["Instant 2-Hr Arrival Window (Cal.com)"]
  B -->|"ctx.waitUntil() Async"| E["n8n Webhook + Secret Gate"]
  E --> F["requestId Deduplication"]
  F --> G["Verified Fault Lookup + AI Lead Scorer"]
  G -->|"review_status === ok"| H["HubSpot Upsert + Deal Stage"]
  G -->|"review_status === ok"| I["Slack #leads Technician Brief"]
  G -->|"ok or holding fallback"| J["Branded Resend Email"]
  E -.->|"Any Failure"| K["Salazar-leads-error -> Slack Alert"]
```

### How It Improves Lead Management
1. **Instant Territory Gating at the Edge (`/api/book`):**
   - Validates email, phone, honeypot (`fax_extension`), human submission speed, and the 5-ZIP South Austin service area (`78704, 78744, 78745, 78748, 78749`) in `<50ms` on Cloudflare Workers.
   - Out-of-area leads receive a polite boundary message with the shop phone number—never an open calendar slot.
2. **Zero-Wait Booking + Non-Blocking Automation:**
   - In-area leads immediately see a live, pre-filled **2-hour arrival window** calendar (`Mon–Sat 07:00–19:00`, `2-hour` minimum notice).
   - `ctx.waitUntil()` fires the `n8n` webhook asynchronously so visitors never wait on AI or CRM latency—and even if `n8n` is temporarily down, the customer still books cleanly.
3. **Zero Duplicate Leads (`requestId` Idempotency):**
   - Every form session generates a `crypto.randomUUID()` preserved across retries. `n8n` checks `requestId` before creating HubSpot records, posting to Slack, or sending email.

### How It Improves the Sales Process
1. **Automatic Replacement-Flip Detection (`$7k–$15k` Ticket Upside):**
   - Capturing `unit_age` (`Under 5 yrs`, `5–10 yrs`, `10+ yrs`) lets the AI scorer automatically flag `AC Repair & Emergency` + `10+ yrs` leads as a **Flip Opportunity**.
   - Instead of sending a junior tune-up tech, dispatch routes a senior Comfort Advisor prepared to present Good / Better / Best flat-rate replacement options alongside the repair quote.
2. **Rescuing Calendar Drop-Offs:**
   - 40–50% of visitors open a booking calendar and get distracted before picking a slot. Because `n8n` already scored the lead and posted a structured **Technician Brief** to Slack `#leads` + HubSpot (`Urgent Dispatch`, `Qualified Quote`, `Future Nurture`), the office calls high-priority drop-offs back within minutes—armed with the exact symptom and equipment context.
3. **Zero-Hallucination Dispatch Briefs & Branded Follow-Up:**
   - A verified fault-code lookup feeds grounded context to the AI scorer (`temperature: 0`), preventing hallucinated diagnostics.
   - Every lead receives a clean, Gmail-safe branded Resend confirmation email tailored to their tier (`urgent`, `hot`, `warm`, or `holding` fallback) with their pre-filled booking link and 24/7 emergency phone number.

---

## 4. Visual Proof & System Artifacts

### Performance (Google PageSpeed Insights)
Fast load times directly protect paid-ad ROAS and mobile form completion rates:

| Desktop — **100 / 100 / 100 / 100** (`0.4s` LCP) | Mobile — **96 / 100 / 100 / 100** (`2.3s` LCP) |
| :---: | :---: |
| ![PageSpeed Desktop 100](assets/pagespeed-desktop.jpg) | ![PageSpeed Mobile 96](assets/pagespeed-mobile.png) |

### 16-Node Asynchronous `n8n` Workflow
![n8n SalazarAC Workflow](assets/n8n-workflow.png)

### Branded Transactional Confirmation Email (Resend)
<p align="center">
  <img src="assets/resend-email-preview.png" alt="Salazar Air & Cooling Resend Confirmation Email" width="520" />
</p>

---

## 5. Reliability & Verification
- **End-to-End Playwright Suite:** Verified all 3 live lead tiers (`urgent`, `hot`, `warm`) from browser form submission through `/api/book` → `n8n` → HubSpot → Slack → Resend, plus resilience tests confirming AI failure quarantine (`holding` fallback email) and active `Salazar-leads-error` Slack alerting.
- **Zero-Cost Edge Hosting:** Runs on Cloudflare Workers Static Assets (`19 ms` worker startup) with zero idle server cost; `n8n` can run locally via Docker or on a lightweight VPS depending on client volume.

---

## 6. Expected Business Impact for a 3–5 Truck HVAC Shop
- **Speed-to-Lead:** Drops from hours (manual callback) to **under 60 seconds** (instant self-booking + automated confirmation email + Slack dispatch card).
- **Dispatcher Efficiency:** Eliminates out-of-area calendar cancellations and duplicate CRM cleanup.
- **Higher Average Ticket:** Capturing `10+ yr` unit age at intake surfaces high-margin system-replacement conversations (`$7k–$15k`) before the truck even rolls.
