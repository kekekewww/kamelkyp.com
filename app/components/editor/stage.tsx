import {
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useLocation } from "react-router";
import type { Site } from "../../lib/deck/schema";
import { type PageName, visible } from "../../lib/deck/site";
import type { Locale } from "../../lib/i18n/locale";
import type { Analysis } from "../deck/music-controls";
import { postBusiness, useBusinessValues } from "./business-preview";
import { type FromFrame, listen, post } from "./messages";
import { nextReveal } from "./panel-scroll";
import { PAGE_NAME } from "./words";

const NONE = {};
/** The real page in a frame, at computer or phone width. */
export function Stage({
  page,
  lang,
  device,
  view = false,
  site,
  analysis,
  marks = NONE,
  business = true,
  target = null,
  onMessage,
}: {
  page: PageName;
  lang: Locale;
  device: "pc" | "phone";
  view?: boolean;
  site: Site;
  analysis: Analysis;
  marks?: Record<string, string>;
  /** With typed prices, days, links and email. False: as visitors see them. */
  business?: boolean;
  target?: string | null;
  onMessage?: (message: FromFrame) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [up, setUp] = useState(false);
  const scroll = useRef({ page, y: 0 });
  // The window that said it is ready: a new frame is not until it says so.
  const listening = useRef<Window | null>(null);
  const typed = useBusinessValues();
  const allMarks = useMemo(
    () => (business ? { ...marks, ...typed.marks } : marks),
    [business, marks, typed.marks],
  );
  const handler = useRef(onMessage);
  handler.current = onMessage;
  const src = `/studio/preview/page/${page}?locale=${lang}${view ? "&mode=view" : ""}`;

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new address is a new document
  useEffect(() => {
    setUp(false);
    // Another language shows the same place, another page starts at its top.
    if (scroll.current.page !== page) scroll.current = { page, y: 0 };
  }, [src]);
  useEffect(
    () =>
      listen<FromFrame>(
        () => frame.current?.contentWindow ?? null,
        (message) => {
          if (message.type === "ready") {
            listening.current = frame.current?.contentWindow ?? null;
            setUp(true);
          } else if (message.type === "scroll") scroll.current.y = message.y;
          else handler.current?.(message);
        },
      ),
    [],
  );
  useEffect(() => {
    const to = frame.current?.contentWindow;
    if (up && to)
      post(to, {
        type: "site",
        site: visible(site),
        analysis,
        marks: allMarks,
      });
  }, [up, site, analysis, allMarks]);
  useEffect(() => {
    const to = frame.current?.contentWindow;
    if (up && to) postBusiness(to, business ? typed.values : null);
  }, [up, business, typed.values]);
  useEffect(() => {
    const to = frame.current?.contentWindow;
    if (up && to && scroll.current.y)
      post(to, { type: "scroll", y: scroll.current.y });
  }, [up]);
  useEffect(() => {
    const to = frame.current?.contentWindow;
    if (up && to) post(to, { type: "show", target });
  }, [up, target]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: another page or language is a new frame, which has no size yet
  useLayoutEffect(() => {
    const resize = () => {
      const [box, el] = [host.current, frame.current];
      if (!box || !el) return;
      const { clientWidth: w, clientHeight: h } = box;
      if (w < 600) {
        el.style.width = "100%";
        el.style.height = "100%";
        el.style.transform = "none";
      } else if (device === "phone") {
        const scale = Math.min(1, (h - 24) / 664);
        el.style.width = "390px";
        el.style.height = `${Math.min(844, (h - 24) / scale)}px`;
        el.style.transform = `translateX(-50%) scale(${scale})`;
      } else {
        const scale = Math.min(1, w / 1200);
        el.style.width = `${w / scale}px`;
        el.style.height = `${h / scale}px`;
        el.style.transform = `scale(${scale})`;
      }
    };
    resize();
    let next = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(next);
      next = requestAnimationFrame(resize);
    });
    if (host.current) observer.observe(host.current);
    return () => {
      cancelAnimationFrame(next);
      observer.disconnect();
    };
  }, [device, src]);
  return (
    <div
      className="k-stage"
      ref={host}
      data-device={device}
      data-up={up || undefined}
    >
      <iframe
        key={src}
        ref={frame}
        src={src}
        title={`${PAGE_NAME[page]}，${view ? "預覽" : "可以點著改"}`}
        allow="autoplay; encrypted-media; fullscreen"
      />
      {!up && <p role="status">載入網頁…</p>}
      {/* The preview dialogs have no panel to follow. */}
      {!view && (
        <PanelReveal frame={frame} listening={listening} up={up} page={page} />
      )}
    </div>
  );
}

/** Tells the page which part the open panel is about. */
function PanelReveal({
  frame,
  listening,
  up,
  page,
}: {
  frame: RefObject<HTMLIFrameElement | null>;
  listening: RefObject<Window | null>;
  up: boolean;
  page: PageName;
}) {
  // The open panel is in the address.
  const { hash } = useLocation();
  const revealed = useRef("");
  useEffect(() => {
    const to = frame.current?.contentWindow;
    const next = nextReveal(
      revealed.current,
      hash,
      page,
      up && !!to && to === listening.current,
      // The width at which the panel sits beside the page.
      window.matchMedia("(min-width: 900px)").matches,
    );
    revealed.current = next.sent;
    if (to && next.region)
      post(to, {
        type: "reveal",
        to: next.region.to,
        also: next.region.also,
      });
  }, [frame, listening, up, hash, page]);
  return null;
}
