import { Fragment, useEffect, useMemo, useReducer, useState } from "react";
import type { Site, Track } from "../../lib/deck/schema";
import { useMark } from "./edit";
import { type Analysis, Machine } from "./music-controls";
import { comparable, MusicPlayer, playable } from "./music-player";
import { keepSong, takeSong } from "./resume";
import { picture, Video } from "./video";

type Props = {
  site: Site;
  analysis: Analysis;
  lang: "zh" | "en";
  order: readonly string[];
  renderSection?: (key: string) => React.ReactNode;
};

function category(track: Track) {
  switch (track.category) {
    case "original":
    case "orig":
      return "orig";
    case "transition":
    case "join":
      return "join";
    case "vocal":
    case "":
    case "mix":
      return "mix";
    default:
      return track.category;
  }
}

function categoryName(key: string, lang: "zh" | "en") {
  switch (key) {
    case "orig":
      return lang === "zh" ? "原創" : "Originals";
    case "mix":
      return lang === "zh" ? "混音" : "Mixes";
    case "join":
      return lang === "zh" ? "歌曲銜接" : "Transitions";
    default:
      return key;
  }
}

function Now() {
  return (
    <span className="now" aria-hidden="true">
      <svg className="n-play" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M7 4.5 19.5 12 7 19.5z" />
      </svg>
      <svg className="n-pause" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M6 5h4v14H6zM14 5h4v14h-4z" />
      </svg>
      <span className="n-bars">
        <i />
        <i />
        <i />
      </span>
    </span>
  );
}

