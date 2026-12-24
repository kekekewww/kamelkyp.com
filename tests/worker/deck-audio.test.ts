import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import {
  issueTicket,
  serveAudio,
  uploadAudio,
} from "../../app/lib/deck/audio.server";

// Original 8-bit, mono 8 kHz synthetic tone. Cross one encrypted block boundary.
const block = 512 * 1024;
function tone() {
  const bytes = new Uint8Array(block + 164);
  const header = new DataView(bytes.buffer);
  bytes.set(new TextEncoder().encode("RIFF    WAVEfmt "));
  header.setUint32(4, bytes.length - 8, true);
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, 1, true);
  header.setUint32(24, 8000, true);
  header.setUint32(28, 8000, true);
  header.setUint16(32, 1, true);
  header.setUint16(34, 8, true);
  bytes.set(new TextEncoder().encode("data"), 36);
  header.setUint32(40, bytes.length - 44, true);
  for (let i = 44; i < bytes.length; i++) {
    bytes[i] = Math.round(128 + 32 * Math.sin((i * Math.PI) / 10));
  }
  return bytes;
}

const data = tone();
const metadata = { durationMs: 65551, waveform: [0, 0.25], volume: 0.18 };
const track = "p:test";
const allow = async () => true;
const deny = async () => false;

function source(bytes = data) {
  return new Request("https://example.test/upload", {
    method: "PUT",
    headers: {
      "Content-Type": "audio/wav",
      "Content-Length": String(bytes.length),
    },
    body: bytes,
  });
}

function play(token: string, range?: string, method = "GET") {
  return serveAudio(
    env,
    new Request("https://example.test/audio", {
      method,
      headers: range ? { Range: range } : {},
    }),
    token,
    allow,
  );
}

