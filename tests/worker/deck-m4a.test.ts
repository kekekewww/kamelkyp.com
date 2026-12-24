import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import {
  issueTicket,
  serveAudio,
  uploadAudio,
} from "../../app/lib/deck/audio.server";
import { stream, ticket } from "../../app/lib/deck/play.server";
import { changeSite } from "../../app/lib/deck/store.server";
import { m4aFixture } from "../helpers/deck-mp4";
import { createTestEnv } from "../helpers/test-env";

const { bytes, base, size } = m4aFixture();
const block = 512 * 1024;
const shift = 16 * 1024;
const total = size + shift;
const track = "p:synthetic";
const allow = async () => true;

async function upload() {
  const request = new Request("https://example.test/upload", {
    method: "PUT",
    body: bytes,
    headers: {
      "Content-Length": String(size),
      "Content-Type": "audio/mp4",
    },
  });
  const { id } = await uploadAudio(env, request, {
    durationMs: 192000,
    waveform: [0, 0.2],
    volume: 0.15,
  });
  return id;
}

function read(token: string, range?: string, allowed = true) {
  return serveAudio(
    env,
    new Request("https://example.test/audio", {
      method: range ? "GET" : "HEAD",
      headers: range ? { Range: range } : {},
    }),
    token,
    async () => allowed,
  );
}

async function part(
  token: string,
  start: number,
  length: number,
  full = total,
) {
  const end = start + length - 1;
  const res = await read(token, `bytes=${start}-${end}`);
  expect(res.status).toBe(206);
  expect(res.headers.get("Content-Type")).toBe("audio/mp4");
  expect(res.headers.get("Content-Range")).toBe(
    `bytes ${start}-${end}/${full}`,
  );
  expect(res.headers.get("Content-Length")).toBe(String(length));
  expect(res.headers.get("Cache-Control")).toContain("no-store");
  const body = new Uint8Array(await res.arrayBuffer());
  expect(body.byteLength).toBe(length);
  return body;
}

it("serves a seekable virtual M4A index without changing a previously issued URL", async () => {
  const id = await upload();
  const original = await issueTicket(env, track, id, allow);
  const { token } = await issueTicket(env, track, id, allow, Date.now(), true);
  for (const [key, length] of [
    [original.token, size],
    [token, total],
  ] as const) {
    const head = await read(key);
    expect(head.status).toBe(200);
    expect(head.headers.get("Content-Length")).toBe(String(length));
    expect(head.body).toBeNull();
    expect(await part(key, 0, 2, length)).toEqual(bytes.slice(0, 2));
  }

  const prefix = await part(token, 0, 65536);
  const tag = new TextEncoder().encode("stco");
  const index = prefix.findIndex(
    (v, offset) =>
      v === tag[0] && tag.every((b, i) => prefix[offset + i] === b),
  );
  expect(index).toBeGreaterThan(0);
  const view = new DataView(prefix.buffer);
  const count = view.getUint32(index + 8);
  expect(count).toBeGreaterThan(4);
  expect(view.getUint32(index + 12)).toBe(base + shift);
  // WebKit can locate the active window without fetching the entire
  // preceding 44.8-second chunk. Check the byte addresses in the HTTP body.
  const target = base + shift + 120 * 24000;
  let nearest = 0;
  for (let n = 0; n < count; n++) {
    const offset = view.getUint32(index + 12 + 4 * n);
    if (offset > target) break;
    nearest = offset;
  }
  expect(target - nearest).toBeLessThanOrEqual(1.1 * 24000 + 2);
  expect(await part(token, nearest, 1024)).toEqual(
    bytes.slice(nearest - shift, nearest - shift + 1024),
  );

  const old = await part(original.token, 0, 65536, size);
  expect(old.every((value, i) => value === bytes[i])).toBe(true);
});

