/**
 * The page inside the editor (`/studio/preview/page/home|software`): the real
 * public components with the owner's draft. Under the `/studio` root, so the
 * owner check runs first and responses are private, unindexed and framable by
 * the Studio only. It draws in the browser, after the file addresses point to
 * the draft.
 *
 * `?locale=zh|en`, `?mode=view` for a look without the editing tools.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useLoaderData } from "react-router";
import { Editing, source } from "../../../components/deck/edit";
import { DeckPage } from "../../../components/deck/page";
import { useBusinessPreview } from "../../../components/editor/business-preview";
import { useBusinessRefresh } from "../../../components/editor/business-refresh";
import frameStyles from "../../../components/editor/frame.css?url";
import { FrameLayer } from "../../../components/editor/frame-layer";
import {
  listen,
  post,
  type ToFrame,
} from "../../../components/editor/messages";
import {
  reveal as bring,
  type Region,
} from "../../../components/editor/panel-scroll";
import { useStudioSession } from "../../../components/studio/ui/studio-session";
import { previewMeta } from "../../../lib/cms/public/meta";
import { previewLocale } from "../../../lib/cms/public/preview.server";
import { getPublicSiteContext } from "../../../lib/cms/public/site.server";
import { withOwner } from "../../../lib/cms/studio/auth.server";
import { loadStudioDeck } from "../../../lib/deck/public.server";
import type { PageName } from "../../../lib/deck/site";

export const links = () => [{ rel: "stylesheet", href: frameStyles }];
export const meta = () => previewMeta("網頁");
export const loader = withOwner(async ({ db, env, request, params }) => {
  const page = params.page;
  if (page !== "home" && page !== "software")
    throw new Response(null, { status: 404 });
  const lang = previewLocale(request);
  const [data, context] = await Promise.all([
    loadStudioDeck(db, lang, env, false),
    getPublicSiteContext(db, env, lang).catch(() => null),
  ]);
  return {
    page: page as PageName,
    view: new URL(request.url).searchParams.get("mode") === "view",
    data,
    social:
      context?.footerGroups
        .filter((group) => group.id === "find_me")
        .flatMap((group) => group.links) ?? [],
  };
});

export default function PageFrame() {
  const { page, view, data, social } = useLoaderData<typeof loader>();
  const { csrfToken } = useStudioSession();
  useBusinessRefresh();
  // Prices, days, links and email as typed in the panel; `data` stays published.
  const typed = useBusinessPreview(data, social);
  const [ready, setReady] = useState(false);
  const [draft, setDraft] = useState({
    site: data.site,
    analysis: data.analysis,
    marks: {} as Record<string, string>,
  });
  const [target, setTarget] = useState<string | null>(null);
  const reveal = useRef<string | null>(null);
  // A part an open panel asked for, until it is drawn.
  const wanted = useRef<Pick<Region, "to" | "also"> | null>(null);
  const [asked, setAsked] = useState(0);
  const show = useCallback((next: string | null) => setTarget(next), []);

  useEffect(() => {
    source.token = csrfToken;
  }, [csrfToken]);
  useEffect(() => {
    source.picture = "/api/studio/deck/picture/";
    source.audio = "/api/studio/deck/audio";
    setReady(true);
    if (!view) document.documentElement.classList.add("k-edit");
    if (window.parent === window) return;
    const stop = listen<ToFrame>(
      () => window.parent,
      (message) => {
        if (message.type === "site") setDraft(message);
        else if (message.type === "scroll")
          window.scrollTo({ top: message.y, behavior: "instant" });
        else if (message.type === "reveal") {
          wanted.current = message;
          setAsked((n) => n + 1);
        } else {
          reveal.current = message.target;
          setTarget(message.target);
        }
      },
    );
    let frame = 0;
    const scroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() =>
        post(window.parent, { type: "scroll", y: window.scrollY }),
      );
    };
    window.addEventListener("scroll", scroll, { passive: true });
    post(window.parent, { type: "ready" });
    return () => {
      stop();
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", scroll);
    };
  }, [view]);
  // A choice made in the panel is brought into view here.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new item may only exist after the next drawing
  useEffect(() => {
    const id = reveal.current;
    if (!id) return;
    const el = document.querySelector(`[data-edit="${CSS.escape(id)}"]`);
    if (!el) return;
    reveal.current = null;
    el.scrollIntoView({ block: "center", behavior: "instant" });
  }, [target, draft, ready]);
  useEffect(() => {
    if (!asked) return;
    // A part that never appears must not move the page later, while typing.
    const expire = setTimeout(() => {
      wanted.current = null;
    }, 2000);
    return () => clearTimeout(expire);
  }, [asked]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the part may only exist after the next drawing
  useEffect(() => {
    let again: ReturnType<typeof setTimeout>;
    const frame = requestAnimationFrame(() => {
      const region = wanted.current;
      if (!region) return;
      const at = bring(region, document, window);
      if (at === null) return;
      wanted.current = null;
      // Pictures above may still move it. Not if the owner scrolled meanwhile.
      again = setTimeout(() => {
        if (window.scrollY === at) bring(region, document, window);
      }, 400);
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(again);
    };
  }, [asked, draft, ready]);
  // Looking around: page links switch the editor, others open beside it.
  useEffect(() => {
    if (!view) return;
    const follow = (event: MouseEvent) => {
      const link = (event.target as Element).closest?.<HTMLAnchorElement>(
        "a[href]",
      );
      if (!link || link.target || event.defaultPrevented) return;
      if (link.getAttribute("href")?.startsWith("#")) return;
      event.preventDefault();
      const path = link.pathname.replace(/\/$/, "");
      if (link.origin !== window.location.origin)
        window.open(link.href, "_blank", "noopener");
      else if (/^\/(zh|en)(\/software)?$/.test(path))
        post(window.parent, {
          type: "goto",
          page: path.endsWith("software") ? "software" : "home",
        });
    };
    document.addEventListener("click", follow);
    return () => document.removeEventListener("click", follow);
  }, [view]);

  if (!ready) return null;
  return (
    <Editing value={!view}>
      {!view && (
        <FrameLayer
          page={page}
          lang={data.lang}
          shown={draft}
          marks={draft.marks}
          target={target}
          show={show}
        />
      )}
      <DeckPage
        data={{
          ...typed.data,
          site: draft.site,
          analysis: draft.analysis,
        }}
        social={typed.social}
        at={page === "software" ? "/software" : ""}
      />
    </Editing>
  );
}
