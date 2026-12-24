import "@fontsource-variable/archivo/wdth.css";
import "@fontsource/ibm-plex-mono/500.css";
import "@fontsource-variable/noto-sans-tc/wght.css";
import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useLocation,
  useRouteError,
  useRouteLoaderData,
} from "react-router";
import type { Route } from "./+types/root";
import contactStyles from "./components/deck/contact.css?url";
import { DeckError } from "./components/deck/error";
import deckStyles from "./components/deck/home.css?url";
import machineStyles from "./components/deck/music.css?url";
import sharedStyles from "./components/deck/shared.css?url";
import softwareStyles from "./components/deck/software.css?url";
import { PlaybackProvider } from "./components/media/playback-provider";
import { RevealRoot } from "./components/motion/reveal-root";
import { cloudflareContext } from "./lib/cloudflare/context";
import { getSiteCopy } from "./lib/i18n/copy";
import { localePath } from "./lib/i18n/path";
import { MotionTierSync } from "./lib/motion/reduced-motion";
import commissionStyles from "./styles/commission.css?url";
import componentStyles from "./styles/components.css?url";
import globalStyles from "./styles/global.css?url";
import layoutStyles from "./styles/layout.css?url";
import mediaStyles from "./styles/media.css?url";
import motionStyles from "./styles/motion.css?url";
import aboutPageStyles from "./styles/pages/about.css?url";
import commissionPageStyles from "./styles/pages/commission.css?url";
import homePageStyles from "./styles/pages/home.css?url";
import legalPageStyles from "./styles/pages/legal.css?url";
import servicesPageStyles from "./styles/pages/services.css?url";
import workPageStyles from "./styles/pages/work.css?url";
import writingPageStyles from "./styles/pages/writing.css?url";
import tokenStyles from "./styles/tokens.css?url";
export function loader({ context }: Route.LoaderArgs) {
  const { deck, env } = context.get(cloudflareContext);
  return { deck, origin: deck ? env.APP_ORIGIN : undefined };
}
const legacyStyles = [
  { rel: "stylesheet", href: tokenStyles },
  { rel: "stylesheet", href: globalStyles },
  { rel: "stylesheet", href: layoutStyles },
  { rel: "stylesheet", href: componentStyles },
  { rel: "stylesheet", href: homePageStyles },
  { rel: "stylesheet", href: workPageStyles },
  { rel: "stylesheet", href: servicesPageStyles },
  { rel: "stylesheet", href: aboutPageStyles },
  { rel: "stylesheet", href: writingPageStyles },
  { rel: "stylesheet", href: commissionPageStyles },
  { rel: "stylesheet", href: legalPageStyles },
  { rel: "stylesheet", href: commissionStyles },
  { rel: "stylesheet", href: mediaStyles },
  { rel: "stylesheet", href: motionStyles },
];

export function Layout({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const deck = useRouteLoaderData<typeof loader>("root")?.deck;
  const error = useRouteError();
  // The owner's page frame looks like the public page it edits, and the editor
  // around it brings its own styles.
  const frame = /^\/studio\/preview\/page\//i.test(location.pathname);
  const editor = /^\/studio\/edit\/?$/i.test(location.pathname);
  const software =
    (deck || frame) &&
    !error &&
    /^\/(zh|en|studio\/preview\/page)\/software\/?$/i.test(location.pathname);
  const styles =
    editor && !error
      ? []
      : deck || (frame && !error)
        ? software
          ? [softwareStyles, sharedStyles]
          : [deckStyles, machineStyles, contactStyles, sharedStyles]
        : legacyStyles.map((s) => s.href);
  // Studio chrome is Traditional Chinese, so Studio pages are zh-Hant like
  // /zh (content fields carry their own lang attributes); preview pages
  // render public content in the previewed locale (?locale).
  const preview =
    location.pathname === "/studio/preview" ||
    location.pathname.startsWith("/studio/preview/");
  const documentLanguage = preview
    ? new URLSearchParams(location.search).get("locale") === "en"
      ? "en"
      : "zh-Hant"
    : location.pathname.startsWith("/en")
      ? "en"
      : "zh-Hant";

  return (
    <html lang={documentLanguage}>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        {deck ? (
          <meta name="theme-color" content="#D9E0E3" />
        ) : (
          <meta name="theme-color" content="#090D12" />
        )}
        <Meta />
        <Links nonce="" />
        {styles.map((href) => (
          <link key={href} rel="stylesheet" href={href} />
        ))}
      </head>
      <body
        className={
          deck || frame
            ? software
              ? "v-a"
              : error ||
                  (!frame &&
                    location.pathname.split("/").filter(Boolean).length > 1)
                ? "deck-sub"
                : undefined
            : undefined
        }
      >
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  if (useRouteLoaderData<typeof loader>("root")?.deck) return <Outlet />;
  return (
    <PlaybackProvider>
      <MotionTierSync />
      <RevealRoot />
      <Outlet />
    </PlaybackProvider>
  );
}

/** Rendered outside the public shell, so it carries its own recovery links (IA §4.12). */
export function ErrorBoundary() {
  const error = useRouteError();
  const location = useLocation();
  const locale = location.pathname.startsWith("/en") ? "en" : "zh";
  const copy = getSiteCopy(locale);
  const status = isRouteErrorResponse(error) ? error.status : 500;
  const info = useRouteLoaderData<typeof loader>("root");
  if (info?.deck)
    return <DeckError lang={locale} status={status} origin={info.origin} />;
  const notFound = status === 404;
  const title = notFound ? copy.error404Title : copy.errorGenericTitle;

  return (
    <main className="error-page" id="main-content" aria-live="polite">
      <title>{`${title} — Kamel`}</title>
      <meta name="robots" content="noindex" />
      <div className="grid">
        <a className="error-page__brand" href={localePath(locale)}>
          Kamel
        </a>
        <p className="error-page__numeral" aria-hidden="true">
          {status}
        </p>
        <div className="error-page__content">
          <p className="eyebrow">
            {notFound ? "404 / NOT FOUND" : `${status} / ERROR`}
          </p>
          <h1>{title}</h1>
          <p className="error-page__body">
            {notFound ? copy.error404Body : copy.errorGenericBody}
          </p>
          <div className="error-page__links">
            <a className="text-link" href={localePath(locale)}>
              {copy.backHome}
            </a>
            {notFound ? (
              <>
                <a className="text-link" href={localePath(locale, "/works")}>
                  {copy.viewWork}
                </a>
                <a
                  className="button button--primary"
                  href={localePath(locale, "/commission")}
                >
                  {copy.cta}
                </a>
              </>
            ) : null}
          </div>
        </div>
      </div>
    </main>
  );
}
