import { describe, expect, it } from "vitest";
import { UNIT_AGES, ZIP_MESSAGE } from "./business";
import {
  bannerTierFor,
  interpretBookReply,
  isAfterHours,
  isBot,
  isClosedAt,
  LIMITS,
  normalizePhone,
  safeCalUrl,
  validateBooking,
  withPrefill,
} from "./booking";

const valid = () => ({
  name: "Maria Lopez",
  email: "maria@example.com",
  phone: "(512) 555-0199",
  zip: "78745",
  service: "AC Repair & Emergency",
  unit_age: "10+ yrs",
  issue: "Bedroom split AC stopped cooling.",
  utm_source: "google",
  utm_medium: "cpc",
  utm_campaign: "summer",
  page_url: "https://salazar.example/",
  submitted_at: "2026-07-14T15:04:05.123Z",
  requestId: "3f2b8c1e-9d4a-4b7e-8f21-6a5c0d9e1b23",
});

function issuesFor(input: unknown) {
  const r = validateBooking(input);
  return r.ok ? {} : r.issues;
}

describe("normalizePhone", () => {
  it.each([
    ["5125550199", "5125550199"],
    ["512-555-0199", "5125550199"],
    ["(512) 555-0199", "5125550199"],
    ["+1 (512) 555-0199", "+15125550199"],
    ["1 512 555 0199", "15125550199"],
    ["+63 917 123 4567", "+639171234567"],
    ["+639171234567", "+639171234567"],
    ["5550199", "5550199"],
    ["+123456789012345", "+123456789012345"],
  ])("accepts %s", (input, expected) => expect(normalizePhone(input)).toBe(expected));

  it("rejects anything outside 7–15 digits", () => {
    for (const bad of ["", "555019", "1234567890123456", "+1234567890123456", "5550199" + "0".repeat(15)]) {
      expect(normalizePhone(bad)).toBeNull();
    }
  });

  it("rejects a misplaced +, letters and an over-long raw string", () => {
    for (const bad of ["+", "++15125550199", "1+5125550199", "512-555-01a9", "call me", "1".repeat(LIMITS.phoneRaw + 1)]) {
      expect(normalizePhone(bad)).toBeNull();
    }
    // 30 raw characters is still inside the cap once formatting is the only bulk.
    expect(normalizePhone("+1 (512) 555-0199          ")).toBe("+15125550199");
  });

  it("rejects non-strings", () => {
    for (const bad of [null, undefined, 15125550199, ["5125550199"], { phone: "5125550199" }]) {
      expect(normalizePhone(bad)).toBeNull();
    }
  });
});

