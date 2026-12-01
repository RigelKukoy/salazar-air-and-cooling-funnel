import { defineConfig, envField, fontProviders } from "astro/config";
import cloudflare from "@astrojs/cloudflare";
import react from "@astrojs/react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  srcDir: "./app",
  output: "static",
  server: { port: 3000 },
  session: false,
  // astro:env schema. All three booking values are optional at build so a missing secret fails
  // closed at request time (/api/book answers 503) instead of breaking the static build. See n8n-contract.md.
  env: {
    schema: {
      N8N_WEBHOOK_URL: envField.string({ context: "server", access: "secret", optional: true }),
      BOOKING_SECRET: envField.string({ context: "server", access: "secret", optional: true }),
      // The single Cal.com /book event. Parameterized owner handle — never a literal in this repo.
      CAL_BOOK_URL: envField.string({ context: "server", access: "secret", optional: true }),
    },
  },
  integrations: [react()],
  // Self-hosted at build time: the two third-party stylesheets were render-blocking. `<Font />` in
  // app/layouts/Base.astro emits the @font-face rules and preload links from these entries.
  fonts: [
    {
      provider: fontProviders.fontshare(),
      name: "Switzer",
      cssVariable: "--font-switzer",
      weights: [300, 400, 500, 600],
      styles: ["normal"],
      fallbacks: ["system-ui", "sans-serif"],
    },
    {
      provider: fontProviders.google(),
      name: "Fragment Mono",
      cssVariable: "--font-fragment-mono",
      weights: [400],
      styles: ["normal"],
      fallbacks: ["ui-monospace", "monospace"],
    },
  ],
  adapter: cloudflare({ imageService: "compile" }),
  vite: {
    plugins: [tailwindcss()],
  },
});
