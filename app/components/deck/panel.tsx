import { useEffect, useRef, useState } from "react";
import { acceptAttribute } from "../../lib/cms/media/signatures";
import { formatDuration } from "../../lib/cms/media/summary";
import { roomFor } from "./level";
import { ConvertError, type Job } from "./lossless";
import {
  DeckPlayer,
  type DeckTrack,
  idle,
  prepareAudio,
  type Ticket,
} from "./player";

export type { DeckTrack } from "./player";

export interface DeckPanelProps {
  tracks: DeckTrack[];
  upload: (
    file: File,
    metadata: { durationMs: number; volume: number; waveform: number[] },
  ) => Promise<string>;
  saveMany: (tracks: DeckTrack[]) => Promise<void>;
  ticket: Ticket;
}

interface Pending {
  id: string;
  title: string;
  after: File;
  before?: File;
}

const time = (seconds: number) => formatDuration(seconds * 1000) ?? "00:00";
const accept = acceptAttribute("audio");

function Waveform({ samples }: { samples: number[] }) {
  const width = Math.min(samples.length, 180);
  if (!width) return null;
  const bars = Array.from({ length: width }, (_, i) => {
    const first = Math.floor((i * samples.length) / width);
    const last = Math.floor(((i + 1) * samples.length) / width);
    const peak = Math.max(0.02, ...samples.slice(first, last)) * 20;
    return `M${i * 2 + 1},${20 - peak}v${2 * peak}`;
  });
  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${width * 2} 40`}
      preserveAspectRatio="none"
    >
      <path stroke="currentColor" d={bars.join(" ")} />
    </svg>
  );
}

export function DeckPanel({
  tracks,
  upload,
  saveMany,
  ticket,
}: DeckPanelProps) {
  const [queue, setQueue] = useState<Pending[]>([]);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState(idle);
  const [player] = useState(() => new DeckPlayer(setState));
  const uploaded = useRef(
    new WeakMap<
      File,
      { id: string; lufs: number; held: boolean; pair: File[] }
    >(),
  );
  /** Not one that was turned down for a version that is no longer with it. */
  function usable(file: File, pair: File[]) {
    const done = uploaded.current.get(file);
    const same =
      done?.pair.length === pair.length &&
      pair.every((other) => done.pair.includes(other));
    return done && (!done.held || same) ? done : undefined;
  }
  const [converted, setConverted] = useState<number | null>(null);
  const stopping = useRef<AbortController | null>(null);
  const active = tracks.find((t) => t.id === state.id && t.playable);
  useEffect(() => () => player.stop(), [player]);
  useEffect(() => {
    if (state.id && !active) player.stop();
  }, [state.id, active, player]);

  /** `pair` is every file of one song; they are kept equally loud. */
  async function store(file: File, pair: File[], ceiling?: Job["ceiling"]) {
    const existing = usable(file, pair);
    if (existing) return existing.id;
    const prepared = await prepareAudio(file, {
      signal: stopping.current?.signal,
      progress: setConverted,
      ceiling,
      partners: async () =>
        pair.flatMap((other) => {
          const done = other !== file && usable(other, pair);
          return done
            ? [{ name: other === pair[0] ? "完成版" : "處理前", ...done }]
            : [];
        }),
    });
    const id = await upload(prepared.file, prepared.metadata);
    const { lufs, held } = prepared;
    uploaded.current.set(file, { id, lufs, held, pair });
    return id;
  }

  function change(id: string, patch: Partial<Pending>) {
    setQueue((items) =>
      items.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    );
  }

  function remove(id: string) {
    setQueue((items) => items.filter((item) => item.id !== id));
  }

  async function add() {
    setBusy(true);
    stopping.current = new AbortController();
    try {
      const additions: DeckTrack[] = [];
      for (const [index, item] of queue.entries()) {
        setNotice(`分析並上傳 ${index + 1} / ${queue.length}`);
        const pair = item.before ? [item.after, item.before] : [item.after];
        let ceiling: Job["ceiling"];
        // One at a time, as each decodes a whole song into memory.
        if (pair.length > 1 && !pair.every((file) => usable(file, pair)))
          for (const [i, file] of pair.entries()) {
            const lufs = await roomFor(file);
            if (!ceiling || lufs < ceiling.lufs)
              ceiling = { name: i ? "處理前" : "完成版", lufs };
          }
        const afterId = await store(item.after, pair, ceiling);
        const beforeId = item.before
          ? await store(item.before, pair, ceiling)
          : null;
        additions.push({
          id: item.id,
          title: item.title.trim(),
          afterId,
          beforeId,
          playable: true,
        });
      }
      await saveMany(additions);
      setQueue([]);
      setNotice("已加入歌曲草稿。");
    } catch (error) {
      setNotice(
        error instanceof ConvertError ||
          (error instanceof Error &&
            (error.message.startsWith("請選擇支援") ||
              error.message.startsWith("另一分頁")))
          ? error.message
          : "未能加入歌曲。請檢查音檔格式、長度或登入狀態，再重試。未完成的項目已保留。",
      );
    } finally {
      setBusy(false);
    }
  }

  async function togglePlayable(track: DeckTrack) {
    setBusy(true);
    if (track.id === state.id) player.stop();
    try {
      const { id, title, beforeId, afterId, playable } = track;
      await saveMany([{ id, title, beforeId, afterId, playable: !playable }]);
      setNotice(
        playable ? "已關閉播放。" : "已開啟草稿試聽，發布後才會恢復公開播放。",
      );
    } catch (error) {
      setNotice(
        error instanceof Error && error.message.startsWith("另一分頁")
          ? error.message
          : "未能變更播放設定，請確認登入狀態與草稿版本。",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="deck-panel">
      <section aria-label="新增歌曲" className="deck-import">
        <label>
          完成版音檔（可多選）
          <input
            disabled={busy}
            type="file"
            accept={accept}
            multiple
            onChange={(e) => {
              const items = Array.from(
                e.currentTarget.files ?? [],
                (after) => ({
                  id: crypto.randomUUID(),
                  title: after.name.replace(/\.[^.]+$/, "").slice(0, 200),
                  after,
                }),
              );
              setQueue((previous) => [...previous, ...items]);
              setNotice("");
              e.currentTarget.value = "";
            }}
          />
        </label>
        <p className="studio-hint">
          每檔最多 95 MB、1 小時。加入前請確認曲名不含個人資料。
        </p>
        {queue.map((item) => (
          <div key={item.id} className="deck-line">
            <label>
              曲名
              <input
                type="text"
                className="studio-input"
                maxLength={200}
                disabled={busy}
                value={item.title}
                onChange={(e) =>
                  change(item.id, { title: e.currentTarget.value })
                }
              />
            </label>
            <label>
              處理前音檔（選填）
              <input
                disabled={busy}
                type="file"
                accept={accept}
                onChange={(e) =>
                  change(item.id, { before: e.currentTarget.files?.[0] })
                }
              />
            </label>
            <button
              className="studio-btn studio-btn--ghost"
              type="button"
              onClick={() => remove(item.id)}
              disabled={busy}
            >
              移除
            </button>
          </div>
        ))}
        {queue.length > 0 && (
          <button
            className="studio-btn studio-btn--primary"
            type="button"
            disabled={busy || queue.some((item) => !item.title.trim())}
            onClick={add}
          >
            加入 {queue.length} 首草稿
          </button>
        )}
      </section>
      <div role="status">
        {converted === null
          ? notice
          : `正在轉成較小的檔… ${Math.floor(converted * 100)}%`}
      </div>
      {converted !== null && (
        <button
          className="studio-btn studio-btn--ghost"
          type="button"
          onClick={() => stopping.current?.abort()}
        >
          取消轉檔
        </button>
      )}
      <section aria-label="歌曲清單" className="deck-list">
        {!tracks.length && (
          <p className="studio-hint">尚無歌曲。加入音檔後即可試聽。</p>
        )}
        {tracks.map((track) => {
          const selected = active?.id === track.id;
          const waveform =
            state.side === "before" ? track.beforeWaveform : track.waveform;
          return (
            <article key={track.id} className="deck-song">
              <div className="deck-line">
                <h3>{track.title}</h3>
                <label className="deck-check">
                  <input
                    type="checkbox"
                    checked={track.playable}
                    disabled={busy}
                    onChange={() => togglePlayable(track)}
                  />
                  可以播放
                </label>
                <button
                  type="button"
                  className="studio-btn studio-btn--primary"
                  disabled={!track.playable || busy}
                  aria-busy={selected && state.loading}
                  onClick={() => player.toggle(track, ticket)}
                >
                  {!track.playable
                    ? "已停播"
                    : selected && state.loading
                      ? "載入中"
                      : selected && state.playing
                        ? "暫停"
                        : selected
                          ? "播放"
                          : "試聽"}
                </button>
              </div>
              {selected && (
                <div className="deck-transport">
                  <div className="deck-line">
                    {track.beforeId &&
                      (["before", "after"] as const).map((side) => (
                        <button
                          type="button"
                          key={side}
                          className={`studio-btn studio-btn--${state.side === side ? "primary" : "secondary"}`}
                          aria-pressed={state.side === side}
                          disabled={busy}
                          onClick={() => {
                            if (state.side !== side)
                              void player.select(track, side, ticket);
                          }}
                        >
                          {side === "before" ? "處理前" : "完成版"}
                        </button>
                      ))}
                    <span>
                      {time(state.seconds)} / {time(state.duration)}
                    </span>
                  </div>
                  {waveform && <Waveform samples={waveform} />}
                  <input
                    type="range"
                    min={0}
                    max={state.duration}
                    step="0.01"
                    value={state.seconds}
                    aria-label="播放進度"
                    aria-valuetext={time(state.seconds)}
                    disabled={!state.duration || busy}
                    onChange={(e) =>
                      player.seek(track, e.currentTarget.valueAsNumber, ticket)
                    }
                  />
                  <div role="status">{state.message}</div>
                </div>
              )}
            </article>
          );
        })}
      </section>
    </div>
  );
}
