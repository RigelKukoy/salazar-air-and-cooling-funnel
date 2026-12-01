import { buildRobotsTxt, seo } from "../../lib/seo";

export const prerender = true;

export function GET(): Response {
  return new Response(buildRobotsTxt(seo), {
    status: 200,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
