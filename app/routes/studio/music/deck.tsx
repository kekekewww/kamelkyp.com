import { useRef, useState } from "react";
import { Link, useLoaderData } from "react-router";
import { DeckPanel } from "../../../components/deck/panel";
import css from "../../../components/deck/panel.css?url";
import type { DeckTrack } from "../../../components/deck/player";
import { StudioPage } from "../../../components/studio/shell/studio-page";
import { useStudioSession } from "../../../components/studio/ui/studio-session";
import { withOwner } from "../../../lib/cms/studio/auth.server";
import { studioFetch } from "../../../lib/cms/studio/session.client";
import { TrackSchema } from "../../../lib/deck/schema";
import { analysisFor, readDraft } from "../../../lib/deck/store.server";
export const links = () => [{ rel: "stylesheet", href: css }];
export const loader = withOwner(async ({ db }) => {
  const draft = await readDraft(db);
  return { draft, analysis: await analysisFor(db, draft.site) };
});
export default function Deck() {
  const { draft, analysis } = useLoaderData<typeof loader>();
  const { csrfToken, setToken } = useStudioSession();
  const [current, setCurrent] = useState(draft);
  const peaks = useRef<Record<string, number[]>>(
    Object.fromEntries(
      Object.entries(analysis).map(([id, a]) => [id, a.waveform]),
    ),
  );
  async function send<T>(path: string, init: RequestInit): Promise<T> {
    const response = await studioFetch(`/api/studio/deck${path}`, {
      ...init,
      csrfToken,
      onToken: setToken,
    });
    if (response.status === 409 && !path && init.method === "POST") {
      // Keep the mounted file queue and its completed uploads. Never replay
      // the rejected write without showing the latest draft to the owner.
      const latest = await send<typeof draft & { analysis: typeof analysis }>(
        "",
        { method: "GET" },
      );
      for (const [id, meta] of Object.entries(latest.analysis))
        peaks.current[id] = meta.waveform;
      setCurrent({
        site: latest.site,
        revision: latest.revision,
        publishedId: latest.publishedId,
      });
      throw new Error("另一分頁已更新，已讀取最新草稿。請確認清單後再試。");
    }
    if (!response.ok) throw new Error("操作未完成，請確認檔案與登入狀態。");
    return response.json();
  }
  const tracks: DeckTrack[] = current.site.home.tracks.flatMap((t) =>
    t.source === "file" && t.afterId
      ? [
          {
            id: t.id,
            title: t.title.zh,
            playable: t.playable,
            beforeId: t.beforeId,
            afterId: t.afterId,
            waveform: peaks.current[t.afterId],
            beforeWaveform: t.beforeId ? peaks.current[t.beforeId] : undefined,
          },
        ]
      : [],
  );
  async function saveMany(changes: DeckTrack[]) {
    const site = structuredClone(current.site);
    for (const t of changes) {
      const existing = site.home.tracks.find((item) => item.id === t.id);
      if (existing) existing.playable = t.playable;
      else
        site.home.tracks.push(
          TrackSchema.parse({
            id: t.id,
            title: { zh: t.title, en: t.title },
            beforeId: t.beforeId,
            afterId: t.afterId,
            playable: t.playable,
            comparison: t.beforeId ? "mix" : "none",
          }),
        );
    }
    setCurrent(
      await send<typeof draft>("", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ op: "save", revision: current.revision, site }),
      }),
    );
  }
  return (
    <StudioPage
      title="前後試聽"
      breadcrumb={<Link to="/studio/music">音樂</Link>}
      status="草稿"
    >
      <p>新增歌曲只會存入草稿。停播立即生效，重新開放須再發布。</p>
      <DeckPanel
        tracks={tracks}
        saveMany={saveMany}
        ticket={(id, side, signal) =>
          send("/audio", {
            signal,
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id, side }),
          })
        }
        upload={async (file, meta) => {
          const encoded = btoa(
            meta.waveform
              .map((p) => String.fromCharCode(Math.round(p * 255)))
              .join(""),
          );
          const { id } = await send<{ id: string }>("/audio", {
            method: "PUT",
            body: file,
            headers: {
              "Content-Type": file.type,
              "X-Peaks": encoded,
              "X-Volume": String(meta.volume),
              "X-Duration-Ms": String(meta.durationMs),
            },
          });
          peaks.current[id] = meta.waveform;
          return id;
        }}
      />
    </StudioPage>
  );
}
