import { extractMediaMetadata } from "../../lib/cms/media/metadata.client";
import {
  SessionExpiredError,
  studioFetch,
  studioSessionExpired,
} from "../../lib/cms/studio/session.client";
import { decodeSong, measure, roomFor } from "../deck/level";
import type { Job } from "../deck/lossless";
import type { Analysis } from "../deck/music-controls";
import { prepareAudio, type Ticket } from "../deck/player";
import {
  preflightUpload,
  UploadFailure,
  uploadFile,
} from "../studio/media/upload-client";
import { Expired, Offline, type Send } from "./store";

export type Uploaded = {
  id: string;
  durationMs: number;
  lufs?: number;
  /** Turned down to match another version, so wrong on its own. */
  held?: boolean;
};
/**
 * Uploads for the draft. No request carries the original file name: it can
 * hold a singer's or a client's name, and picture names end up in an address.
 * Every method throws an Error whose message can be shown to the owner.
 */
export type Files = {
  audio: (file: File, job?: Job) => Promise<Uploaded>;
  /** How loud a picked file may end up, to agree before uploading a pair. */
  room: (file: File) => Promise<number>;
  /** Loudness of a stored version, or null when it cannot be measured. */
  loudness: (
    track: string,
    side: "before" | "after" | "vocal",
    id: string,
  ) => Promise<number | null>;
  video: (file: File) => Promise<Uploaded>;
  picture: (file: File) => Promise<{ id: string }>;
  /** For DeckPlayer: plays the saved draft, so flush the store first. */
  ticket: Ticket;
};

const FAILED = "沒有傳上去。請確認網路和登入狀態，再試一次。";

export function createSend(session: {
  token: () => string;
  setToken: (token: string) => void;
}): Send {
  return async (path, init = {}) => {
    try {
      return await studioFetch(`/api/studio/deck${path}`, {
        ...init,
        csrfToken: session.token(),
        onToken: session.setToken,
      });
    } catch (error) {
      if (init.signal?.aborted) throw error;
      if (error instanceof SessionExpiredError) throw new Expired();
      // Access answers with a redirect to its login host, which fetch blocks.
      throw (await studioSessionExpired()) ? new Expired() : new Offline();
    }
  };
}

function reason(error: unknown): Error {
  if (error instanceof Expired)
    return new Error("登入過期了。重新登入後再傳一次。");
  if (error instanceof Offline) return new Error(FAILED);
  return error instanceof Error && /[\u3400-\u9fff]/.test(error.message)
    ? error
    : new Error(FAILED);
}

export function createFiles(
  send: Send,
  session: { token: () => string; setToken: (token: string) => void },
  known: (analysis: Analysis) => void,
): Files {
  async function put(file: File, headers: Record<string, string>) {
    const response = await send("/audio", {
      method: "PUT",
      body: file,
      headers,
    });
    if (response.status === 413 || response.status === 415)
      throw new Error("這個檔案太大，或不是支援的格式。每個檔案最大 95 MB。");
    if (!response.ok) throw new Error(FAILED);
    return ((await response.json()) as { id: string }).id;
  }
  /** Measured levels by stored file. */
  const levels = new Map<string, number>();
  /** The whole of a stored song; the server hands it out a part at a time. */
  async function download(url: string) {
    const parts: Blob[] = [];
    for (let from = 0, size = 1; from < size; ) {
      const response = await fetch(url, {
        headers: { Range: `bytes=${from}-` },
        cache: "no-store",
      });
      const range = /bytes (\d+)-(\d+)\/(\d+)/.exec(
        response.headers.get("Content-Range") ?? "",
      );
      if (response.status !== 206 || !range) throw new Error(FAILED);
      parts.push(await response.blob());
      from = Number(range[2]) + 1;
      size = Number(range[3]);
    }
    return new Blob(parts);
  }
  const self: Files = {
    async room(file) {
      try {
        return await roomFor(file);
      } catch (error) {
        throw reason(error);
      }
    },
    async loudness(track, side, id) {
      const known = levels.get(id);
      if (known !== undefined) return known;
      try {
        const { url } = await self.ticket(track, side);
        const { lufs } = await measure(await decodeSong(await download(url)));
        levels.set(id, lufs);
        return lufs;
      } catch {
        return null;
      }
    },
    async audio(file, job) {
      try {
        const {
          file: ready,
          metadata: meta,
          lufs,
          held,
        } = await prepareAudio(file, job);
        const id = await put(ready, {
          "Content-Type": ready.type,
          "X-Peaks": btoa(
            meta.waveform
              .map((peak) => String.fromCharCode(Math.round(peak * 255)))
              .join(""),
          ),
          "X-Volume": String(meta.volume),
          "X-Duration-Ms": String(meta.durationMs),
        });
        levels.set(id, lufs);
        known({ [id]: meta });
        return { id, durationMs: meta.durationMs, lufs, held };
      } catch (error) {
        throw reason(error);
      }
    },
    async video(file) {
      try {
        const check = preflightUpload(file, "video");
        if (!check.ok)
          throw new Error(
            "影片要用 MP4 或 WebM，最大 95 MB。長的影片請放 YouTube。",
          );
        const { durationMs } = await extractMediaMetadata(file, "video");
        if (!durationMs || durationMs > 3600000)
          throw new Error("讀不到這支影片的長度，或超過一小時。");
        const id = await put(file, {
          "Content-Type": check.mimeType,
          "X-Duration-Ms": String(durationMs),
        });
        return { id, durationMs };
      } catch (error) {
        throw reason(error);
      }
    },
    async picture(file) {
      const check = preflightUpload(file, "image");
      if (!check.ok)
        throw new Error("圖片要用 JPEG、PNG、WebP、AVIF 或 GIF，最大 20 MB。");
      const extension = check.mimeType.split("/")[1].replace("jpeg", "jpg");
      const renamed = new File([file], `${crypto.randomUUID()}.${extension}`, {
        type: check.mimeType,
      });
      try {
        const asset = await uploadFile(
          {
            file: renamed,
            mimeType: check.mimeType,
            metadata: await extractMediaMetadata(renamed, "image"),
            title: { zh: "網頁圖片", en: "Page picture" },
            alt: { zh: "", en: "" },
            kind: "image",
          },
          { csrfToken: session.token(), onToken: session.setToken },
        );
        return { id: asset.id };
      } catch (error) {
        throw error instanceof UploadFailure && error.code === "session_expired"
          ? new Error("登入過期了。重新登入後再傳一次。")
          : new Error(FAILED);
      }
    },
    async ticket(id, side, signal) {
      const response = await send("/audio", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, side }),
        signal,
      });
      if (!response.ok) throw new Error("現在不能播放。");
      return response.json();
    },
  };
  return self;
}