describe("private deck audio", () => {
  it("isolates repeated uploads and never stores a public playable object", async () => {
    const a = await uploadAudio(env, source(), metadata);
    const b = await uploadAudio(env, source(), metadata);
    expect(a.id).not.toBe(b.id);
    const rows = await env.DB.prepare(
      "SELECT storage_key, volume, waveform_json FROM deck_audio WHERE id IN (?, ?)",
    )
      .bind(a.id, b.id)
      .all<{ storage_key: string; volume: number; waveform_json: string }>();
    expect(rows.results).toHaveLength(2);
    expect(rows.results[0].storage_key).not.toBe(rows.results[1].storage_key);
    for (const row of rows.results) {
      expect(JSON.parse(row.waveform_json)).toEqual(metadata.waveform);
      expect(row.volume).toBe(metadata.volume);
      expect(row.storage_key).toMatch(/^deck\/[a-f0-9-]{36}$/);
      const object = await env.MEDIA.get(row.storage_key);
      expect(object?.httpMetadata?.contentType).toBe(
        "application/octet-stream",
      );
      expect(object?.size).toBe(data.length + 32);
      if (!object) throw new Error("Missing test object");
      const raw = new Uint8Array(await object.arrayBuffer());
      expect(raw.slice(0, 44)).not.toEqual(data.slice(0, 44));
      expect(raw.slice(block + 16)).not.toEqual(data.slice(block));
      await expect(play(row.storage_key)).rejects.toMatchObject({
        status: 403,
      });
    }
    await expect(play(a.id)).rejects.toMatchObject({ status: 403 });
  });

  it("validates the file signature and analysis", async () => {
    await expect(
      uploadAudio(env, source(new Uint8Array(20)), metadata),
    ).rejects.toMatchObject({ status: 415 });
    await expect(
      uploadAudio(env, source(), { ...metadata, waveform: [1.3] }),
    ).rejects.toMatchObject({ status: 422 });
    await expect(
      uploadAudio(env, source(), { ...metadata, volume: NaN }),
    ).rejects.toMatchObject({ status: 422 });
  });

  it("bounds open reads and serves exact probes, cross-block seeks and end seeks", async () => {
    const { id } = await uploadAudio(env, source(), metadata);
    const { token } = await issueTicket(env, track, id, allow);
    const head = await play(token, undefined, "HEAD");
    expect(head.status).toBe(200);
    expect(head.headers.get("Content-Length")).toBe(String(data.length));
    expect(head.body).toBeNull();
    const full = await play(token, "bytes=0-");
    expect(full.status).toBe(206);
    expect(full.headers.get("Content-Length")).toBe(String(block));
    expect(full.headers.get("Cache-Control")).toContain("no-store");
    const first = new Uint8Array(await full.arrayBuffer());
    expect(first.byteLength).toBe(block);
    expect(first.slice(-10)).toEqual(data.slice(block - 10, block));
    for (const [range, start, end] of [
      ["bytes=0-1", 0, 1],
      [`bytes=${block - 4}-${block + 3}`, block - 4, block + 3],
      ["bytes=-20", data.length - 20, data.length - 1],
      [`bytes=${block}-`, block, data.length - 1],
    ] as const) {
      const res = await play(token, range);
      expect(res.status).toBe(206);
      expect(res.headers.get("Content-Range")).toBe(
        `bytes ${start}-${end}/${data.length}`,
      );
      expect(new Uint8Array(await res.arrayBuffer())).toEqual(
        data.slice(start, end + 1),
      );
    }
    for (const range of [
      "bytes=4-3",
      "bytes=-0",
      "bytes=1-3,6-9",
      `bytes=${data.length}-`,
    ]) {
      const res = await play(token, range);
      expect(res.status).toBe(416);
      expect(res.headers.get("Content-Range")).toBe(`bytes */${data.length}`);
    }
  });

  it("limits M4A startup reads while preserving exact probes, later reads and authorization", async () => {
    // Synthetic ftyp signature and payload for byte serving, not a decoder fixture.
    const chunk = 64 * 1024;
    const bytes = new Uint8Array(2 * block);
    bytes.set(data);
    bytes.set(data.subarray(11, block + 11), block);
    bytes.set([0, 0, 0, 16]);
    bytes.set(new TextEncoder().encode("ftypM4A "), 4);
    const request = source(bytes);
    request.headers.set("Content-Type", "audio/mp4");
    const { id } = await uploadAudio(env, request, metadata);
    const { token } = await issueTicket(env, track, id, allow);

    for (const [range, start, length] of [
      ["bytes=0-1", 0, 2],
      ["bytes=0-", 0, chunk],
      [`bytes=${chunk}-${bytes.length - 1}`, chunk, chunk],
      [`bytes=2-${block + 2}`, 2, chunk],
      [`bytes=0-${block - 1}`, 0, block],
      [`bytes=${2 * chunk - 1}-`, 2 * chunk - 1, chunk],
      [`bytes=${2 * chunk}-`, 2 * chunk, block],
    ] as const) {
      const res = await play(token, range);
      expect(res.status).toBe(206);
      expect(res.headers.get("Content-Type")).toBe("audio/mp4");
      expect(res.headers.get("Content-Range")).toBe(
        `bytes ${start}-${start + length - 1}/${bytes.length}`,
      );
      expect(res.headers.get("Content-Length")).toBe(String(length));
      expect(res.headers.get("Cache-Control")).toContain("no-store");
      const body = new Uint8Array(await res.arrayBuffer());
      expect(body.byteLength).toBe(length);
      expect(body.every((b, i) => b === bytes[start + i])).toBe(true);
    }
    // An explicit read to EOF can fit within a single encrypted block.
    const short = source(bytes.slice(0, 3 * chunk));
    short.headers.set("Content-Type", "audio/mp4");
    const small = await uploadAudio(env, short, metadata);
    const fresh = await issueTicket(env, track, small.id, allow);
    const tail = await play(fresh.token, `bytes=${chunk}-${3 * chunk - 1}`);
    expect(tail.status).toBe(206);
    expect(tail.headers.get("Content-Range")).toBe(
      `bytes ${chunk}-${2 * chunk - 1}/${3 * chunk}`,
    );
    expect((await tail.arrayBuffer()).byteLength).toBe(chunk);

    const stale = await issueTicket(env, track, id, allow, Date.now() - 181000);
    await expect(play(stale.token, "bytes=0-")).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      serveAudio(
        env,
        new Request("https://example.test/audio", {
          headers: { Range: `bytes=${chunk}-` },
        }),
        token,
        deny,
      ),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("binds media and track together and checks permission even on an issued ticket", async () => {
    const { id } = await uploadAudio(env, source(), metadata);
    const { token, expiresAt } = await issueTicket(env, track, id, allow);
    expect(expiresAt - Date.now()).toBeLessThanOrEqual(180000);
    const stale = await issueTicket(env, track, id, allow, Date.now() - 181000);
    await expect(play(stale.token)).rejects.toMatchObject({ status: 403 });
    await expect(play(`${token}forged`)).rejects.toMatchObject({ status: 403 });
    await expect(issueTicket(env, track, id, deny)).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      serveAudio(
        env,
        new Request("https://example.test/audio"),
        token,
        async (parent, file) => {
          expect(parent).toBe(track);
          expect(file).toBe(id);
          return false;
        },
      ),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("tells how long a ticket is still valid and refuses it from then on", async () => {
    const { id } = await uploadAudio(env, source(), metadata);
    for (const ms of [0, 1, 999]) {
      const now = 1_800_000_000_000 + ms;
      const permit = await issueTicket(env, track, id, allow, now);
      expect(permit.expiresAt).toBe(1_800_000_180_000);
      expect(permit.validFor).toBe(permit.expiresAt - now);
      expect(permit.validFor).toBeGreaterThan(179_000);
      expect(permit.validFor).toBeLessThanOrEqual(180_000);
    }
    const old = await issueTicket(env, track, id, allow, Date.now() - 170_000);
    expect((await play(old.token, undefined, "HEAD")).status).toBe(200);
    const over = await issueTicket(env, track, id, allow, Date.now() - 180_000);
    await expect(play(over.token)).rejects.toMatchObject({ status: 403 });
  });
});
