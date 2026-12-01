import type { APIRoute, GetStaticPaths } from "astro";
import { buildLlmsTxt, seo } from "../../lib/seo";

export const prerender = true;

export const getStaticPaths: GetStaticPaths = () => {
  const body = buildLlmsTxt(seo);
  if (body === null) return [];
  return [{ params: { file: "llms" }, props: { body } }];
};

export const GET: APIRoute = ({ props }) => {
  return new Response(String(props.body), {
    status: 200,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
};