describe("validateBooking", () => {
  it("accepts a valid request and normalises it", () => {
    const r = validateBooking({ ...valid(), name: "  Maria Lopez  ", phone: "+1 512.555.0199" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.name).toBe("Maria Lopez");
    expect(r.value.phone).toBe("+15125550199");
    expect(r.value.service).toBe("AC Repair & Emergency");
    expect(r.value.unit_age).toBe("10+ yrs");
  });

  it("drops extra fields from the validated value", () => {
    const r = validateBooking({ ...valid(), isAdmin: true, fax_extension: "", __proto__x: 1 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(Object.keys(r.value).sort()).toEqual(Object.keys(valid()).sort());
  });

  it("never trusts a visitor-supplied afterHours; the edge computes it", () => {
    const r = validateBooking({ ...valid(), afterHours: false });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value).not.toHaveProperty("afterHours");
  });

  it.each([null, undefined, "x", 42, [], [valid()]])("rejects non-object body %j", (body) => {
    expect(validateBooking(body).ok).toBe(false);
  });

  it.each(Object.keys(valid()))("rejects a non-string %s", (key) => {
    for (const bad of [123, null, undefined, ["x"], { a: 1 }, true]) {
      expect(issuesFor({ ...valid(), [key]: bad })).toHaveProperty(key);
    }
  });

  it("bounds name length 1..100 after trim", () => {
    expect(issuesFor({ ...valid(), name: "a".repeat(LIMITS.name) })).not.toHaveProperty("name");
    expect(issuesFor({ ...valid(), name: "a".repeat(LIMITS.name + 1) })).toHaveProperty("name");
    expect(issuesFor({ ...valid(), name: "   " })).toHaveProperty("name");
  });

  it("checks email pattern and the 254 cap", () => {
    const local = "a".repeat(64);
    const domain = `${"b".repeat(254 - 64 - 1 - 4)}.com`;
    expect(`${local}@${domain}`.length).toBe(254);
    expect(issuesFor({ ...valid(), email: `${local}@${domain}` })).not.toHaveProperty("email");
    expect(issuesFor({ ...valid(), email: `${local}a@${domain}` })).toHaveProperty("email");
    for (const bad of ["", "maria", "maria@", "@example.com", "maria@example", "ma ria@example.com", "a@b@c.com"]) {
      expect(issuesFor({ ...valid(), email: bad })).toHaveProperty("email");
    }
  });

  it("checks ZIP shape only; South Austin territory is the edge gate", () => {
    for (const ok of ["78704", "78744", "78745", "78748", "78749", "78701", "90210", " 78745 "]) {
      expect(issuesFor({ ...valid(), zip: ok })).not.toHaveProperty("zip");
    }
    for (const bad of ["7874", "787455", "abcde", "", "78745-1234"]) {
      expect(issuesFor({ ...valid(), zip: bad }).zip).toBe(ZIP_MESSAGE);
    }
  });

  it("allowlists the service exactly", () => {
    for (const ok of ["AC Repair & Emergency", "Maintenance & Cleaning", "New Unit Quote"]) {
      expect(issuesFor({ ...valid(), service: ok })).not.toHaveProperty("service");
    }
    for (const bad of ["Emergency Repair", "emergency repair", "Heating", "", "AC Repair & Emergency "]) {
      expect(issuesFor({ ...valid(), service: bad })).toHaveProperty("service");
    }
  });

  it("allowlists the unit age exactly, en dash included", () => {
    for (const ok of UNIT_AGES) expect(issuesFor({ ...valid(), unit_age: ok })).not.toHaveProperty("unit_age");
    for (const bad of ["5-10 yrs", "under 5 yrs", "10+", "", "Not sure "]) {
      expect(issuesFor({ ...valid(), unit_age: bad })).toHaveProperty("unit_age");
    }
  });

  it("bounds the issue 1..1000", () => {
    expect(issuesFor({ ...valid(), issue: "x".repeat(LIMITS.issue) })).not.toHaveProperty("issue");
    expect(issuesFor({ ...valid(), issue: "x".repeat(LIMITS.issue + 1) })).toHaveProperty("issue");
    expect(issuesFor({ ...valid(), issue: " \n " })).toHaveProperty("issue");
  });

  it("rejects the retired message field instead of forwarding it", () => {
    const legacy: Record<string, unknown> = { ...valid(), message: "old payload" };
    delete legacy.issue;
    expect(issuesFor(legacy)).toHaveProperty("issue");
    expect(issuesFor({ ...valid(), message: "old payload" })).not.toHaveProperty("message");
  });

  it("allows empty utm_* and caps them at 200", () => {
    for (const k of ["utm_source", "utm_medium", "utm_campaign"]) {
      expect(issuesFor({ ...valid(), [k]: "" })).not.toHaveProperty(k);
      expect(issuesFor({ ...valid(), [k]: "u".repeat(LIMITS.utm) })).not.toHaveProperty(k);
      expect(issuesFor({ ...valid(), [k]: "u".repeat(LIMITS.utm + 1) })).toHaveProperty(k);
    }
  });

  it("accepts an empty or http(s) page_url up to 2000", () => {
    expect(issuesFor({ ...valid(), page_url: "" })).not.toHaveProperty("page_url");
    expect(issuesFor({ ...valid(), page_url: "http://localhost:3000/" })).not.toHaveProperty("page_url");
    const long = `https://salazar.example/${"p".repeat(LIMITS.pageUrl)}`;
    expect(issuesFor({ ...valid(), page_url: long })).toHaveProperty("page_url");
    for (const bad of ["javascript:alert(1)", "not a url", "ftp://salazar.example/"]) {
      expect(issuesFor({ ...valid(), page_url: bad })).toHaveProperty("page_url");
    }
  });

  it("requires submitted_at as a UTC ISO instant", () => {
    expect(issuesFor({ ...valid(), submitted_at: "2026-07-14T15:04:05Z" })).not.toHaveProperty("submitted_at");
    for (const bad of ["2026-07-14", "2026-07-14T15:04:05+02:00", "2026-02-30T10:00:00.000Z", "yesterday", ""]) {
      expect(issuesFor({ ...valid(), submitted_at: bad })).toHaveProperty("submitted_at");
    }
  });

  it("requires requestId to be a UUID v4", () => {
    for (const bad of ["", "abc", "3f2b8c1e-9d4a-1b7e-8f21-6a5c0d9e1b23", "3f2b8c1e9d4a4b7e8f216a5c0d9e1b23"]) {
      expect(issuesFor({ ...valid(), requestId: bad })).toHaveProperty("requestId");
    }
  });
});

describe("isBot", () => {
  it("flags a filled honeypot or a submit under 3 s", () => {
    expect(isBot({ fax_extension: "", elapsed_ms: 3000 })).toBe(false);
    expect(isBot({ fax_extension: "123", elapsed_ms: 60_000 })).toBe(true);
    expect(isBot({ fax_extension: "", elapsed_ms: 2999 })).toBe(true);
  });
  it("fails closed on missing or malformed timing", () => {
    expect(isBot({ fax_extension: "" })).toBe(true);
    expect(isBot({ fax_extension: "", elapsed_ms: "5000" })).toBe(true);
    expect(isBot({ fax_extension: "", elapsed_ms: Number.NaN })).toBe(true);
    expect(isBot({ fax_extension: 0, elapsed_ms: 5000 })).toBe(true);
  });
});

describe("safeCalUrl", () => {
  it("accepts https on cal.com and app.cal.com", () => {
    expect(safeCalUrl("https://cal.com/acme-hvac/book")).toBe("https://cal.com/acme-hvac/book");
    expect(safeCalUrl("https://app.cal.com/acme-hvac")).toBe("https://app.cal.com/acme-hvac");
  });

  it.each([
    "http://cal.com/acme-hvac",
    "https://cal.com.evil.com/x",
    "https://evilcal.com/x",
    "javascript:alert(1)",
    "https://cal.com@evil.com/x",
    "https://user:pw@cal.com/x",
    "https://cal.com:8443/x",
    "https://www.cal.com/x",
    "//cal.com/x",
    "not a url",
    "",
  ])("rejects %s", (calUrl) => expect(safeCalUrl(calUrl)).toBeNull());

  it("caps the URL and rejects non-strings", () => {
    expect(safeCalUrl(`https://cal.com/${"x".repeat(LIMITS.calUrl)}`)).toBeNull();
    for (const bad of [null, undefined, 42, ["https://cal.com/x"]]) expect(safeCalUrl(bad)).toBeNull();
  });
});

describe("bannerTierFor", () => {
  it("maps the service dropdown to the visitor banner, at the edge", () => {
    expect(bannerTierFor("AC Repair & Emergency")).toBe("urgent");
    expect(bannerTierFor("New Unit Quote")).toBe("hot");
    expect(bannerTierFor("Maintenance & Cleaning")).toBe("warm");
  });
});

describe("withPrefill", () => {
  it("sets name and email as encoded query params, keeping existing ones", () => {
    const out = new URL(withPrefill("https://cal.com/acme-hvac?duration=30&name=old", "Ana & José", "a+b@x.com"));
    expect(out.searchParams.get("name")).toBe("Ana & José");
    expect(out.searchParams.get("email")).toBe("a+b@x.com");
    expect(out.searchParams.get("duration")).toBe("30");
    expect(out.searchParams.getAll("name")).toHaveLength(1);
    expect(out.search).not.toContain("& J");
  });
});

describe("isAfterHours (America/Chicago)", () => {
  // July: CDT (UTC-5). January: CST (UTC-6).
  it.each([
    ["Sat 18:59 CDT", "2026-07-18T23:59:00Z", false],
    ["Sat 19:00 CDT", "2026-07-19T00:00:00Z", true],
    ["Sun 12:00 CDT", "2026-07-19T17:00:00Z", true],
    ["Mon 06:59 CDT", "2026-07-20T11:59:00Z", true],
    ["Mon 07:00 CDT", "2026-07-20T12:00:00Z", false],
    ["Mon 07:00 CST", "2026-01-19T13:00:00Z", false],
    ["Mon 06:59 CST", "2026-01-19T12:59:00Z", true],
    ["Tue 00:30 CST (midnight hour)", "2026-01-20T06:30:00Z", true],
    ["Sun 08:00 after spring-forward", "2026-03-08T13:00:00Z", true],
    ["Mon 07:00 day after spring-forward", "2026-03-09T12:00:00Z", false],
  ])("%s", (_label, iso, expected) => expect(isAfterHours(new Date(iso))).toBe(expected));
});

describe("isClosedAt", () => {
  it("fails closed on odd parts; an engine's midnight hour 24 is closed", () => {
    // 24 and 0 both fall outside 07–19, so the 24 → 0 normalisation is defensive, not observable here.
    expect(isClosedAt("Mon", 24)).toBe(true);
    expect(isClosedAt("Mon", 7)).toBe(false);
    expect(isClosedAt("Sun", 10)).toBe(true);
    expect(isClosedAt("", 10)).toBe(true);
    expect(isClosedAt("Mon", Number.NaN)).toBe(true);
  });
});

describe("interpretBookReply (client guardrail on the edge envelope)", () => {
  const ok = (over: Record<string, unknown> = {}) => ({
    status: "ok",
    bannerTier: "urgent",
    afterHours: true,
    calUrl: "https://cal.com/acme-hvac/book?name=Ana&email=a%40b.co",
    ...over,
  });

  it("booked only when the tier and calUrl pass the guardrail again", () => {
    expect(interpretBookReply(200, ok())).toEqual({
      kind: "booked",
      tier: "urgent",
      calUrl: "https://cal.com/acme-hvac/book?name=Ana&email=a%40b.co",
      afterHours: true,
    });
    expect(interpretBookReply(200, ok({ bannerTier: "warm" }))).toMatchObject({ kind: "booked", tier: "warm" });
  });

  it("an ok with a bad tier or calUrl degrades to failed, never to a received-with-link", () => {
    expect(interpretBookReply(200, ok({ bannerTier: "cold" }))).toEqual({ kind: "failed", afterHours: true });
    expect(interpretBookReply(200, ok({ bannerTier: undefined }))).toEqual({ kind: "failed", afterHours: true });
    expect(interpretBookReply(200, ok({ calUrl: "https://cal.com.evil.com/s" }))).toEqual({ kind: "failed", afterHours: true });
    expect(interpretBookReply(200, ok({ calUrl: "javascript:alert(1)" }))).toEqual({ kind: "failed", afterHours: true });
    expect(interpretBookReply(200, ok({ calUrl: undefined }))).toEqual({ kind: "failed", afterHours: true });
  });

  it("out_of_area and bot_ignored keep their own boxes", () => {
    expect(interpretBookReply(200, { status: "out_of_area", afterHours: true })).toEqual({ kind: "out_of_area", afterHours: true });
    expect(interpretBookReply(200, { status: "out_of_area" })).toEqual({ kind: "out_of_area", afterHours: false });
    expect(interpretBookReply(200, { status: "bot_ignored", afterHours: false })).toEqual({ kind: "received", afterHours: false });
    expect(interpretBookReply(200, { status: "bot_ignored", afterHours: "true" })).toEqual({ kind: "received", afterHours: false });
  });

  it("legacy and unknown shapes are failed, not received", () => {
    expect(interpretBookReply(200, { ok: true, kind: "booked", lead: "hot", calUrl: "https://cal.com/x" })).toEqual({
      kind: "failed",
      afterHours: false,
    });
    expect(interpretBookReply(200, { lead: "hot", calUrl: "https://cal.com/acme-hvac/book" })).toEqual({
      kind: "failed",
      afterHours: false,
    });
    expect(interpretBookReply(200, { status: "ok", lead: "hot", calUrl: "https://cal.com/acme-hvac/book" })).toEqual({
      kind: "failed",
      afterHours: false,
    });
    expect(interpretBookReply(200, null)).toEqual({ kind: "failed", afterHours: false });
    expect(interpretBookReply(200, "ok")).toEqual({ kind: "failed", afterHours: false });
  });

  it("failed on 5xx, carrying a boolean afterHours only", () => {
    expect(interpretBookReply(502, { status: "unavailable", afterHours: true })).toEqual({ kind: "failed", afterHours: true });
    expect(interpretBookReply(503, { afterHours: "true" })).toEqual({ kind: "failed", afterHours: false });
  });

  it("422 maps visible-field issues to local messages; hidden-only issues are a failure", () => {
    expect(
      interpretBookReply(422, { status: "invalid", issues: { zip: "<b>server text</b>", unit_age: "x" }, afterHours: false }),
    ).toEqual({
      kind: "invalid",
      issues: { zip: ZIP_MESSAGE, unit_age: "Choose your unit's age." },
    });
    expect(interpretBookReply(422, { status: "invalid", issues: { requestId: "x" } })).toEqual({ kind: "failed", afterHours: false });
  });
});
