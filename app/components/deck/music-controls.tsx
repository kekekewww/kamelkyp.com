import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useMark } from "./edit";
import { MeterFace } from "./meter";
import { comparable, type MusicPlayer } from "./music-player";

export type Analysis = Record<
  string,
  { waveform: number[]; durationMs: number; volume: number }
>;
type Transport = { player: MusicPlayer; lang: "zh" | "en"; only: boolean };
const clock = (value: number) =>
  `${Math.floor(value / 60)}:${String(Math.floor(value) % 60).padStart(2, "0")}`;
const ticks = Array.from({ length: 11 }, (_, i) => i);

function Meter({ value }: { value: number }) {
  const angle =
    -46 +
    92 *
      Math.max(
        0,
        Math.min(1, 1 + (20 * Math.log10(Math.max(value, 0.001))) / 26),
      );
  return (
    <div className="vu">
      <MeterFace angle={angle} shadow />
    </div>
  );
}

function Wave({
  samples,
  player,
  duration,
  lang,
}: {
  samples: number[];
  player: MusicPlayer;
  duration: number;
  lang: "zh" | "en";
}) {
  const { track, seconds } = player.state;
  const id = useId();
  const flag = useRef<HTMLButtonElement>(null);
  const mark = track.highlight ?? track.cue;
  const start = mark !== undefined && mark < duration ? mark / duration : null;
  const span = Math.min(1 - (start ?? 0), 8 / duration);
  useEffect(() => {
    if (flag.current && start !== null) {
      flag.current.style.left = `${100 * start}%`;
      flag.current.style.width = `${100 * span}%`;
    }
  }, [start, span]);
  const bars = useMemo(() => {
    const n = Math.min(samples.length, Math.ceil(duration * 10));
    const width = 84;
    const peaks = Array.from({ length: width }, (_, i) => {
      const a = Math.floor((i * n) / width),
        b = Math.ceil(((i + 1) * n) / width);
      return Math.max(0, ...samples.slice(a, b));
    });
    const max = Math.max(0.01, ...peaks);
    return peaks
      .map((p, i) => {
        const h = Math.max(1, (p / max) ** 1.5 * 40);
        return `M${i * 5 + 2} ${56 - h}v${2 * h}`;
      })
      .join(" ");
  }, [samples, duration]);
  const x = 420 * Math.min(1, seconds / duration);
  // On touch screens the range only drags from its thumb, so music.css lets
  // the press fall through to the wave, which takes it from anywhere.
  // Only the pointer that pressed first may move or end the drag.
  const press = useRef<{
    id: number;
    x: number;
    y: number;
    dragging: boolean;
  } | null>(null);
  const mine = (e: React.PointerEvent) =>
    press.current?.id === e.pointerId ? press.current : null;
  function release(e: React.PointerEvent) {
    if (mine(e)) press.current = null;
  }
  function jump(e: React.PointerEvent<HTMLDivElement>) {
    const { left, width } = e.currentTarget.getBoundingClientRect();
    const at = ((e.clientX - left) / width) * duration;
    player.seek(Math.max(0, Math.min(at, duration - 0.05)));
  }
  return (
    <div className="wavebox">
      <div
        className="wave"
        onPointerDown={(e) => {
          const range = (e.target as Element).tagName === "INPUT";
          if (range || !e.isPrimary || e.button !== 0) return;
          // A mouse is primary too, even while a finger is already dragging.
          if (press.current && !mine(e)) return;
          const { pointerId: id, clientX: x, clientY: y } = e;
          press.current = { id, x, y, dragging: false };
        }}
        onPointerMove={(e) => {
          const from = mine(e);
          if (!from) return;
          if (!from.dragging) {
            const dx = Math.abs(e.clientX - from.x);
            const dy = Math.abs(e.clientY - from.y);
            if (dx < 8 && dy < 8) return;
            // A vertical swipe scrolls the page and leaves the song alone.
            if (dy >= dx) {
              press.current = null;
              return;
            }
            from.dragging = true;
            e.currentTarget.setPointerCapture(e.pointerId);
          }
          jump(e);
        }}
        onPointerUp={(e) => {
          if (mine(e)) jump(e);
          release(e);
        }}
        onPointerCancel={release}
        // Without capture yet, a mouse let go outside sends no pointerup here.
        onPointerLeave={(e) => {
          if (!mine(e)?.dragging) release(e);
        }}
        onLostPointerCapture={(e) => {
          if (e.target === e.currentTarget) release(e);
        }}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 420 100"
          preserveAspectRatio="none"
        >
          <defs>
            <clipPath id={id}>
              <rect width={x} height="100" />
            </clipPath>
          </defs>
          <path d={bars} stroke="#1b231e" strokeWidth="3" opacity=".42" />
          <path
            d={bars}
            stroke="#1b231e"
            strokeWidth="3"
            clipPath={`url(#${id})`}
          />
          {start !== null && (
            <rect
              fill="#8e2f1a"
              opacity=".22"
              x={420 * start}
              width={420 * span}
              height="100"
            />
          )}
          <path d={`M${x} 6V100`} stroke="#1b231e" strokeWidth="2.5" />
        </svg>
        <input
          id="wave"
          aria-label={lang === "zh" ? "播放位置" : "Playback position"}
          type="range"
          min="0"
          max={duration}
          step="0.01"
          value={Math.min(seconds, duration)}
          aria-valuetext={`${clock(seconds)} / ${clock(duration)}`}
          onChange={(e) =>
            player.seek(
              Math.min(+e.currentTarget.value, Math.max(0, duration - 0.05)),
            )
          }
          onKeyDown={(e) => {
            if (
              ["ArrowRight", "ArrowUp", "ArrowLeft", "ArrowDown"].includes(
                e.key,
              )
            ) {
              e.preventDefault();
              player.seek(
                Math.max(
                  0,
                  Math.min(
                    duration - 0.05,
                    seconds +
                      (["ArrowRight", "ArrowUp"].includes(e.key) ? 5 : -5),
                  ),
                ),
              );
            }
          }}
        />
      </div>
      {start !== null && mark !== undefined && (
        <button
          ref={flag}
          type="button"
          className="flag"
          id="flag"
          onClick={() => player.seek(mark, true)}
          aria-label={lang === "zh" ? "跳到標記處" : "Jump to marker"}
        >
          <i />
        </button>
      )}
    </div>
  );
}

