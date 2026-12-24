import { useLocation, useMatches } from "react-router";
import type { FooterGroup } from "../../lib/cms/public/view-models";
import type { DeckData } from "../../lib/deck/public.server";
import { canonicalPath } from "../../lib/seo/urls";
import { Mail } from "./business-mail";
import { Contact, Process } from "./contact";
import { useMark } from "./edit";
import { Music } from "./music";
import { playable } from "./music-player";
import { Legal, Prices, Service, services } from "./services";
import { Footer, Header, Rail } from "./shell";
import { Software } from "./software";
import { Videos } from "./video";

export function DeckPage({
  data,
  social,
  at,
}: {
  data: DeckData;
  social: FooterGroup["links"];
  /** The page to show when the address is not the public one (previews). */
  at?: "" | "/software";
}) {
  const mark = useMark();
  const { site, lang, analysis } = data;
  const { pathname } = useLocation();
  const path = at ?? canonicalPath(pathname).slice(3);
  const match = useMatches().at(-1)?.loaderData as
    | { studentDiscountBps?: number }
    | undefined;
  const software = path === "/software";
  const page = software ? site.software : site.home;
  const clips = site.home.videos.filter(
    (v) => v.placement === "home" && (v.embed || v.source !== "file"),
  );
  const rows = services(data);
  const defaults = software
    ? ["hero", "works", "asks", "honors", "contact"]
    : ["machine", "works", "video", "services", "process", "contact"];
  const order = [...new Set([...page.order, ...defaults])].filter((key) => {
    if (!defaults.includes(key) || page.sections[key] === false) return false;
    if (key === "machine") return site.home.tracks.some(playable);
    if (key === "works")
      return software
        ? site.software.projects.length > (page.sections.hero === false ? 0 : 1)
        : site.home.tracks.length > 0;
    if (key === "honors") return site.software.recognitions.length > 0;
    if (key === "video") return clips.length > 0;
    if (key === "services") return rows.length > 0;
    return true;
  });
  const props = {
    lang,
    days: Object.fromEntries(rows.map((s) => [s.id, s.turnaround])),
    text: site.home.text,
  };
  function section(key: string) {
    switch (key) {
      case "video":
        return (
          <section className="video" id="video" {...mark("section:home:video")}>
            <h2 {...mark("text:home:video")}>
              {page.text.video?.[lang] ||
                (lang === "en" ? "Making of" : "幕後")}
            </h2>
            <Videos videos={clips} lang={lang} />
          </section>
        );
      case "services":
        return <Prices data={data} />;
      case "process":
        return <Process {...props} />;
      case "contact":
        return <Contact {...props} />;
      default:
        return null;
    }
  }
  return (
    <Mail value={data.email}>
      <Header lang={lang} software={software} order={order} />
      {!path && <Rail key={order.join("/")} lang={lang} order={order} />}
      <main id="main">
        {!path && !order.includes("machine") && (
          <h1 className="sr" id="h1">
            {site.home.text.machine?.[lang] ||
              (lang === "zh"
                ? "Kamel 混音與歌曲銜接"
                : "Kamel, mixing and song transitions")}
          </h1>
        )}
        {!path ? (
          <Music
            site={site}
            lang={lang}
            analysis={analysis}
            order={order}
            renderSection={section}
          />
        ) : software ? (
          <Software data={data} order={order} />
        ) : path === "/terms" || path === "/privacy" ? (
          <Legal data={data} path={path} />
        ) : (
          <Service
            data={data}
            path={path}
            discount={match?.studentDiscountBps ?? null}
          />
        )}
      </main>
      <Footer data={data} social={social} software={software} />
    </Mail>
  );
}
