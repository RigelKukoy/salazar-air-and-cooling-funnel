// Booking island (client:visible from sections/06-call-to-action.astro). Owns every a[data-book] click
// on the page, the seven-field form, D9 requestId reuse, D10 honeypot/timing and the result boxes,
// including the single /book embed every in-area request lands on. The edge answers instantly with
// `{ status, bannerTier, afterHours, calUrl }`; n8n runs behind ctx.waitUntil and never shapes the UI.
// Field rules and the envelope guardrail come from lib/booking.ts (tested there); nothing is re-derived here.
// Styles live in the section's <style> (:global under #book). No motion: state changes are instant.
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
  type SubmitEvent,
} from "react";
import { ANCHORS, isService, PHONE, SERVICES, UNIT_AGES } from "../lib/business";
import {
  CLIENT_TIMEOUT_MS,
  FIELD_MESSAGES,
  interpretBookReply,
  LIMITS,
  validateBooking,
  VISIBLE_FIELDS,
  type ClientOutcome,
  type Lead,
  type VisibleField,
} from "../lib/booking";

type Values = Record<VisibleField, string>;
type Issues = Partial<Record<VisibleField, string>>;
type Shown = Exclude<ClientOutcome, { kind: "invalid" }> & { name: string };
type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
interface ControlProps {
  id: string;
  name: VisibleField;
  value: string;
  required: true;
  "aria-invalid"?: true;
  "aria-describedby"?: string;
  autoComplete?: string;
  maxLength?: number;
  placeholder?: string;
  ref: (el: Control | null) => void;
  onBlur: () => void;
  onChange: (e: ChangeEvent<Control>) => void;
}

const EMPTY: Values = {
  name: "",
  email: "",
  phone: "",
  zip: "",
  service: "",
  // Optional in the UI, but always sent: an untouched row reads "Not sure", never an empty string.
  unit_age: "Not sure",
  issue: "",
};

// copy.md, section call-to-action (verbatim).
const COPY = {
  labels: {
    name: "Full Name",
    email: "Email",
    phone: "Phone",
    zip: "ZIP",
    service: "Service Needed",
    unit_age: "Approximate Age of AC Unit",
    issue: "What's Happening?",
  } satisfies Record<VisibleField, string>,
  placeholder:
    "e.g., Bedroom split AC stopped cooling this morning and water is dripping down the wall",
  submit: "Book Now",
  submitting: "Checking Tech Availability...",
  // Same single /book calendar for all three tiers; only the dispatch message above it changes.
  banners: {
    urgent:
      "Repair / Emergency Request Logged — Claim the next open 2-hour arrival window below, or call (512) 555-0148 now for immediate dispatch.",
    hot: "Free On-Site Measurement Confirmed — Pick a 2-hour window below for your Comfort Advisor visit.",
    warm: "Maintenance Request Received — Pick your preferred 2-hour arrival window below.",
  } satisfies Record<Lead, string>,
  embedHead: "Choose Your 2-Hour Arrival Window",
  embedFallback: "Choose your arrival window",
  outOfArea: (n: string) =>
    `Thanks, ${n}! Our trucks currently cover South Austin neighborhoods (78704, 78744, 78745, 78748, 78749). Just outside our boundary? Call (512) 555-0148 and our dispatcher can check if a nearby truck can squeeze you in.`,
  // bot_ignored: the edge answered a bot with a fake success, so the form clears like a receipt.
  received: (n: string) =>
    `Got it, ${n}! Your request is in — check your inbox for the confirmation link. Nothing within a minute? Call (512) 555-0148.`,
  // offline, 5xx, or an `ok` whose calendar failed the guardrail: inputs stay in the form for "Try again".
  failure:
    "We couldn't confirm your request. Please call (512) 555-0148, the fastest way to reach us.",
  retry: "Try again",
  afterHours:
    "After hours? For no-cooling emergencies, call (512) 555-0148 now. We answer 24/7.",
};
const CAL_EMBED_SCRIPT = "https://app.cal.com/embed/embed.js";
const CAL_ORIGIN = "https://app.cal.com";