it("maps overlap, encrypted block crossings and EOF into the original media", async () => {
  const id = await upload();
  const { token } = await issueTicket(env, track, id, allow, Date.now(), true);
  const payload = base + shift;
  const prefix = await part(token, 0, 65536);
  const overlap = await part(token, payload - 32, 64);
  expect(overlap).toEqual(prefix.slice(payload - 32, payload + 32));
  expect(overlap.slice(32)).toEqual(bytes.slice(base, base + 32));

  for (const offset of [
    65536 - 17,
    block - 9,
    2 * block - 15,
    6 * block + 101,
    size - 32,
  ]) {
    const data = await part(token, offset + shift, 32);
    expect(data).toEqual(bytes.slice(offset, offset + 32));
  }
  const tail = await read(token, "bytes=-17");
  expect(tail.headers.get("Content-Range")).toBe(
    `bytes ${total - 17}-${total - 1}/${total}`,
  );
  expect(new Uint8Array(await tail.arrayBuffer())).toEqual(bytes.slice(-17));
  const beyond = await read(token, `bytes=${total}-`);
  expect(beyond.status).toBe(416);
  expect(beyond.headers.get("Content-Range")).toBe(`bytes */${total}`);

  const start = block + shift - 17;
  const response = await read(token, `bytes=${start}-`);
  expect(response.status).toBe(206);
  const data = new Uint8Array(await response.arrayBuffer());
  expect(data.length).toBeGreaterThan(17);
  expect(data.length).toBeLessThanOrEqual(block);
  expect(data.every((value, i) => value === bytes[start - shift + i])).toBe(
    true,
  );
});

it("checks expiry and stop permission for both index and payload reads", async () => {
  const id = await upload();
  const now = Date.now();
  const permit = await issueTicket(env, track, id, allow, now, true);
  expect(permit.expiresAt).toBe(Math.floor(now / 1000) * 1000 + 180000);
  const stale = await issueTicket(env, track, id, allow, now - 181000, true);
  await part(permit.token, 0, 2);
  for (const range of [undefined, "bytes=0-1", "bytes=3200000-"]) {
    await expect(read(permit.token, range, false)).rejects.toMatchObject({
      status: 403,
    });
    await expect(read(stale.token, range)).rejects.toMatchObject({
      status: 403,
    });
  }
});

it("selects the indexed layout through both players and enforces draft scope and immediate stop", async () => {
  const runtime = createTestEnv({ DB: env.DB, MEDIA: env.MEDIA });
  const afterId = await upload();
  const song = {
    id: "synthetic",
    title: { zh: "測試", en: "Test" },
    afterId,
    playable: true,
  };
  const site = { schema_version: 1, home: { tracks: [song] }, software: {} };
  const input = { id: song.id, side: "after" };
  const get = (url: string, draft: boolean, start: number) =>
    stream(
      runtime,
      new Request(new URL(url, "https://example.test"), {
        headers: { Range: `bytes=${start}-` },
      }),
      draft,
    );
  await changeSite(env.DB, { op: "save", revision: 0, site });
  const draft = await ticket(runtime, true, input);
  await expect(get(draft.url, false, 0)).rejects.toMatchObject({ status: 403 });
  await expect(ticket(runtime, false, input)).rejects.toMatchObject({
    status: 403,
  });
  await changeSite(env.DB, { op: "publish", revision: 1 });
  await env.DB.prepare(
    "UPDATE site_switch SET redesign_enabled=1 WHERE id=1",
  ).run();
  const live = await ticket(runtime, false, input);
  for (const [key, mode] of [
    [draft, true],
    [live, false],
  ] as const) {
    const head = await get(key.url, mode, 0);
    expect(head.headers.get("Content-Range")).toBe(`bytes 0-65535/${total}`);
    const at = base + shift + 120 * 24000;
    const seek = await get(key.url, mode, at);
    expect(seek.status).toBe(206);
    expect(seek.headers.get("Content-Range")).toBe(
      `bytes ${at}-${at + block - 1}/${total}`,
    );
    const part = new Uint8Array(await seek.arrayBuffer());
    expect(part.every((b, i) => bytes[at - shift + i] === b)).toBe(true);
  }
  song.playable = false;
  await changeSite(env.DB, { op: "save", revision: 2, site });
  for (const [key, mode] of [
    [draft, true],
    [live, false],
  ] as const) {
    await expect(get(key.url, mode, 3250000)).rejects.toMatchObject({
      status: 403,
    });
    await expect(ticket(runtime, mode, input)).rejects.toMatchObject({
      status: 403,
    });
  }
});
