import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";
import type { FooterGroup } from "../../lib/cms/public/view-models";
import type { DeckData } from "../../lib/deck/public.server";
import type { Locale } from "../../lib/i18n/locale";
import { useMail } from "./business-mail";
import { useMark } from "./edit";
import { legalLinks } from "./services";

const labels: Record<string, [string, string]> = {
  machine: ["試聽", "Listen"],
  works: ["作品", "Work"],
  video: ["幕後", "Making of"],
  services: ["價格", "Prices"],
  process: ["流程", "Steps"],
  contact: ["聯絡", "Contact"],
  honors: ["得獎與發表", "Awards"],
};
function label(key: string, lang: Locale) {
  return labels[key]?.[lang === "en" ? 1 : 0];
}
function Languages({ lang }: { lang: Locale }) {
  const { pathname, search } = useLocation();
  const [hash, setHash] = useState("");
  useEffect(() => {
    const sync = () => setHash(window.location.hash);
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  const value = new URLSearchParams(search).get("service");
  return (
    <div className="lang">
      {(["zh", "en"] as const).map((l) => {
        const back =
          "/" +
          l +
          pathname.slice(3) +
          (value ? "?service=" + encodeURIComponent(value) : "") +
          (value ? "#contact" : hash);
        return (
          <a
            key={l}
            lang={l === "zh" ? "zh-Hant" : "en"}
            aria-current={l === lang ? "page" : undefined}
            href={"/language/" + l + "?returnTo=" + encodeURIComponent(back)}
          >
            {l === "zh" ? "中文" : "EN"}
          </a>
        );
      })}
    </div>
  );
}
export function Header({
  lang,
  software = false,
  order,
}: {
  lang: Locale;
  software?: boolean;
  order: string[];
}) {
  const en = lang === "en";
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        menu.current?.focus();
      }
    };
    const close = (event: MouseEvent) => {
      if (!menu.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onEscape);
    document.addEventListener("click", close);
    return () => {
      document.removeEventListener("keydown", onEscape);
      document.removeEventListener("click", close);
    };
  }, [open]);
  const nav = (
    <nav
      id="nav"
      className={open ? "open" : undefined}
      aria-label={en ? "Menu" : "主選單"}
    >
      {order
        .filter((id) =>
          (software
            ? ["works", "honors", "contact"]
            : ["works", "video", "services", "contact"]
          ).includes(id),
        )
        .map((id) => (
          <a
            className={software ? "jump" : undefined}
            key={id}
            href={(software ? "" : "/" + lang) + "#" + id}
          >
            {label(id, lang)}
          </a>
        ))}
      <a
        className={software ? "back" : "quiet"}
        href={"/" + lang + (software ? "" : "/software")}
      >
        {software ? (en ? "Music" : "音樂") : en ? "Software" : "軟體開發"}
      </a>
      {!software && <Languages lang={lang} />}
    </nav>
  );
  return (
    <>
      <a className="skip" href="#main">
        {en ? "Skip to content" : "跳到內容"}
      </a>
      <header className="top" id="top">
        {software ? (
          <div className="in">
            <p className="name">
              <b>Kamel</b> <span>{en ? "Software" : "軟體開發"}</span>
            </p>
            {nav}
            <Languages lang={lang} />
          </div>
        ) : (
          <>
            <a className="brand" href={"/" + lang}>
              Kamel <small>{en ? "Mixing" : "混音"}</small>
            </a>
            {nav}
            <Languages lang={lang} />
            <button
              className="menu"
              ref={menu}
              type="button"
              aria-controls="nav"
              aria-label={en ? "Menu" : "選單"}
              aria-expanded={open}
              onClick={() => setOpen(!open)}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M4 8h16M4 16h16" />
              </svg>
            </button>
          </>
        )}
      </header>
    </>
  );
}
export function Rail({ order, lang }: { order: string[]; lang: Locale }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const rail = ref.current;
    if (!rail) return;
    const links = [...rail.querySelectorAll("a")];
    if (!links.length) return;
    rail.style.setProperty("--n", String(links.length));
    const sync = () => {
      const max = Math.max(
        1,
        document.documentElement.scrollHeight - innerHeight,
      );
      const y = Math.max(0, Math.min(scrollY, max));
      // Each section starts at its label. Reserve space for short final sections.
      const stops = links.map((link, i) => {
        const section = document.getElementById(link.hash.slice(1));
        return i && section
          ? section.getBoundingClientRect().top + scrollY - innerHeight * 0.4
          : 0;
      });
      stops.push(max);
      const gap = Math.min(60, max / links.length);
      for (let i = links.length - 1; i > 0; i--) {
        stops[i] = Math.max(i * gap, Math.min(stops[i], stops[i + 1] - gap));
      }
      let index = 0;
      while (index < links.length - 1 && y >= stops[index + 1]) index++;
      const fraction = (y - stops[index]) / (stops[index + 1] - stops[index]);
      const position =
        index + 0.5 + fraction * (index === links.length - 1 ? 0.5 : 1);
      rail.style.setProperty("--r", String(position / links.length));
      links.forEach((link, i) => {
        if (i === index) link.setAttribute("aria-current", "location");
        else link.removeAttribute("aria-current");
      });
    };
    const observer = new ResizeObserver(sync);
    observer.observe(document.body);
    sync();
    window.addEventListener("scroll", sync, { passive: true });
    window.addEventListener("resize", sync);
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", sync);
      window.removeEventListener("resize", sync);
    };
  }, []);
  return (
    <div className="rail" ref={ref}>
      <i className="reel r-a">
        <i className="pack" />
        <i className="hub" />
      </i>
      <div className="track">
        <i className="ran" />
        <i className="head" />
      </div>
      <ol>
        {order.map((id) => (
          <li key={id}>
            <a href={"#" + id}>
              <span>{label(id, lang)}</span>
            </a>
          </li>
        ))}
      </ol>
      <i className="reel r-b">
        <i className="pack" />
        <i className="hub" />
      </i>
    </div>
  );
}
export function Footer({
  data,
  social = [],
  software = false,
}: {
  data: Pick<DeckData, "lang" | "terms" | "privacy">;
  social?: FooterGroup["links"];
  software?: boolean;
}) {
  const { lang } = data;
  const en = lang === "en";
  const mark = useMark();
  const mail = useMail();
  return (
    <div className="kfoot" {...mark("link:footer")}>
      <div className="kf-in">
        <ul className="kf-so">
          {social
            .filter((l) => l.url.startsWith("https://"))
            .map((l) => (
              <li key={l.id}>
                <a href={l.url} rel="noreferrer" target="_blank">
                  {l.label} ↗
                </a>
              </li>
            ))}
        </ul>
        <a {...mark("link:email")} className="kf-mail" href={"mailto:" + mail}>
          {mail}
        </a>
        <a className="kf-go" href={"/" + lang + (software ? "" : "/software")}>
          {software ? (en ? "Music" : "音樂") : en ? "Software" : "軟體開發"}
        </a>
        <div className="kf-lo">
          <span>© {new Date().getUTCFullYear()} Kamel</span>
          {legalLinks(data).map((l) => (
            <a key={l.path} href={"/" + lang + l.path}>
              {l.label}
            </a>
          ))}
        </div>
      </div>
    </div>
  );
}