/** Cal brand theme: every hex is a verbatim brand/tokens.json value (see mapping in code). */
const CAL_THEME_VARS: Record<string, string> = {
  "cal-brand": "#00669d", // brand.primary
  "cal-brand-emphasis": "#00547f", // brand.primary-hover
  "cal-brand-text": "#ffffff", // on-primary
  "cal-brand-subtle": "#d7edf9", // footer-muted (idle accent; tint reserved for hover)
  "cal-brand-accent": "#ffffff", // on-primary
  "cal-text": "#12100e", // ink
  "cal-text-emphasis": "#12100e", // ink
  "cal-text-subtle": "#4d4740", // ink-muted
  "cal-text-muted": "#7a7168", // field-border (placeholder #d9d1c5 too faint for text)
  "cal-text-inverted": "#ffffff", // on-primary
  "cal-text-semantic-info": "#00669d", // brand.primary
  "cal-text-semantic-attention": "#9a5200", // warning
  "cal-text-semantic-error": "#b53a0c", // accent.emergency
  "cal-text-info": "#00669d",
  "cal-text-success": "#1b7339", // success
  "cal-text-attention": "#9a5200", // warning
  "cal-text-error": "#b53a0c", // accent.emergency
  "cal-bg": "#ffffff", // surface.paper
  "cal-bg-emphasis": "#ffffff", // idle day cells stay paper (tint washes the grid blue)
  "cal-bg-subtle": "#ffffff", // same wash source as above
  "cal-bg-muted": "#fcf6ed", // surface.warm
  "cal-bg-inverted": "#12100e", // ink
  "cal-bg-attention": "#fdf0d6", // warning-surface
  "cal-bg-error": "#fdeae1", // accent.emergency-surface
  "cal-bg-semantic-info-subtle": "#d7edf9", // footer-muted
  "cal-bg-semantic-attention-subtle": "#fdf0d6", // warning-surface
  "cal-bg-semantic-error-subtle": "#fdeae1", // accent.emergency-surface
  "cal-border": "#d6cdbf", // hairline
  "cal-border-emphasis": "#00669d", // focus
  "cal-border-subtle": "#d6cdbf", // hairline
  "cal-border-muted": "#d9d1c5", // placeholder
  "cal-border-error": "#b53a0c", // accent.emergency
  "cal-border-semantic-error": "#b53a0c",
  "cal-border-semantic-attention-subtle": "#9a5200", // warning
  "cal-border-semantic-error-subtle": "#b53a0c",
  "cal-border-booker": "#7a7168", // field-border (matches the old iframe shell)
  "cal-border-booker-width": "1px",
  "radius": "10px", // radius.field
  "spacing": "4px", // space.2xs
};

type CalApi = ((...args: unknown[]) => void) & {
  ns: Record<string, CalApi>;
  q: unknown[];
  loaded?: boolean;
};
declare global {
  interface Window {
    Cal?: CalApi;
  }
}

/**
 * Installs Cal.com's bootstrap queue stub on window.Cal before embed.js loads.
 * embed.js throws `Cal is not defined` if window.Cal / window.Cal.q do not exist
 * when the script executes.
 */
function ensureCalBootstrap(onError: () => void): CalApi {
  if (!window.Cal) {
    const push = (api: { q: unknown[] }, args: unknown[]) => {
      api.q.push(args);
    };
    const cal = function (...args: unknown[]) {
      const api = window.Cal;
      if (!api) return;
      if (args[0] === "init") {
        const nsApi = Object.assign(
          function (...nsArgs: unknown[]) {
            push(nsApi, nsArgs);
          },
          { q: [] as unknown[], ns: {} as Record<string, CalApi> },
        ) as CalApi;
        const namespace = args[1];
        if (typeof namespace === "string") {
          api.ns[namespace] = api.ns[namespace] || nsApi;
          push(api.ns[namespace], args);
          push(api, ["initNamespace", namespace]);
        } else {
          push(api, args);
        }
        return;
      }
      push(api, args);
    } as CalApi;
    cal.ns = {};
    cal.q = [];
    cal.loaded = true;
    window.Cal = cal;
  }

  const existing = document.querySelector<HTMLScriptElement>(
    `script[src="${CAL_EMBED_SCRIPT}"]`,
  );
  if (existing) {
    existing.addEventListener("error", onError, { once: true });
  } else {
    const script = document.createElement("script");
    script.src = CAL_EMBED_SCRIPT;
    script.async = true;
    script.addEventListener("error", onError, { once: true });
    document.head.appendChild(script);
  }
  return window.Cal;
}