function Volume({ player, lang }: Pick<Transport, "player" | "lang">) {
  const turn = useRef<HTMLSpanElement>(null);
  const { volume } = player.state;
  const [fixed, setFixed] = useState(false);
  const rotation = useRef<{ angle: number; volume: number } | null>(null);
  function angle(e: React.PointerEvent<HTMLInputElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    return (
      (Math.atan2(
        e.clientX - rect.left - rect.width / 2,
        rect.top + rect.height / 2 - e.clientY,
      ) *
        180) /
      Math.PI
    );
  }
  useEffect(() => {
    setFixed(typeof AudioContext === "undefined");
  }, []);
  useEffect(() => {
    if (turn.current)
      turn.current.style.transform = `rotate(${-135 + 270 * volume}deg)`;
  }, [volume]);
  return (
    <div className="volbox" hidden={fixed}>
      <div className="knob">
        <svg className="ticks" viewBox="0 0 120 120" aria-hidden="true">
          {ticks.map((i) => (
            <path
              key={i}
              d={i % 5 ? "M60 13v-6" : "M60 13v-10"}
              stroke="#2a1c10"
              strokeWidth={i % 5 ? 1.6 : 2.6}
              transform={`rotate(${-135 + 27 * i} 60 60)`}
            />
          ))}
        </svg>
        <span className="cap3d" />
        <span className="turn" ref={turn}>
          <i />
        </span>
        <input
          type="range"
          min="0"
          max="100"
          id="knob"
          aria-label={lang === "zh" ? "音量" : "Volume"}
          value={Math.round(volume * 100)}
          onChange={(e) => player.setVolume(+e.currentTarget.value / 100)}
          onPointerDown={(e) => {
            e.preventDefault();
            e.currentTarget.focus({ preventScroll: true });
            e.currentTarget.setPointerCapture(e.pointerId);
            rotation.current = { angle: angle(e), volume };
          }}
          onPointerMove={(e) => {
            if (!rotation.current) return;
            const a = angle(e);
            const change = ((a - rotation.current.angle + 540) % 360) - 180;
            const value = Math.max(
              0,
              Math.min(1, rotation.current.volume + change / 270),
            );
            rotation.current = { angle: a, volume: value };
            player.setVolume(value);
          }}
          onLostPointerCapture={() => {
            rotation.current = null;
          }}
        />
      </div>
    </div>
  );
}