function Works({
  site,
  lang,
  player,
}: Pick<Props, "site" | "lang"> & { player: MusicPlayer | null }) {
  const { tracks, videos, text } = site.home;
  const mark = useMark();
  const [picked, setPicked] = useState<string>();
  const [selected, setSelected] = useState<string>();
  const active =
    player && player.state.status !== "idle" ? player.state.track : null;
  const playing =
    player?.state.status === "playing" || player?.state.status === "loading";
  const cats = Array.from(
    new Set(tracks.filter((t) => t.listed).map(category)),
  );
  const tab =
    picked && cats.includes(picked)
      ? picked
      : active
        ? category(active)
        : cats[0];
  const visible = tracks.filter((t) => t.listed && category(t) === tab);
  const films = new Map(
    videos
      .filter((v) => v.listed && (v.source !== "file" || v.embed))
      .map((v) => [v.id, v]),
  );
  const filmOf = (t: Track) =>
    t.playable && t.source !== "title" && t.videoId
      ? films.get(t.videoId)
      : undefined;
  const featured =
    visible.find((t) => t.id === selected && filmOf(t)) ??
    visible.find((t) => t.source === "youtube" && filmOf(t));
  const film = featured && filmOf(featured);
  if (!visible.length) return null;
  function pick(key: string) {
    setPicked(key);
    setSelected(undefined);
  }
  function showVideo(track: Track) {
    setSelected(track.id);
    requestAnimationFrame(() =>
      document.getElementById("yt")?.scrollIntoView({ block: "nearest" }),
    );
  }
  return (
    <section
      id="works"
      className={film ? "works has-video" : "works"}
      aria-labelledby="h-works"
      {...mark("section:home:works")}
    >
      <div className="whead">
        <h2 id="h-works" {...mark("text:home:works")}>
          {text.works?.[lang] || (lang === "zh" ? "作品" : "Work")}
        </h2>
        <div
          className="tabs"
          id="tabs"
          role="tablist"
          aria-label={lang === "zh" ? "作品分類" : "Categories"}
        >
          {cats.map((key, i) => {
            const dot = active && category(active) === key && key !== tab;
            const label = categoryName(key, lang);
            return (
              <button
                type="button"
                role="tab"
                id={`music-tab-${i}`}
                key={key}
                aria-controls="slots"
                aria-selected={tab === key}
                tabIndex={tab === key ? 0 : -1}
                aria-label={
                  dot
                    ? `${label} ${playing ? (lang === "zh" ? "正在播放" : "Now playing") : lang === "zh" ? "已暫停" : "Paused"}`
                    : undefined
                }
                className={dot ? (playing ? "dot" : "dot idle") : ""}
                onClick={() => pick(key)}
                onKeyDown={(event) => {
                  const delta =
                    event.key === "ArrowRight"
                      ? 1
                      : event.key === "ArrowLeft"
                        ? -1
                        : 0;
                  if (delta) {
                    event.preventDefault();
                    const index = (i + delta + cats.length) % cats.length;
                    pick(cats[index]);
                    document.getElementById(`music-tab-${index}`)?.focus();
                  }
                }}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>
      <div id="yt" className="yt" hidden={!film}>
        {film && <Video key={film.id} video={film} lang={lang} />}
      </div>
      <div
        role="tabpanel"
        aria-labelledby={`music-tab-${cats.indexOf(tab)}`}
        id="slots"
      >
        <ul
          className={`slots s-${film || tab === "orig" ? "orig" : tab === "join" ? "join" : "mix"}`}
        >
          {visible.map((track) => {
            const subtitle = track.subtitle?.[lang].trim();
            const note = subtitle ? (
              <small id={`sub-${track.id}`}>{subtitle}</small>
            ) : null;
            const current = active === track;
            const on = current && playing;
            const audio = player && playable(track);
            const video = filmOf(track);
            const title = track.title[lang];
            if (!audio && video) {
              const seconds = Math.floor((video.durationMs ?? 0) / 1000);
              return (
                <li
                  key={track.id}
                  className="t-yt"
                  {...mark(`tracks:${track.id}`)}
                >
                  <button
                    type="button"
                    className="spine"
                    aria-pressed={featured === track}
                    aria-controls="yt"
                    onClick={() => showVideo(track)}
                  >
                    <span className="pic">
                      {video.coverId && (
                        <img
                          loading="lazy"
                          src={picture(video.coverId)}
                          alt=""
                          width="112"
                          height="63"
                        />
                      )}
                      <i>
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                          <path d="M8 5.5 18.5 12 8 18.5z" />
                        </svg>
                      </i>
                    </span>
                    <b>{title}</b>
                    {note}
                    {seconds > 0 && (
                      <span className="num">
                        {Math.floor(seconds / 60)}:
                        {String(seconds % 60).padStart(2, "0")}
                      </span>
                    )}
                  </button>
                </li>
              );
            }
            const name = (
              <span className="nm">
                <b>{title}</b>
                {note}
              </span>
            );
            const action = on
              ? lang === "zh"
                ? "暫停"
                : "Pause"
              : lang === "zh"
                ? "播放"
                : "Play";
            const compare = comparable(track)
              ? lang === "zh"
                ? "，可以切換前後"
                : ", compare before and after"
              : "";
            return (
              <li
                key={track.id}
                className={audio ? "t-file" : "t-name"}
                {...mark(`tracks:${track.id}`)}
              >
                {audio && player ? (
                  <button
                    type="button"
                    className={on ? "spine on" : "spine"}
                    data-id={track.id}
                    aria-current={current || undefined}
                    aria-label={`${action} ${title}${compare}`}
                    aria-describedby={note ? `sub-${track.id}` : undefined}
                    onClick={() => {
                      if (current) player.toggle();
                      else player.choose(track);
                    }}
                  >
                    <Now />
                    {name}
                    {audio && comparable(track) && (
                      <svg
                        className="swm"
                        viewBox="0 0 14 24"
                        aria-hidden="true"
                      >
                        <rect
                          className="a"
                          x="1"
                          y="1"
                          width="12"
                          height="22"
                          rx="6"
                        />
                        <rect
                          className="b"
                          x="3"
                          y="3"
                          width="8"
                          height="9"
                          rx="3"
                        />
                      </svg>
                    )}
                  </button>
                ) : (
                  name
                )}
                {audio && video && (
                  <button
                    type="button"
                    className="film"
                    onClick={() => showVideo(track)}
                    aria-label={`${title} ${lang === "zh" ? "幕後影片" : "Making of"}`}
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M3 6h12v12H3zM15 10.5l6-3.5v10l-6-3.5z" />
                    </svg>
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

export function Music({ site, analysis, lang, order, renderSection }: Props) {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const pool = useMemo(
    () => site.home.tracks.filter(playable),
    [site.home.tracks],
  );
  const player = useMemo(
    () => (pool.length ? new MusicPlayer(pool, () => redraw()) : null),
    [pool],
  );
  useEffect(() => {
    if (!player) return;
    const pause = () => player.pause();
    const leave = () => {
      player.pause();
      keepSong(player);
    };
    takeSong(player);
    window.addEventListener("deck-video", pause);
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("deck-video", pause);
      window.removeEventListener("pagehide", leave);
      player.dispose();
    };
  }, [player]);
  // Keep the form and other sections stable across audio time updates.
  const sections = useMemo(
    () =>
      new Map(
        order
          .filter((key) => key !== "machine" && key !== "works")
          .map((key) => [key, renderSection?.(key)]),
      ),
    [order, renderSection],
  );
  const heading =
    site.home.text.machine?.[lang] ||
    (lang === "zh"
      ? "Kamel 混音與歌曲銜接"
      : "Kamel, mixing and song transitions");
  return (
    <>
      {order.map((key) => {
        if (key === "machine")
          return (
            <Machine
              key={key}
              player={player}
              only={pool.length === 1}
              lang={lang}
              analysis={analysis}
              heading={heading}
              works={
                site.home.tracks.some((t) => t.listed) &&
                order.indexOf("works") > order.indexOf(key)
              }
            />
          );
        if (key === "works")
          return <Works key={key} site={site} player={player} lang={lang} />;
        return <Fragment key={key}>{sections.get(key)}</Fragment>;
      })}
    </>
  );
}