/**
 * Derives the embed calLink from the edge calUrl so name/email prefill survives. The edge hands
 * back `https://cal.com/<owner>/book?name=..&email=..` (withPrefill); the JS embed takes only
 * `owner/book` plus query, never a full URL. Host allowlist mirrors safeCalUrl: cal.com only.
 */
function calLinkFromUrl(calUrl: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(calUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") return null;
  if (parsed.hostname !== "cal.com" && parsed.hostname !== "app.cal.com") return null;
  const parts = parsed.pathname.split("/").filter(Boolean);
  if (parts.length < 2) return null;
  const [owner, event] = parts;
  if (!owner || !event || owner === "<owner-handle>") return null;
  return `${owner}/${event}${parsed.search}`;
}
const AUTOCOMPLETE: Partial<Record<VisibleField, string>> = {
  name: "name",
  email: "email",
  phone: "tel",
  zip: "postal-code",
};

const MAX_LENGTH: Partial<Record<VisibleField, number>> = {
  name: LIMITS.name,
  email: LIMITS.email,
  phone: LIMITS.phoneRaw,
  zip: 5,
  issue: LIMITS.issue,
};

/** Copy text with the shop number rendered as tap-to-call. */
function WithPhone({ text }: { text: string }) {
  const parts = text.split(PHONE.display);
  const out: ReactNode[] = [];
  parts.forEach((part, i) => {
    if (i > 0)
      out.push(
        <a key={`p${i}`} href={PHONE.href}>
          {PHONE.display}
        </a>,
      );
    out.push(part);
  });
  return <>{out}</>;
}

function visibleIssues(values: Values): Issues {
  const r = validateBooking(values);
  if (r.ok) return {};
  const out: Issues = {};
  for (const f of VISIBLE_FIELDS) if (r.issues[f]) out[f] = r.issues[f];
  return out;
}

function firstWord(name: string): string {
  return name.trim().split(/\s+/)[0] ?? "";
}

/**
 * Invisible, inert copy of the form with every field message showing. It shares the real form's grid
 * cell, so that cell is always as tall as the worst error state and messages never resize the section.
 * Same classes and element types as the real fields, so it wraps exactly like them at every width.
 */
function GhostForm() {
  return (
    <div className="booking-form booking-ghost" aria-hidden="true" inert>
      {VISIBLE_FIELDS.map((f) => (
        <div
          key={f}
          className={f === "unit_age" ? "booking-field booking-field--age" : "booking-field"}
        >
          {f === "unit_age" ? (
            <p className="booking-legend">{COPY.labels[f]}</p>
          ) : (
            <label>{COPY.labels[f]}</label>
          )}
          {f === "service" ? (
            <select tabIndex={-1}>
              <option />
            </select>
          ) : f === "unit_age" ? (
            <span className="booking-pills">
              {UNIT_AGES.map((age) => (
                <span key={age} className="booking-pill">
                  {age}
                </span>
              ))}
            </span>
          ) : f === "issue" ? (
            <textarea rows={5} tabIndex={-1} readOnly />
          ) : (
            <input type="text" tabIndex={-1} readOnly />
          )}
          <p className="booking-msg">
            {f === "unit_age" ? null : <WithPhone text={FIELD_MESSAGES[f]} />}
          </p>
        </div>
      ))}
      <span className="booking-submit">{COPY.submitting}</span>
    </div>
  );
}

function hiddenFields() {
  const q = new URLSearchParams(window.location.search);
  const utm = (k: string) => (q.get(k) ?? "").trim().slice(0, LIMITS.utm);
  const httpPage =
    window.location.protocol === "https:" ||
    window.location.protocol === "http:";
  return {
    utm_source: utm("utm_source"),
    utm_medium: utm("utm_medium"),
    utm_campaign: utm("utm_campaign"),
    // Origin + path only: the query is already split into utm_*, and may carry things we should not forward.
    page_url: httpPage
      ? `${window.location.origin}${window.location.pathname}`.slice(
          0,
          LIMITS.pageUrl,
        )
      : "",
  };
}

/**
 * Themed Cal inline embed. Loads embed.js once, then mounts `owner/book?prefill` from the edge
 * calUrl into its own namespaced container. On any failure (bad calUrl, script blocked, init
 * throws) it degrades to the plain calendar link — the visitor can still book.
 */
function CalEmbed({
  calUrl,
  title,
  fallbackLabel,
}: {
  calUrl: string;
  title: string;
  fallbackLabel: string;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const calLink = calLinkFromUrl(calUrl);

  useEffect(() => {
    if (!calLink || !hostRef.current) {
      console.warn("[CalEmbed] fallback: invalid calLink or missing host");
      setFailed(true);
      return;
    }
    let cancelled = false;
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    const fail = (reason: string) => {
      if (cancelled) return;
      console.warn(`[CalEmbed] fallback: ${reason}`);
      setFailed(true);
    };
    // Silent-failure net: embed.js can load (or Cal() can return) while the booking iframe never
    // appears — blocker extension, CSP, network stall. Poll briefly for an injected child; if none
    // shows, degrade to the direct link instead of an empty frame.
    const watch = () => {
      if (cancelled) return;
      const host = hostRef.current;
      if (!host) return;
      if (host.childElementCount > 0) return;
      const startedAt = Date.now();
      const tick = () => {
        if (cancelled) return;
        if (host.childElementCount > 0) return;
        if (Date.now() - startedAt >= 10000) {
          fail("mount-timeout");
          return;
        }
        watchdog = setTimeout(tick, 250);
      };
      watchdog = setTimeout(tick, 250);
    };
    try {
      const Cal = ensureCalBootstrap(() => fail("script-error"));
      Cal("init", "book", { origin: CAL_ORIGIN });
      Cal.ns.book("inline", {
        elementOrSelector: hostRef.current,
        config: { layout: "month_view", useSlotsViewOnSmallScreen: "true" },
        calLink,
      });
      Cal.ns.book("ui", {
        theme: "light",
        hideEventTypeDetails: false,
        layout: "month_view",
        cssVarsPerTheme: { light: CAL_THEME_VARS },
      });
      watch();
    } catch {
      fail("init-error");
    }
    return () => {
      cancelled = true;
      clearTimeout(watchdog);
    };
  }, [calLink]);

  return (
    <div className="booking-embed">
      <h3 className="booking-embed-head">{title}</h3>
      {!failed && calLink ? (
        <div
          ref={hostRef}
          className="booking-calendar"
          role="region"
          aria-label={title}
        />
      ) : (
        <p className="booking-embed-direct">
          Prefer to book directly?{" "}
          <a className="booking-embed-fallback" href={calUrl}>
            {fallbackLabel}
          </a>
        </p>
      )}
    </div>
  );
}

export default function BookingForm() {
  const id = useId();
  const [values, setValues] = useState<Values>(EMPTY);
  const [touched, setTouched] = useState<
    Partial<Record<VisibleField, boolean>>
  >({});
  const [submitIssues, setSubmitIssues] = useState<Issues>({});
  const [submitting, setSubmitting] = useState(false);
  const [shown, setShown] = useState<Shown | null>(null);

  const requestIdRef = useRef<string | null>(null);
  const mountedAtRef = useRef(0);
  const seqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const honeypotRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const fieldRefs = useRef<Partial<Record<VisibleField, Control | null>>>({});

  const done = shown !== null && shown.kind !== "failed";
  const liveIssues = visibleIssues(values);
  // Messages show after blur or a submit attempt; the ZIP message also shows once 5 characters are typed.
  const issueFor = (f: VisibleField): string | undefined =>
    touched[f] || submitIssues[f] || (f === "zip" && values.zip.length >= 5)
      ? liveIssues[f]
      : undefined;

  function update(field: VisibleField, value: string) {
    // D9: any input change means a new request on the next submit.
    requestIdRef.current = null;
    setValues((v) => ({ ...v, [field]: value }));
  }

  // Mount time for the D10 3 s rule; abort and supersede any in-flight submit on unmount.
  useEffect(() => {
    mountedAtRef.current = performance.now();
    return () => {
      seqRef.current += 1;
      abortRef.current?.abort();
    };
  }, []);

  // One document-level handler for every a[data-book] on the page.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (
        e.defaultPrevented ||
        e.button !== 0 ||
        e.metaKey ||
        e.ctrlKey ||
        e.shiftKey ||
        e.altKey
      )
        return;
      const link =
        e.target instanceof Element ? e.target.closest("a[data-book]") : null;
      if (!link) return;
      e.preventDefault();
      const reduce = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      document
        .getElementById(ANCHORS.book)
        ?.scrollIntoView({
          behavior: reduce ? "auto" : "smooth",
          block: "start",
        });
      const service = link.getAttribute("data-book-service");
      if (isService(service)) {
        requestIdRef.current = null;
        setValues((v) => ({ ...v, service }));
      }
      fieldRefs.current.name?.focus({ preventScroll: true });
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  // Move focus to the result so screen readers and keyboards land on it.
  useEffect(() => {
    if (shown) resultRef.current?.focus();
  }, [shown]);

  async function submit() {
    const issues = visibleIssues(values);
    if (Object.keys(issues).length > 0) {
      setSubmitIssues(issues);
      const first = VISIBLE_FIELDS.find((f) => issues[f]);
      if (first) fieldRefs.current[first]?.focus();
      return;
    }
    setSubmitIssues({});

    requestIdRef.current ??= crypto.randomUUID();
    const payload = {
      ...values,
      ...hiddenFields(),
      submitted_at: new Date().toISOString(),
      requestId: requestIdRef.current,
      fax_extension: honeypotRef.current?.value ?? "",
      elapsed_ms: Math.round(performance.now() - mountedAtRef.current),
    };
    const name = firstWord(values.name);

    const seq = ++seqRef.current;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const timer = window.setTimeout(() => ctrl.abort(), CLIENT_TIMEOUT_MS);
    setSubmitting(true);

    let outcome: ClientOutcome;
    try {
      const res = await fetch("/api/book", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: ctrl.signal,
      });
      let json: unknown = null;
      try {
        json = await res.json();
      } catch {
        json = null;
      }
      outcome = interpretBookReply(res.status, json);
    } catch {
      // Offline, /api/book unreachable or our own timeout. afterHours is only known from the edge.
      outcome = { kind: "failed", afterHours: false };
    } finally {
      window.clearTimeout(timer);
    }

    if (seq !== seqRef.current) return; // superseded or unmounted
    setSubmitting(false);
    if (outcome.kind === "invalid") {
      setSubmitIssues(outcome.issues);
      const first = VISIBLE_FIELDS.find((f) => outcome.issues[f]);
      if (first) fieldRefs.current[first]?.focus();
      return;
    }
    if (outcome.kind !== "failed") {
      setValues(EMPTY);
      setTouched({});
      requestIdRef.current = null;
    }
    setShown({ ...outcome, name });
  }

  function onSubmit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    // Never blocked by validation: submit() shows the inline messages and focuses the first bad field.
    if (!submitting) void submit();
  }

  function field(f: VisibleField, control: (props: ControlProps) => ReactNode) {
    const issue = issueFor(f);
    const msgId = `${id}-${f}-msg`;
    return (
      <div className="booking-field">
        <label htmlFor={`${id}-${f}`}>{COPY.labels[f]}</label>
        {control({
          id: `${id}-${f}`,
          name: f,
          value: values[f],
          required: true,
          ...(issue ? { "aria-invalid": true, "aria-describedby": msgId } : {}),
          ...(AUTOCOMPLETE[f] ? { autoComplete: AUTOCOMPLETE[f] } : {}),
          ...(MAX_LENGTH[f] ? { maxLength: MAX_LENGTH[f] } : {}),
          ref: (el) => {
            fieldRefs.current[f] = el;
          },
          onBlur: () => setTouched((t) => ({ ...t, [f]: true })),
          onChange: (e) => update(f, e.currentTarget.value),
        })}
        {issue && (
          <p id={msgId} className="booking-msg">
            <WithPhone text={issue} />
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="booking">
      {!done && (
        <div className="booking-stack">
          <form className="booking-form" noValidate onSubmit={onSubmit}>
            {field("name", (p) => (
              <input type="text" {...p} />
            ))}
            {field("email", (p) => (
              <input type="email" inputMode="email" {...p} />
            ))}
            {field("phone", (p) => (
              <input type="tel" inputMode="tel" placeholder="+1 512 555 0199" {...p} />
            ))}
            {field("zip", (p) => (
              <input type="text" inputMode="numeric" {...p} />
            ))}
            {field("service", (p) => (
              <select {...p}>
                <option value="" disabled hidden>
                  Select a service
                </option>
                {SERVICES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            ))}
            <div
              className="booking-field booking-field--age"
              role="group"
              aria-labelledby={`${id}-unit_age`}
            >
              <p id={`${id}-unit_age`} className="booking-legend">
                {COPY.labels.unit_age}
              </p>
              <span className="booking-pills">
                {UNIT_AGES.map((age) => (
                  <label key={age} className="booking-pill">
                    <input
                      type="radio"
                      name="unit_age"
                      value={age}
                      checked={values.unit_age === age}
                      onChange={() => update("unit_age", age)}
                    />
                    {age}
                  </label>
                ))}
              </span>
            </div>
            {field("issue", (p) => (
              <textarea rows={5} placeholder={COPY.placeholder} {...p} />
            ))}

            <div className="booking-hp" aria-hidden="true">
              <label htmlFor={`${id}-fax`}>Fax extension</label>
              <input
                id={`${id}-fax`}
                ref={honeypotRef}
                name="fax_extension"
                type="text"
                tabIndex={-1}
                autoComplete="off"
                aria-hidden="true"
                defaultValue=""
              />
            </div>

            <button
              type="submit"
              className="booking-submit"
              aria-disabled={submitting || undefined}
            >
              {submitting ? COPY.submitting : COPY.submit}
            </button>
          </form>
          <GhostForm />
        </div>
      )}

      <div
        ref={resultRef}
        className="booking-result"
        role="status"
        aria-live="polite"
        tabIndex={-1}
      >
        {shown?.kind === "booked" && (() => {
          const [leadLine, ...rest] = COPY.banners[shown.tier].split(" — ");
          const bodyLine = rest.join(" — ");
          return (
            <div
              className={
                shown.tier === "urgent"
                  ? "booking-box booking-box--priority"
                  : shown.tier === "hot"
                    ? "booking-box booking-box--hot"
                    : "booking-box booking-box--warm"
              }
            >
              <p className="booking-box-title">{leadLine}</p>
              {bodyLine && (
                <p>
                  <WithPhone text={bodyLine} />
                </p>
              )}
              {shown.tier !== "warm" && shown.afterHours && (
                <p className="booking-after-hours">
                  <WithPhone text={COPY.afterHours} />
                </p>
              )}
            </div>
          );
        })()}
        {shown?.kind === "out_of_area" && (
          <div className="booking-box booking-box--out-of-area">
            <p>
              <WithPhone text={COPY.outOfArea(shown.name)} />
            </p>
          </div>
        )}
        {shown?.kind === "received" && (
          <div className="booking-box booking-box--success">
            <p>
              <WithPhone text={COPY.received(shown.name)} />
            </p>
          </div>
        )}
        {shown?.kind === "failed" && (
          <div className="booking-box booking-box--warning">
            <p>
              <WithPhone text={COPY.failure} />
            </p>
            <button
              type="button"
              className="booking-call"
              disabled={submitting}
              onClick={() => void submit()}
            >
              {submitting ? COPY.submitting : COPY.retry}
            </button>
          </div>
        )}
      </div>

      {/* One embed for every booked tier: the /book calLink derived from the edge calUrl,
          already prefilled with name and email. The banner above it only changes dispatch copy.
          Falls back to the plain link when the embed script or calLink derivation fails. */}
      {shown?.kind === "booked" && (
        <CalEmbed calUrl={shown.calUrl} title={COPY.embedHead} fallbackLabel={COPY.embedFallback} />
      )}
    </div>
  );
}