function Lever({
  player,
  lang,
  mini = false,
}: Pick<Transport, "player" | "lang"> & { mini?: boolean }) {
  const { track, side } = player.state;
  const vocal = track.comparison === "vocal" && !!track.vocalId;
  const after = side !== "before",
    enabled = comparable(track);
  const beforeTitle = vocal
    ? lang === "zh"
      ? "原始"
      : "Raw"
    : lang === "zh"
      ? "混音前"
      : "Before";
  const afterTitle = vocal
    ? side === "after"
      ? lang === "zh"
        ? "完成版"
        : "Finished"
      : lang === "zh"
        ? "處理後"
        : "Processed"
    : lang === "zh"
      ? "混音後"
      : "After";
  const move = (to: boolean) =>
    player.switchSide(to ? (vocal ? "vocal" : "after") : "before");
  const origin = useRef<[number, number] | null>(null);
  const drag = useRef(false);
  const label = lang === "zh" ? "切換處理前後" : "Compare before and after";
  if (mini)
    return (
      <button
        type="button"
        id="rock"
        className="rock"
        role="switch"
        aria-checked={after}
        aria-label={label}
        disabled={!enabled}
        onClick={() => move(!after)}
      >
        <i />
        <span id="rockA">{beforeTitle}</span>
        <span id="rockB">{afterTitle}</span>
      </button>
    );
  return (
    <>
      <button
        type="button"
        className="lever"
        id="lever"
        role="switch"
        aria-checked={after}
        aria-label={label}
        disabled={!enabled}
        onPointerDown={(e) => {
          origin.current = [e.clientX, e.clientY];
          drag.current = false;
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerCancel={() => {
          origin.current = null;
        }}
        onPointerUp={(e) => {
          if (!origin.current) return;
          const [x, y] = origin.current;
          origin.current = null;
          const delta = window.matchMedia(
            "(max-width:899px),(max-height:500px) and (max-width:1000px)",
          ).matches
            ? e.clientX - x
            : y - e.clientY;
          if (Math.abs(delta) > 12) {
            drag.current = true;
            const direction = delta > 0;
            if (direction !== after) move(direction);
          }
        }}
        onClick={(e) => {
          if (!drag.current || !e.detail) move(!after);
        }}
        onKeyDown={(e) => {
          if (
            ["ArrowRight", "ArrowUp", "ArrowLeft", "ArrowDown"].includes(e.key)
          ) {
            e.preventDefault();
            const target = ["ArrowRight", "ArrowUp"].includes(e.key);
            if (!e.repeat && target !== after) move(target);
          }
        }}
      >
        <Screws />
        <span className={`end after${after ? " on" : ""}`} id="endB">
          {afterTitle}
        </span>
        <span className={`end before${after ? "" : " on"}`} id="endA">
          {beforeTitle}
        </span>
        <svg
          className="scale"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {Array.from({ length: 17 }, (_, i) => 21.5 + i * 3.56).map((y) => (
            <path
              key={y}
              d={`M36 ${y}h2.2M61.8 ${y}h2.2`}
              stroke="#cfc5b6"
              strokeOpacity=".65"
              strokeWidth=".45"
            />
          ))}
        </svg>
        <i className="slot" />
        <i className="shank" />
        <i className="gshadow" />
        <span className="grip">
          <i className="ribs" />
          <i className="shade" />
        </span>
        <i className="latch" />
      </button>
      {vocal && enabled && (
        <button
          className="key band"
          id="band"
          type="button"
          aria-pressed={side === "after"}
          onClick={() =>
            player.switchSide(side === "after" ? "vocal" : "after")
          }
        >
          <span className="face">
            <b>{lang === "zh" ? "伴奏" : "Backing"}</b>
          </span>
        </button>
      )}
      <div className="cover" aria-hidden="true">
        <Screws />
      </div>
    </>
  );
}

function Screws({ prefix = "p" }: { prefix?: string }) {
  return (
    <>
      {[1, 2, 3, 4].map((i) => (
        <i key={i} className={`screw ${prefix}${i}`} />
      ))}
    </>
  );
}

function Control({
  player,
  lang,
  id,
}: {
  player: MusicPlayer | null;
  lang: "zh" | "en";
  id: "prev" | "next" | "play" | "miniPlay" | "miniNext";
}) {
  const play = id === "play" || id === "miniPlay";
  const on =
    player?.state.status === "playing" || player?.state.status === "loading";
  const title = play
    ? on
      ? lang === "zh"
        ? "暫停"
        : "Pause"
      : lang === "zh"
        ? "播放"
        : "Play"
    : id === "prev"
      ? lang === "zh"
        ? "上一首"
        : "Previous"
      : lang === "zh"
        ? "下一首"
        : "Next";
  return (
    <button
      type="button"
      className={`key ${play ? (on ? "is-on" : "") : id === "miniNext" ? "" : "step"}${id === "play" ? " playkey" : ""}`}
      id={id}
      disabled={!player}
      title={title}
      aria-label={title}
      aria-pressed={play ? on : undefined}
      onClick={() =>
        play
          ? player?.toggle()
          : id === "prev"
            ? player?.previous()
            : player?.next()
      }
    >
      <span className="face">
        <svg viewBox="0 0 40 40" aria-hidden="true">
          {play ? (
            <>
              <path className="i-play" d="M12 7.5 33 20 12 32.5z" />
              <path
                className="i-pause"
                d="M11 8h6.5v24H11zM22.5 8H29v24h-6.5z"
              />
            </>
          ) : (
            <path d="M8 8.5 25 20 8 31.5zM27 9h5v22h-5z" />
          )}
        </svg>
      </span>
    </button>
  );
}

function Mini({
  player,
  only,
  lang,
  message,
  duration,
}: Transport & { message: string; duration: number }) {
  const { seconds, track, status } = player.state;
  const [visible, setVisible] = useState(false);
  const bar = useRef<HTMLElement>(null);
  useEffect(() => {
    const intersecting = new Set<Element>();
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) intersecting.add(entry.target);
        else intersecting.delete(entry.target);
      }
      setVisible(!intersecting.size);
    });
    for (const target of document.querySelectorAll(
      ".chassis,#yt,#video,#contact,.kfoot",
    ))
      observer.observe(target);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (bar.current)
      bar.current.style.transform = `scaleX(${seconds / duration})`;
  }, [seconds, duration]);
  const show = visible && status !== "idle";
  return (
    <aside
      id="mini"
      className={`mini paint${show ? " show" : ""}${only ? " one" : ""}${comparable(track) ? "" : " solo"}`}
      inert={!show}
      aria-label={lang === "zh" ? "跟隨播放器" : "Mini player"}
    >
      <Control id="miniPlay" player={player} lang={lang} />
      <a className="mini-lcd" href="#machine">
        <b id="miniName">{track.title[lang]}</b>
        <span id="miniMsg">{message}</span>
        <i className="bar">
          <i ref={bar} id="miniBar" />
        </i>
      </a>
      {!only && <Control id="miniNext" player={player} lang={lang} />}
      <Lever player={player} lang={lang} mini />
    </aside>
  );
}

