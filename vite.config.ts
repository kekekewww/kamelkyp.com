import { cloudflare } from "@cloudflare/vite-plugin";
import { reactRouter } from "@react-router/dev/vite";
import { defineConfig, type Plugin } from "vite";

// The AAC encoder carries a require() shim for Node. Left in, the bundler moves
// its own require helper into a chunk that every public page loads.
function browserOnlyEncoder(): Plugin {
  return {
    name: "browser-only-aac-encoder",
    apply: "build",
    transform(code, id) {
      if (!id.endsWith("/mediabunny-aac-encoder.mjs")) return;
      const shim = /var __require = [\s\S]*?\n\}\);\n/;
      if (!shim.test(code))
        this.error("The AAC encoder changed: check its require() shim.");
      return code.replace(shim, "var __require = () => ({});\n");
    },
  };
}

export default defineConfig(({ command }) => ({
  plugins: [
    browserOnlyEncoder(),
    cloudflare({
      configPath: "./wrangler.base.jsonc",
      config:
        command === "serve" ? { compatibility_date: "2026-06-30" } : undefined,
      viteEnvironment: { name: "ssr" },
    }),
    reactRouter(),
  ],
  // The dev server has no optimizeDeps entries to crawl, so client deps are
  // found on first import. zod (Studio editor forms) would otherwise be found
  // mid-session and force a full page reload (`optimized dependencies changed`)
  // that drops in-flight navigations on a cold cache. The converter's packages
  // are first imported when a lossless song is picked, so they are listed too.
  optimizeDeps: {
    include: ["zod", "mediabunny", "@mediabunny/aac-encoder"],
  },
  build: {
    // CSP is `font-src 'self'`: never inline small font subsets as data: URIs.
    assetsInlineLimit: (file: string) =>
      /\.(woff2?|ttf|otf)$/.test(file) ? false : undefined,
  },
}));
