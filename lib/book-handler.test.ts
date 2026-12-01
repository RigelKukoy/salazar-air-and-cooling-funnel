import { describe, expect, it, vi, type Mock } from "vitest";
import { handleBook, MAX_BODY_BYTES, type BookDeps } from "./book-handler";

const SECRET = "s3cret-booking-token-value";
const WEBHOOK = "https://n8n.salazar.example/webhook/book-abc123";
const CAL = "https://cal.com/acme-hvac/book";
// Mon 2026-07-20 10:00 CDT: open. Sun 2026-07-19 12:00 CDT: after hours.
const OPEN = new Date("2026-07-20T15:00:00Z");
const CLOSED = new Date("2026-07-19T17:00:00Z");

const payload = () => ({
  name: "Maria Lopez",
  email: "maria@example.com",
  phone: "(512) 555-0199",
  zip: "78745",
  service: "AC Repair & Emergency",
  unit_age: "10+ yrs",
  issue: "Bedroom split AC stopped cooling.",
  utm_source: "",
  utm_medium: "",
  utm_campaign: "",
  page_url: "https://salazar.example/",
  submitted_at: "2026-07-20T15:00:00.000Z",
  requestId: "3f2b8c1e-9d4a-4b7e-8f21-6a5c0d9e1b23",
  fax_extension: "",
  elapsed_ms: 12_000,
});

function req(body: unknown, init: { method?: string; contentType?: string; raw?: string } = {}) {
  const method = init.method ?? "POST";
  return new Request("https://salazar.example/api/book", {
    method,
    headers: { "Content-Type": init.contentType ?? "application/json" },
    ...(method === "GET" || method === "HEAD" ? {} : { body: init.raw ?? JSON.stringify(body) }),
  });
}

function make(over: Partial<BookDeps> = {}) {
  const log = vi.fn();
  const waits: Promise<unknown>[] = [];
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response("", { status: 200 }));
  const deps: BookDeps = {
    webhookUrl: WEBHOOK,
    secret: SECRET,
    calUrl: CAL,
    fetch: fetchMock as unknown as typeof fetch,
    now: () => OPEN,
    log,
    waitUntil: (promise) => {
      waits.push(promise);
    },
    ...over,
  };
  return { deps, log, waits, fetchMock };
}

async function call(request: Request, deps: BookDeps) {
  const res = await handleBook(request, deps);
  const text = await res.text();
  return { res, text, body: JSON.parse(text) as Record<string, unknown> };
}

function expectNoLeak(text: string, log: Mock) {
  expect(text).not.toContain(SECRET);
  expect(text).not.toContain(WEBHOOK);
  expect(text).not.toContain("n8n.salazar.example");
  const logged = JSON.stringify(log.mock.calls);
  expect(logged).not.toContain(SECRET);
  expect(logged).not.toContain(WEBHOOK);
  expect(logged).not.toContain("maria@example.com");
  expect(logged).not.toContain("5125550199");
}