export function Machine({
  player,
  only,
  lang,
  analysis,
  heading,
  works,
}: Omit<Transport, "player"> & {
  player: MusicPlayer | null;
  analysis: Analysis;
  heading: string;
  works: boolean;
}) {
  const mark = useMark();
  const { track, side, seconds, status, volume } = player?.state ?? {
    track: null,
    side: "after" as const,
    seconds: 0,
    status: "idle",
    volume: 0,
  };
  const data = analysis[track?.[`${side}Id`] ?? ""];
  const samples = data?.waveform ?? [];
  const duration =
    player?.state.duration ||
    Math.min(track?.end ?? Infinity, (data?.durationMs ?? 0) / 1000) ||
    (player ? 1 : 0);
  const i = Math.floor(seconds * 10);
  const peak = status === "playing" ? (samples[i] ?? 0) * volume : 0;
  const average =
    status === "playing"
      ? (samples
          .slice(Math.max(0, i - 4), i + 1)
          .reduce((sum, n) => sum + n, 0) /
          5) *
        volume
      : 0;
  const message =
    status === "error"
      ? lang === "zh"
        ? "播放失敗，請重試"
        : "Retry playback"
      : status === "loading"
        ? lang === "zh"
          ? "載入中"
          : "Loading"
        : "";
  return (
    <section
      className="hero"
      aria-labelledby="h1"
      {...mark("section:home:machine")}
    >
      <h1 className="sr" id="h1">
        {heading}
      </h1>
      <div
        className={`machine${only ? " one" : ""}${track && comparable(track) ? "" : " single"}`}
        id="machine"
        tabIndex={-1}
      >
        <i className="cast" aria-hidden="true" />
        <i className="foot l" />
        <i className="foot r" />
        <div className="cart" aria-hidden="true">
          <b />
        </div>
        <i className="lip" />
        <div className="chassis paint">
          <Screws prefix="s" />
          <i className="bezel" aria-hidden="true" />
          <div className="lcd">
            <div className="lcd-top">
              <b id="lcdName" title={track?.title[lang]}>
                {track?.title[lang] ??
                  (lang === "zh" ? "尚無試聽" : "No audio available")}
              </b>
              <span id="lcdMsg" role="status">
                {message}
              </span>
              <span className="num" id="lcdTime">
                {clock(seconds)} / {clock(Math.round(duration))}
              </span>
            </div>
            {player ? (
              <Wave
                samples={samples}
                player={player}
                duration={duration}
                lang={lang}
              />
            ) : (
              <div className="wavebox" aria-hidden="true">
                <div className="wave">
                  <svg
                    viewBox="0 0 100 40"
                    preserveAspectRatio="none"
                    aria-hidden="true"
                  >
                    <path
                      d="M0 20h100"
                      stroke="#1b231e"
                      opacity=".5"
                      strokeDasharray=".6 .6"
                    />
                  </svg>
                </div>
              </div>
            )}
          </div>
          <div className="vus" aria-hidden="true">
            <Meter value={peak} />
            <Meter value={average} />
          </div>
          <div className="playbox">
            <Control player={player} lang={lang} id="play" />
          </div>
          {!only && (
            <div className="keys">
              <Control player={player} lang={lang} id="prev" />
              <Control player={player} lang={lang} id="next" />
            </div>
          )}
          {player ? (
            <>
              <Volume player={player} lang={lang} />
              <Lever player={player} lang={lang} />
            </>
          ) : (
            <>
              <div className="volbox" aria-hidden="true">
                <div className="knob">
                  <span className="cap3d" />
                  <span className="turn">
                    <i />
                  </span>
                </div>
              </div>
              <div className="lever" aria-hidden="true">
                <Screws />
                <i className="slot" />
                <i className="shank" />
                <span className="grip">
                  <i className="ribs" />
                  <i className="shade" />
                </span>
              </div>
              <div className="cover" aria-hidden="true">
                <Screws />
              </div>
            </>
          )}
        </div>
      </div>
      {works && (
        <div className="under">
          <a
            className="cap nextcap"
            href="#works"
            aria-label={lang === "zh" ? "往下看" : "Scroll down"}
          >
            <span>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 4v15M5 12.5l7 7 7-7" />
              </svg>
            </span>
          </a>
        </div>
      )}
      {player && (
        <Mini
          player={player}
          lang={lang}
          only={only}
          message={message}
          duration={duration}
        />
      )}
    </section>
  );
}
