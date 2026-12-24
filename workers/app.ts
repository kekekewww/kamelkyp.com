import { createRequestHandler } from "react-router";
import { deleteOrphanAttempts } from "../app/lib/cases/retention.server";
import { createCloudflareContextProvider } from "../app/lib/cloudflare/context";
import { rebuildAllUsages } from "../app/lib/cms/db/usage.server";
import { cleanupPendingUploads } from "../app/lib/cms/media/cleanup.server";
import { deckEnabled, destination } from "../app/lib/deck/gate.server";
import type { Env } from "../app/lib/env.server";
import { refreshFxRate } from "../app/lib/pricing/fx-repository.server";
import { createCspNonce } from "../app/lib/security/csp-nonce.server";
import {
  buildSecurityHeaders,
  requiresNoStore,
  securitySurface,
} from "../app/lib/security/headers.server";
import {
  publicErrorResponse,
  safeErrorLog,
} from "../app/lib/security/safe-error";
import {
  deploymentMode,
  isIndexableRequest,
} from "../app/lib/seo/origin.server";
import { canonicalPath } from "../app/lib/seo/urls";

const requestHandler = createRequestHandler(
  async () => {
    const build = await import("virtual:react-router/server-build");

    if ("entry" in build) {
      return build;
    }

    const defaultBuild = build.default;
    return typeof defaultBuild === "function" ? defaultBuild() : defaultBuild;
  },
  import.meta.env.MODE,
);

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const nonce = createCspNonce();
    const requestId = request.headers.get("cf-ray") ?? crypto.randomUUID();
    let response: Response;
    const path = canonicalPath(url.pathname);
    const deck =
      (path === "/" ||
        /^\/(zh|en)(\/|\.|$)/.test(path) ||
        path === "/sitemap.xml") &&
      !/^\/(zh|en)\/commission\/success/.test(path) &&
      (await deckEnabled(env).catch(() => false));
    const to = deck ? destination(path) : null;

    try {
      response =
        to && !path.endsWith(".data")
          ? // Permanent for search engines; the no-store below keeps browsers
            // from remembering it, so switching the redesign off still works.
            new Response(null, { status: 301, headers: { Location: to } })
          : await requestHandler(
              request,
              createCloudflareContextProvider(
                env,
                ctx,
                { nonce, requestId },
                deck,
              ),
            );
    } catch {
      safeErrorLog({
        code: "request_failed",
        requestId,
        route: url.pathname,
      });
      response = publicErrorResponse({
        status: 500,
        code: "request_failed",
        locale: url.pathname.startsWith("/en") ? "en" : "zh",
        requestId,
      });
    }

    const headers = new Headers(response.headers);
    for (const [name, value] of buildSecurityHeaders({
      nonce,
      mode: deploymentMode(env),
      surface: securitySurface(url.pathname),
      indexable: isIndexableRequest(env, url),
    })) {
      headers.set(name, value);
    }
    headers.set("X-Request-ID", requestId);
    if (deck || requiresNoStore(url.pathname, response.status)) {
      headers.set("Cache-Control", "no-store");
    }

    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  },
  scheduled(_controller, env, ctx) {
    const now = new Date();
    ctx.waitUntil(
      Promise.all([
        refreshFxRate(env.DB, env.FX_API_URL, fetch),
        deleteOrphanAttempts(env.DB, now.toISOString()),
        // Content Studio: expire abandoned uploads, heal the usage index.
        cleanupPendingUploads(env.DB, env.MEDIA, now),
        rebuildAllUsages(env.DB),
      ]),
    );
  },
} satisfies ExportedHandler<Env>;
