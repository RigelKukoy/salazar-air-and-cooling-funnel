// On-demand booking endpoint. All logic lives in lib/book-handler.ts (tested there);
// this file only wires runtime env secrets and the platform's fetch/clock/logger/waitUntil into it.
import type { APIRoute } from "astro";
import { BOOKING_SECRET, CAL_BOOK_URL, N8N_WEBHOOK_URL } from "astro:env/server";
import { handleBook } from "../../../lib/book-handler";

export const prerender = false;

export const POST: APIRoute = ({ request, locals }) => {
  // Astro 7 + @astrojs/cloudflare 14: locals.runtime.ctx was removed; the ExecutionContext is
  // locals.cfContext. Its waitUntil keeps the n8n POST alive after the visitor's reply is sent.
  const ctx = locals.cfContext;
  let recoveryWebhookUrl: string | undefined;
  try {
    if (N8N_WEBHOOK_URL) {
      recoveryWebhookUrl = new URL("/webhook/form-lead-recovery", N8N_WEBHOOK_URL).href;
    }
  } catch {
    recoveryWebhookUrl = undefined;
  }
  return handleBook(request, {
    webhookUrl: N8N_WEBHOOK_URL,
    recoveryWebhookUrl,
    secret: BOOKING_SECRET,
    calUrl: CAL_BOOK_URL,
    fetch: (input, init) => fetch(input, init),
    now: () => new Date(),
    log: (msg, data) => console.warn(msg, data ?? ""),
    waitUntil: (promise) => {
      // Local dev has no ExecutionContext; forward() already swallows its own errors.
      if (ctx?.waitUntil) ctx.waitUntil(promise);
      else void promise;
    },
  });
};

// Every other method gets the handler's 405 (with Allow: POST).
export const ALL: APIRoute = POST;
