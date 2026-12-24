import { useEffect, useRef, useState } from "react";
import type { Site } from "../../lib/deck/schema";
import type { Locale } from "../../lib/i18n/locale";
import { source as files, ticketRequest, useMark } from "./edit";

type Clip = Site["home"]["videos"][number];
export function picture(id: string) {
  return files.picture + encodeURIComponent(id);
}
function FilePlayer({
  id,
  title,
  failed,
}: {
  id: string;
  title: string;
  failed: () => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let expires = 0,
      loading = false;
    const controller = new AbortController();
    async function renew(video: HTMLVideoElement) {
      if (loading) return;
      loading = true;
      const time = video.currentTime;
      try {
        const response = await fetch(files.audio, {
          ...ticketRequest({ id, side: "video" }),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error();
        const result: { url: string; expiresAt: number } =
          await response.json();
        if (controller.signal.aborted) return;
        expires = result.expiresAt;
        video.src = result.url;
        video.currentTime = time;
        await video.play().catch(() => {});
      } catch {
        if (!controller.signal.aborted) failed();
      } finally {
        loading = false;
      }
    }
    const retry = () => {
      if (Date.now() >= expires - 3000) void renew(el);
      else failed();
    };
    el.addEventListener("error", retry);
    void renew(el);
    return () => {
      controller.abort();
      el.removeEventListener("error", retry);
      el.pause();
    };
  }, [id, failed]);
  return (
    <video
      ref={ref}
      aria-label={title}
      playsInline
      controls
      controlsList="nodownload"
      disablePictureInPicture
    >
      <track kind="captions" />
    </video>
  );
}
export function Video({ video, lang }: { video: Clip; lang: Locale }) {
  const [active, setActive] = useState(false);
  const [error, setError] = useState(false);
  const { source, sourceId: id, embed, coverId } = video;
  const title = video.title[lang],
    en = lang === "en";
  const youtube = source === "youtube",
    file = source === "file";
  const provider = youtube ? "YouTube" : "Instagram";
  const url = youtube
    ? "https://www.youtube.com/watch?v=" + id
    : "https://www.instagram.com/p/" + id + "/";
  useEffect(() => {
    const stop = () => setActive(false);
    window.addEventListener("deck-audio", stop);
    window.addEventListener("deck-video", stop);
    return () => {
      window.removeEventListener("deck-audio", stop);
      window.removeEventListener("deck-video", stop);
    };
  }, []);
  const fail = useRef(() => {
    setError(true);
    setActive(false);
  });
  if (!embed)
    return file ? null : (
      <a className="txt" href={url} target="_blank" rel="noreferrer">
        {title} ↗
      </a>
    );
  return (
    <div className="clip">
      {active ? (
        file ? (
          <FilePlayer id={video.id} title={title} failed={fail.current} />
        ) : (
          <iframe
            title={title}
            src={
              youtube
                ? "https://www.youtube-nocookie.com/embed/" + id + "?autoplay=1"
                : url + "embed/"
            }
            allow="autoplay; encrypted-media; fullscreen"
            referrerPolicy="strict-origin-when-cross-origin"
          />
        )
      ) : (
        <button
          type="button"
          onClick={() => {
            window.dispatchEvent(new Event("deck-video"));
            setActive(true);
          }}
        >
          {coverId && <img alt="" src={picture(coverId)} />}
          <span>
            {error ? (en ? "Retry" : "再試一次") : "▶ " + title}
            {!file && (
              <small>{(en ? "Load from " : "同意連線至 ") + provider}</small>
            )}
          </span>
        </button>
      )}
      {!file && active && (
        <a className="outside" href={url} target="_blank" rel="noreferrer">
          {provider} ↗
        </a>
      )}
    </div>
  );
}
export function Videos({ videos, lang }: { videos: Clip[]; lang: Locale }) {
  const mark = useMark();
  const [picked, select] = useState(videos[0]?.id);
  const selected = videos.find((v) => v.id === picked) ?? videos[0];
  if (!selected) return null;
  return (
    <div className="player">
      <div className="scr">
        <div className="glass stage">
          <Video key={selected.id} video={selected} lang={lang} />
        </div>
      </div>
      <ul className="list">
        {videos.map((v) => (
          <li key={v.id} {...mark(`videos:${v.id}`)}>
            <button
              type="button"
              className="item"
              aria-pressed={selected === v}
              onClick={() => select(v.id)}
            >
              {v.coverId && (
                <img alt="" width="96" height="54" src={picture(v.coverId)} />
              )}
              <b>{v.title[lang]}</b>
              {v.durationMs && (
                <span className="num">
                  {Math.floor(v.durationMs / 60000)}:
                  {String(Math.floor(v.durationMs / 1000) % 60).padStart(
                    2,
                    "0",
                  )}
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
