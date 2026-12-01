import { parseSeo, type SeoFile } from "@studio/contracts";
import seoJson from "../brand/seo.json";

function loadSeo(): SeoFile | null {
  if (seoJson === null) return null;
  const parsed = parseSeo(JSON.stringify(seoJson));
  if (!parsed.ok) {
    throw new Error(`Invalid brand/seo.json:\n${parsed.issues.map((i) => `  ${i.path}: ${i.message}`).join("\n")}`);
  }
  return parsed.value;
}

export const seo: SeoFile | null = loadSeo();

export type HeadMeta = {
  title: string;
  description?: string;
  canonical?: string;
  robots: string;
  openGraph?: {
    type: "website";
    url: string;
    siteName: string;
    locale: string;
    title: string;
    description: string;
    image?: string;
  };
  twitter?: {
    card: "summary_large_image";
  };
};

export function buildHeadMeta(
  siteName: string,
  options: { title?: string; noindex?: boolean; pathname?: string } = {},
): HeadMeta {
  const noindex = options.noindex === true;
  if (!seo) {
    return {
      title: options.title ?? siteName,
      robots: "noindex, nofollow",
    };
  }
  const resolvedTitle = options.title ?? seo.title;
  return {
    title: resolvedTitle,
    description: seo.description,
    canonical: new URL(options.pathname ?? "/", seo.siteUrl).href,
    robots: noindex ? "noindex, nofollow" : "index, follow",
    openGraph: {
      type: "website",
      url: seo.siteUrl,
      siteName: seo.business.name,
      locale: seo.locale.replace(/-/g, "_"),
      title: resolvedTitle,
      description: seo.description,
      ...(seo.ogImage ? { image: new URL(seo.ogImage, seo.siteUrl).href } : {}),
    },
    twitter: { card: "summary_large_image" },
  };
}

export function localBusinessJsonLd(s: SeoFile): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": s.business.schemaType,
    name: s.business.name,
    url: s.siteUrl,
    telephone: s.business.telephone,
    ...(s.business.email ? { email: s.business.email } : {}),
    address: {
      "@type": "PostalAddress",
      ...s.business.address,
    },
    areaServed: s.business.areaServed,
    ...(s.business.openingHours ? { openingHours: s.business.openingHours } : {}),
    ...(s.business.priceRange ? { priceRange: s.business.priceRange } : {}),
    ...(s.business.sameAs ? { sameAs: s.business.sameAs } : {}),
    ...(s.ogImage ? { image: `${s.siteUrl}${s.ogImage}` } : {}),
  };
}

export function faqJsonLd(s: SeoFile): Record<string, unknown> | null {
  if (!s.faq || s.faq.length === 0) return null;
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: s.faq.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.answer,
      },
    })),
  };
}

export function serializeJson(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

export function serializeJsonLd(data: unknown): string {
  return serializeJson(data);
}

const AI_BOTS = ["GPTBot", "ClaudeBot", "Google-Extended", "PerplexityBot", "CCBot"];

export function buildRobotsTxt(s: SeoFile | null): string {
  if (!s) {
    return "User-Agent: *\nDisallow: /\n\n";
  }
  const lines = ["User-Agent: *", "Allow: /", "Disallow: /specimen", ""];
  if (s.aiCrawlers === "block") {
    for (const bot of AI_BOTS) {
      lines.push(`User-Agent: ${bot}`);
    }
    lines.push("Disallow: /", "");
  }
  lines.push(`Sitemap: ${s.siteUrl}/sitemap.xml`, "");
  return lines.join("\n");
}

export function buildSitemapXml(s: SeoFile | null): string {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ];
  if (s) {
    lines.push(
      "<url>",
      `<loc>${s.siteUrl}/</loc>`,
      "<changefreq>monthly</changefreq>",
      "<priority>1</priority>",
      "</url>",
    );
  }
  lines.push("</urlset>", "");
  return lines.join("\n");
}

export function buildLlmsTxt(s: SeoFile | null): string | null {
  if (!s) return null;
  const contactLines = [
    `- Telephone: ${s.business.telephone}`,
    ...(s.business.email ? [`- Email: ${s.business.email}`] : []),
    `- Location: ${s.business.address.addressLocality}, ${s.business.address.addressRegion}`,
  ];
  const lines = [
    `# ${s.business.name}`,
    "",
    `> ${s.description}`,
    "",
    "## Services",
    "",
    `- Primary focus: ${s.primaryKeyword}`,
    `- Areas served: ${s.business.areaServed.join(", ")}`,
    "",
    "## Contact",
    "",
    ...contactLines,
    "",
    "## Pages",
    "",
    `- [Home](${s.siteUrl}/)`,
    "",
  ];
  return lines.join("\n");
}
