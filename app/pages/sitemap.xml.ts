import { buildSitemapXml, seo } from "../../lib/seo";

export const prerender = true;

export function GET(): Response {
  return new Response(buildSitemapXml(seo), {
    status: 200,
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
}
