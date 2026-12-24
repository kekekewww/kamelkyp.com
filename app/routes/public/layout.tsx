import {
  type LoaderFunctionArgs,
  type MetaFunction,
  Outlet,
  redirect,
  useLoaderData,
} from "react-router";
import { DeckPage } from "../../components/deck/page";
import { homeDescription } from "../../components/deck/search-copy";
import { PublicShell } from "../../components/layout/public-shell";
import { cloudflareContext } from "../../lib/cloudflare/context";
import { MediaConfigProvider } from "../../lib/cms/media/media-config-context";
import { publicMeta } from "../../lib/cms/public/meta";
import {
  fallbackSiteContext,
  getPublicSiteContext,
} from "../../lib/cms/public/site.server";
import type { PublicSiteContext } from "../../lib/cms/public/view-models";
import { destination } from "../../lib/deck/gate.server";
import { type DeckData, loadPublicDeck } from "../../lib/deck/public.server";
import { isLocale, type Locale } from "../../lib/i18n/locale";
import { siteOrigin } from "../../lib/seo/origin.server";
import type { PublicSeoContext } from "../../lib/seo/urls";
import { canonicalPath } from "../../lib/seo/urls";
import { commissionServicePath } from "../../lib/services/catalog";
import { isServiceId } from "../../lib/services/service-id";

export interface PublicOutletContext {
  locale: Locale;
}

/** Default head for pages without their own meta (home uses `siteTitle`). */
export const meta: MetaFunction<typeof loader> = ({ loaderData, location }) =>
  loaderData?.site
    ? publicMeta({
        site: loaderData.site,
        // Only the new home page: other pages without a head keep theirs.
        description:
          loaderData.deck && /^\/(zh|en)\/?$/i.test(location.pathname)
            ? homeDescription(loaderData.deck)
            : null,
        seo: loaderData.seo
          ? { ...loaderData.seo, pathname: location.pathname }
          : null,
      })
    : [];

/**
 * Site context for every public page (content-architecture §3.6): brand, site
 * settings, navigation, footer groups, social links and media config, read
 * from the Content Studio tables. Child routes read it with `usePublicSite()`
 * and `siteFromMatches()` (meta). A missing context (unit tests) or a failed
 * read falls back to the settings defaults so a public page never renders
 * broken.
 */
export async function loader({
  params,
  context,
  request,
}: LoaderFunctionArgs): Promise<{
  locale: Locale;
  site: PublicSiteContext;
  seo: PublicSeoContext | null;
  deck?: DeckData;
}> {
  if (!params.lang || !isLocale(params.lang)) {
    throw new Response("Not Found", { status: 404 });
  }

  const locale = params.lang;
  const provider = context as typeof context | undefined;
  if (!provider) {
    return { locale, site: fallbackSiteContext(null, locale), seo: null };
  }

  const { env, deck } = provider.get(cloudflareContext);
  // From env and the request only, so a failed D1 read keeps canonicals.
  const seo = { origin: siteOrigin(env, request.url) };
  if (deck) {
    const path = canonicalPath(new URL(request.url).pathname);
    const to = destination(path);
    if (to) throw redirect(to);
    const data = await loadPublicDeck(
      env.DB,
      locale,
      env,
      /^\/(zh|en)\/?$/.test(path),
    );
    if (!data) throw new Response(null, { status: 503 });
    if (
      /^\/(en|zh)\/(mixing|song-transition)\//.test(path) &&
      !data.services.some(
        (s) =>
          s.commissionServiceId &&
          isServiceId(s.commissionServiceId) &&
          commissionServicePath(s.commissionServiceId) === path.slice(3),
      )
    )
      throw new Response(null, { status: 404 });
    const old = await getPublicSiteContext(env.DB, env, locale).catch(
      () => null,
    );
    const site = fallbackSiteContext(null, locale);
    site.brand.brandName = "Kamel";
    site.site.siteTitle =
      locale === "en"
        ? "Kamel | Mixing and song transitions"
        : "Kamel｜混音與歌曲銜接";
    site.site.defaultSocialImage = old?.site.defaultSocialImage ?? null;
    site.site.ogImage = old?.site.ogImage ?? null;
    if (!site.site.ogImage && !site.site.defaultSocialImage) {
      const slug = path.toLowerCase().split("/").filter(Boolean).at(-1) ?? "";
      const card = ["software", "full", "vocal", "simple", "edit"].includes(
        slug,
      )
        ? slug
        : "home";
      site.site.ogImage = {
        assetId: "deck",
        src: seo.origin + "/deck/og/" + card + "-" + locale + ".png",
        width: 1200,
        height: 630,
        alt: "Kamel",
        focalClass: "",
      };
    }
    site.footerGroups =
      old?.footerGroups.filter((g) => g.id === "find_me") ?? [];
    return { locale, seo: { ...seo, defaultLocale: "zh" }, site, deck: data };
  }
  try {
    return {
      locale,
      site: await getPublicSiteContext(env.DB, env, locale),
      seo,
    };
  } catch {
    console.warn("public_site_context_unavailable");
    return { locale, site: fallbackSiteContext(env, locale), seo };
  }
}

export default function PublicLayoutRoute() {
  const data = useLoaderData<typeof loader>();
  if (data.deck)
    return (
      <DeckPage
        data={data.deck}
        social={data.site.footerGroups.flatMap((g) => g.links)}
      />
    );
  const outletContext: PublicOutletContext = { locale: data.locale };

  return (
    <MediaConfigProvider value={data.site.mediaConfig}>
      <PublicShell locale={data.locale} site={data.site}>
        <Outlet context={outletContext} />
      </PublicShell>
    </MediaConfigProvider>
  );
}
