import type { LoaderFunctionArgs } from "react-router";
import { cloudflareContext } from "../lib/cloudflare/context";
import { listSitemapEntries } from "../lib/cms/public/sitemap.server";
import { listPublishedTerms } from "../lib/content/public-content.server";
import { siteOrigin } from "../lib/seo/origin.server";
import { buildSitemapXml, type SitemapEntry } from "../lib/seo/sitemap";

/**
 * GET /sitemap.xml (WP4 §4.9): published, listed public pages on the
 * configured origin. Previews serve it too (robots.txt and X-Robots-Tag keep
 * them out of search). A failed D1 read is a 503, never a partial sitemap;
 * success sets no Cache-Control (R9).
 */
export async function loader({ request, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  let entries: SitemapEntry[];
  try {
    entries = await listSitemapEntries(env.DB);
    if (context.get(cloudflareContext).deck) {
      entries = entries.filter(
        (e) => !e.path || /^\/(mixing|song-transition)\//.test(e.path),
      );
      entries.push({
        path: "/software",
        locales: ["zh", "en"],
        lastModified: null,
      });
      for (const kind of ["terms", "privacy"] as const) {
        const locales: ("zh" | "en")[] = [];
        for (const lang of ["zh", "en"] as const)
          if ((await listPublishedTerms(env.DB, lang, kind)).length)
            locales.push(lang);
        if (locales.length)
          entries.push({ path: "/" + kind, locales, lastModified: null });
      }
    }
  } catch {
    console.warn("sitemap_unavailable");
    return new Response("Sitemap temporarily unavailable.\n", {
      status: 503,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Retry-After": "3600",
      },
    });
  }
  return new Response(
    buildSitemapXml(
      entries,
      siteOrigin(env, request.url),
      context.get(cloudflareContext).deck ? "zh" : undefined,
    ),
    {
      headers: { "Content-Type": "application/xml; charset=utf-8" },
    },
  );
}