describe("handleBook request gate", () => {
  it("405 for non-POST, nothing forwarded", async () => {
    const { deps, log, waits, fetchMock } = make();
    const { res, body, text } = await call(req(null, { method: "GET" }), deps);
    expect(res.status).toBe(405);
    expect(res.headers.get("Allow")).toBe("POST");
    expect(body).toEqual({ status: "bad_request", afterHours: false });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(waits).toHaveLength(0);
    expectNoLeak(text, log);
  });

  it("415 for non-JSON content type", async () => {
    const { deps, fetchMock } = make();
    const { res, body } = await call(req(payload(), { contentType: "text/plain" }), deps);
    expect(res.status).toBe(415);
    expect(body).toEqual({ status: "bad_request", afterHours: false });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("accepts application/json with a charset parameter", async () => {
    const { deps } = make();
    const { res } = await call(req(payload(), { contentType: "application/json; charset=utf-8" }), deps);
    expect(res.status).toBe(200);
  });

  it("413 above the body cap, nothing forwarded", async () => {
    const { deps, fetchMock } = make();
    const big = { ...payload(), issue: "x".repeat(MAX_BODY_BYTES) };
    const { res, body } = await call(req(big), deps);
    expect(res.status).toBe(413);
    expect(body).toEqual({ status: "bad_request", afterHours: false });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("400 for unparseable or non-object JSON", async () => {
    for (const raw of ["{nope", "[]", "null", '"x"', ""]) {
      const { deps, fetchMock } = make();
      const { res, body } = await call(req(null, { raw }), deps);
      expect(res.status, raw).toBe(400);
      expect(body).toEqual({ status: "bad_request", afterHours: false });
      expect(fetchMock).not.toHaveBeenCalled();
    }
  });

  it("422 with field issues, nothing forwarded", async () => {
    const { deps, fetchMock, waits } = make();
    const { res, body } = await call(req({ ...payload(), zip: "7864", email: 5 }), deps);
    expect(res.status).toBe(422);
    expect(body).toMatchObject({ status: "invalid", afterHours: false });
    expect(body.issues).toHaveProperty("zip");
    expect(body.issues).toHaveProperty("email");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(waits).toHaveLength(0);
  });
});

describe("handleBook bots", () => {
  it.each([
    ["honeypot", { fax_extension: "555" }],
    ["too fast", { elapsed_ms: 1200 }],
    ["no timing", { elapsed_ms: undefined }],
  ])("%s ⇒ fake success, never forwarded", async (_label, over) => {
    const { deps, fetchMock, waits } = make();
    const { res, body, text } = await call(req({ ...payload(), ...over }), deps);
    expect(res.status).toBe(200);
    expect(body).toEqual({ status: "bot_ignored", afterHours: false });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(waits).toHaveLength(0);
    expect(text).not.toContain("cal.com");
  });

  it("a bot with an invalid body still gets the fake success, not 422", async () => {
    const { deps, fetchMock } = make();
    const { res, body } = await call(req({ fax_extension: "x" }), deps);
    expect(res.status).toBe(200);
    expect(body).toEqual({ status: "bot_ignored", afterHours: false });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("handleBook territory gate", () => {
  it.each(["78701", "90210", "10001"])("out-of-area ZIP %s ⇒ out_of_area, no calendar, no n8n", async (zip) => {
    const { deps, fetchMock, waits } = make();
    const { res, body, text } = await call(req({ ...payload(), zip }), deps);
    expect(res.status).toBe(200);
    expect(body).toEqual({ status: "out_of_area", afterHours: false });
    expect(text).not.toContain("cal.com");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(waits).toHaveLength(0);
  });

  it("a malformed ZIP is still a field error, not a territory answer", async () => {
    const { deps } = make();
    const { res, body } = await call(req({ ...payload(), zip: "7874" }), deps);
    expect(res.status).toBe(422);
    expect(body).toMatchObject({ status: "invalid" });
  });
});

describe("handleBook config", () => {
  it.each([
    ["missing secret", { secret: undefined }],
    ["empty secret", { secret: "" }],
    ["missing webhook", { webhookUrl: undefined }],
    ["non-https webhook", { webhookUrl: "http://n8n.salazar.example/webhook" }],
    ["garbage webhook", { webhookUrl: "not a url" }],
    ["missing calUrl", { calUrl: undefined }],
    ["http calUrl", { calUrl: "http://cal.com/acme-hvac/book" }],
    ["off-host calUrl", { calUrl: "https://cal.com.evil.com/acme-hvac/book" }],
  ])("%s ⇒ 503 fail closed, nothing forwarded", async (_label, over) => {
    const { deps, log, fetchMock, waits } = make(over);
    const { res, body, text } = await call(req(payload()), deps);
    expect(res.status).toBe(503);
    expect(body).toEqual({ status: "unavailable", afterHours: false });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(waits).toHaveLength(0);
    expectNoLeak(text, log);
  });

  it("allows an http localhost webhook for local dev", async () => {
    const { deps, fetchMock } = make({ webhookUrl: "http://localhost:5678/webhook/book" });
    const { res } = await call(req(payload()), deps);
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});

describe("handleBook edge reply", () => {
  it("answers ok before n8n settles, then hands the POST to waitUntil", async () => {
    const gate = Promise.withResolvers<Response>();
    const fetchMock = vi.fn((_url: string, _init?: RequestInit) => gate.promise);
    const { deps, waits, log } = make({ fetch: fetchMock as unknown as typeof fetch });

    // No n8n reply yet: the visitor's answer must already be complete.
    const { res, body, text } = await call(req({ ...payload(), isAdmin: true }), deps);
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ status: "ok", bannerTier: "urgent", afterHours: false });
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(waits).toHaveLength(1);

    const cal = new URL(String(body.calUrl));
    expect(cal.hostname).toBe("cal.com");
    expect(cal.pathname).toBe("/acme-hvac/book");
    expect(cal.searchParams.get("name")).toBe("Maria Lopez");
    expect(cal.searchParams.get("email")).toBe("maria@example.com");
    expectNoLeak(text, log);

    // Release n8n: the background call carries the edge-computed afterHours and nothing extra.
    gate.resolve(new Response("", { status: 200 }));
    await waits[0];

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(WEBHOOK);
    expect(init?.method).toBe("POST");
    const headers = new Headers(init?.headers);
    expect(headers.get("X-Booking-Secret")).toBe(SECRET);
    expect(headers.get("Content-Type")).toBe("application/json");
    const sent = JSON.parse(String(init?.body)) as Record<string, unknown>;
    expect(sent).toMatchObject({
      requestId: payload().requestId,
      phone: "5125550199",
      zip: "78745",
      service: "AC Repair & Emergency",
      unit_age: "10+ yrs",
      issue: "Bedroom split AC stopped cooling.",
      afterHours: false,
    });
    expect(sent).not.toHaveProperty("message");
    expect(sent).not.toHaveProperty("isAdmin");
    expect(sent).not.toHaveProperty("fax_extension");
    expect(sent).not.toHaveProperty("elapsed_ms");
    expect(Object.keys(sent).sort()).toEqual(
      [
        "afterHours",
        "email",
        "issue",
        "name",
        "page_url",
        "phone",
        "requestId",
        "service",
        "submitted_at",
        "unit_age",
        "utm_campaign",
        "utm_medium",
        "utm_source",
        "zip",
      ].sort(),
    );
  });

  it.each([
    ["AC Repair & Emergency", "urgent"],
    ["New Unit Quote", "hot"],
    ["Maintenance & Cleaning", "warm"],
  ])("bannerTier for %s is %s, computed at the edge", async (service, tier) => {
    const { deps } = make();
    const { body } = await call(req({ ...payload(), service }), deps);
    expect(body).toMatchObject({ status: "ok", bannerTier: tier });
  });

  it("afterHours is true on the reply and in the forwarded body on a Sunday", async () => {
    const gate = Promise.withResolvers<Response>();
    const fetchMock = vi.fn((_url: string, _init?: RequestInit) => gate.promise);
    const { deps, waits } = make({ fetch: fetchMock as unknown as typeof fetch, now: () => CLOSED });
    const { body } = await call(req(payload()), deps);
    expect(body.afterHours).toBe(true);
    gate.resolve(new Response("", { status: 200 }));
    await waits[0];
    const sent = JSON.parse(String(fetchMock.mock.calls[0]![1]?.body)) as Record<string, unknown>;
    expect(sent.afterHours).toBe(true);
  });

  it("an n8n failure after the reply changes nothing for the visitor and logs the requestId only", async () => {
    const fetchMock = vi.fn(async () => {
      throw new TypeError(`fetch failed: ${WEBHOOK} ${SECRET}`);
    });
    const { deps, log, waits } = make({ fetch: fetchMock as unknown as typeof fetch });
    const { res, body, text } = await call(req(payload()), deps);
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ status: "ok", bannerTier: "urgent" });
    await waits[0];
    expect(log).toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).toContain(payload().requestId);
    expectNoLeak(text, log);
  });

  it("a non-2xx ack is logged, never surfaced", async () => {
    const fetchMock = vi.fn(async () => new Response("nope", { status: 500 }));
    const { deps, log, waits } = make({ fetch: fetchMock as unknown as typeof fetch });
    const { res, body } = await call(req(payload()), deps);
    expect(res.status).toBe(200);
    expect(body.status).toBe("ok");
    await waits[0];
    expect(JSON.stringify(log.mock.calls)).toContain('"status":500');
  });
});
