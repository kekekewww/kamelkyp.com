// The findings of the PR35 review. The encoder is stood in for: what it is
// given is what gets "stored", so levels can be read back.
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { measure } from "../../app/components/deck/level";
import { AddTracksPanel } from "../../app/components/editor/add-tracks";
import {
  type Editor,
  EditorContext,
} from "../../app/components/editor/context";
import { createFiles } from "../../app/components/editor/files";
import { EditorStore, type Send } from "../../app/components/editor/store";
import { TrackPanel } from "../../app/components/editor/tracks";
import { SiteSchema } from "../../app/lib/deck/schema";
// @ts-expect-error A plain Node script.
import { missingNotices } from "../../scripts/verify-licenses.mjs";

const encoded = vi.hoisted(() => [] as Float32Array[]);
vi.mock("../../app/components/deck/transcode", () => ({
  encodeLevelled: async (pcm: ReturnType<typeof pcmOf>, gain: number) => {
    const { measure } = await import("../../app/components/deck/level");
    for (let c = 0; c < 2; c++) {
      const data = pcm.getChannelData(c);
      for (let i = 0; i < data.length; i++) data[i] *= 10 ** (gain / 20);
    }
    return {
      m4a: new Blob(
        [`ftyp${encoded.push(pcm.getChannelData(0).slice()) - 1}`],
        {
          type: "audio/mp4",
        },
      ),
      level: await measure(pcm),
    };
  },
}));

type Props = {
  title: string;
  children?: unknown;
  onClick?: () => void;
  onFiles: (files: File[]) => void;
  send: (file: File, job: object) => Promise<{ id: string }>;
  done: (result: { id: string }) => void;
};
const seen = vi.hoisted(() => ({
  slots: new Map<string, unknown>(),
  buttons: [] as { children?: unknown; onClick?: () => void }[],
  pickers: [] as ((files: File[]) => void)[],
}));
vi.mock("../../app/components/editor/videos", async (original) => ({
  ...(await original<object>()),
  FileSlot: (props: Props) => {
    seen.slots.set(props.title, props);
    return null;
  },
}));
vi.mock("../../app/components/editor/ui", async (original) => ({
  ...(await original<object>()),
  FileButton: (props: Props) => {
    seen.pickers.push(props.onFiles);
    return null;
  },
}));
type Runtime = Record<string, (...args: unknown[]) => unknown>;
const keep = vi.hoisted(() => (type: unknown, props: unknown) => {
  if (type === "button") seen.buttons.push(props as { onClick?: () => void });
});
vi.mock("react/jsx-dev-runtime", async (original) => {
  const real = await original<Runtime>();
  return {
    ...real,
    jsxDEV: (type: unknown, props: unknown, ...rest: unknown[]) => {
      keep(type, props);
      return real.jsxDEV(type, props, ...rest);
    },
  };
});
vi.mock("react/jsx-runtime", async (original) => {
  const real = await original<Runtime>();
  const wrap =
    (name: string) => (type: unknown, props: unknown, k?: unknown) => {
      keep(type, props);
      return real[name](type, props, k);
    };
  return { ...real, jsx: wrap("jsx"), jsxs: wrap("jsxs") };
});

const RATE = 48000;
const sounds = new Map<string, Float32Array>();
const pcmOf = (data: Float32Array) => {
  const channels = [data.slice(), data.slice()];
  return {
    length: data.length,
    numberOfChannels: 2,
    sampleRate: RATE,
    duration: data.length / RATE,
    getChannelData: (c: number) => channels[c],
  };
};
const header = (name: string) => `RIFF0000WAVE${name}`.padEnd(64, " ");
/** A quiet tone with short clicks: `quiet` sets loudness, `peak` the top. */
function song(name: string, quiet: number, peak: number): File {
  const data = Float32Array.from(
    { length: 3 * RATE },
    (_, i) => quiet * Math.sin((2 * Math.PI * 1000 * i) / RATE),
  );
  for (let at = RATE / 2; at < data.length; at += RATE)
    for (let k = 0; k < 48; k++)
      data[at + k] = peak * Math.sin((Math.PI * k) / 48);
  sounds.set(name, data);
  return new File([header(name)], `${name}.wav`, { type: "audio/wav" });
}
/** About -15 LUFS when converted. */
const good = (name: string) => song(name, 0.2, 0.5);
/** Its peaks hold it around -30 LUFS. */
const peaky = (name: string) => song(name, 0.02, 0.9);

const alerts: string[] = [];
let agree: (message: string) => boolean = () => true;
const puts: string[] = [];
let draft: ReturnType<typeof SiteSchema.parse>;
const kept = new Map<string, Float32Array>();

beforeAll(() => {
  vi.stubGlobal("confirm", (message: string) => {
    alerts.push(message);
    return agree(message);
  });
  vi.stubGlobal("window", Object.assign(new EventTarget(), globalThis.window));
  vi.stubGlobal("fetch", async (url: string) => {
    return new Response(header(url.slice(3)), {
      status: 206,
      headers: { "Content-Range": "bytes 0-63/64" },
    });
  });
  vi.stubGlobal(
    "OfflineAudioContext",
    class {
      async decodeAudioData(bytes: ArrayBuffer) {
        const name = new TextDecoder().decode(bytes).slice(12).trim();
        return pcmOf(kept.get(name) ?? (sounds.get(name) as Float32Array));
      }
    },
  );
});
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => {
  alerts.length = puts.length = seen.buttons.length = 0;
  seen.pickers.length = 0;
  seen.slots.clear();
  agree = () => true;
});

const send: Send = async (path, init) => {
  if (path === "/audio" && init?.method === "PUT") {
    const id = `up-${kept.size}`;
    puts.push(id);
    const file = await (init.body as Blob).text();
    kept.set(id, encoded[Number(file.slice(4))]);
    return Response.json({ id });
  }
  if (path === "/audio") {
    const { side } = JSON.parse(String(init?.body));
    const track = draft.home.tracks[0];
    const asset = side === "before" ? track.beforeId : track.afterId;
    if (!track.playable) return new Response(null, { status: 403 });
    return Response.json({
      url: `/s/${asset}`,
      expiresAt: Date.now() + 180000,
    });
  }
  draft = JSON.parse(String(init?.body)).site;
  return Response.json({ revision: 2 });
};

function editor(tracks: object[]) {
  const site = SiteSchema.parse({
    schema_version: 1,
    software: {},
    home: { tracks },
  });
  const store = new EditorStore(
    {
      site,
      live: null,
      revision: 1,
      publishedId: null,
      analysis: {},
      versions: [],
    },
    send,
  );
  const files = createFiles(
    send,
    { token: () => "t", setToken: () => {} },
    () => {},
  );
  const value = {
    store,
    state: store.getState(),
    files,
    page: "home",
    lang: "zh",
    go() {},
    ask() {},
    review() {},
    toast() {},
  } as unknown as Editor;
  const render = (panel: React.ReactNode) =>
    renderToStaticMarkup(
      <EditorContext value={{ ...value, state: store.getState() }}>
        {panel}
      </EditorContext>,
    );
  return { store, files, render };
}

const slot = (title: string) => seen.slots.get(title) as Props;

function trackPage(playable = true) {
  // Stored at the common level, so that it alone raises no warning.
  song("old", 0.178, 0.5);
  kept.set("old-after", sounds.get("old") as Float32Array);
  const page = editor([
    {
      id: "s",
      title: { zh: "s", en: "s" },
      category: "mix",
      source: "file",
      afterId: "old-after",
      comparison: "none",
      playable,
    },
  ]);
  draft = page.store.getState().site;
  page.render(<TrackPanel id="s" />);
  return page;
}

describe("F2: a converted song far below -15", () => {
  it("asks, naming the file whose peak holds it down", async () => {
    const { files } = editor([]);
    agree = () => false;
    await expect(files.audio(peaky("dyn"))).rejects.toThrow("已取消");
    expect(puts).toEqual([]);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatch(/是 -\d\d\.\d LUFS/);
    expect(alerts[0]).toContain("dyn.wav");
    expect(alerts[0]).toContain("峰值");
  });

  it("converts the finished file again once it is split from the other", async () => {
    const { render } = editor([]);
    const panel = () => {
      seen.buttons.length = seen.pickers.length = 0;
      render(<AddTracksPanel />);
    };
    const press = (start: string) => {
      const button = seen.buttons.find((b) =>
        [b.children].flat().join("").startsWith(start),
      );
      expect(button, start).toBeDefined();
      button?.onClick();
    };
    const level = async (id: string) =>
      (await measure(pcmOf(kept.get(id) as Float32Array))).lufs;
    // The finished file goes up turned down; the owner refuses the other.
    agree = (message) => !message.includes("這個檔案（mix 處理前.wav）");
    panel();
    seen.pickers[0]([good("mix"), peaky("mix 處理前")]);
    panel();
    press("加入");
    await vi.waitFor(() => expect(alerts).toHaveLength(2), { timeout: 20000 });
    await new Promise((done) => setTimeout(done, 50));
    expect(puts).toHaveLength(1);
    expect(await level(puts[0])).toBeLessThan(-25);
    panel();
    press("拆開");
    panel();
    press("再試一次");
    await vi.waitFor(() => expect(puts).toHaveLength(2), { timeout: 20000 });
    expect(await level(puts[1])).toBeGreaterThan(-16);
  }, 60000);
});

describe("F3: both versions picked before either is stored", () => {
  it("lines them up or says so", async () => {
    const page = trackPage();
    const finished = slot("完成版");
    const raw = slot("處理前");
    // The finished one first: the other one cannot yet see it in the draft.
    const one = finished.send(peaky("fin"), {}).then(finished.done);
    const two = raw.send(song("raw", 0.2, 0.3), {}).then(raw.done);
    await Promise.all([one, two]);
    await page.store.flush();
    const [track] = page.store.getState().site.home.tracks;
    const after = await page.files.loudness(
      "s",
      "after",
      track.afterId as string,
    );
    const before = await page.files.loudness(
      "s",
      "before",
      track.beforeId as string,
    );
    const gap = Math.abs((after as number) - (before as number));
    expect(gap <= 0.5 || alerts.join().includes("對不齊")).toBe(true);
  }, 60000);
});

describe("F4: the song is switched off", () => {
  it("says to switch it on instead of to reload", async () => {
    trackPage(false);
    await slot("處理前").send(good("raw-off"), {});
    expect(alerts.join()).toContain("先打開「可以播放」");
    expect(alerts.join()).not.toContain("重新整理");
  });
});

describe("F1: the build carries the licences", () => {
  const built = (notice?: string) => {
    const client = mkdtempSync(join(tmpdir(), "client-"));
    mkdirSync(join(client, "assets"));
    writeFileSync(
      join(client, "assets/mediabunny-aac-encoder.worker-x.js"),
      "",
    );
    if (notice) writeFileSync(join(client, "third-party-licenses.txt"), notice);
    return client;
  };
  const notice = () => readFileSync("public/third-party-licenses.txt", "utf8");

  it("fails a build that ships the encoder without them", () => {
    expect(missingNotices(built())).not.toEqual([]);
    expect(missingNotices(built("mediabunny"))).not.toEqual([]);
    expect(missingNotices(built(notice()))).toEqual([]);
  });

  it("runs with the build", () => {
    const { scripts } = JSON.parse(readFileSync("package.json", "utf8"));
    expect(scripts.build).toContain("verify-licenses.mjs");
  });
});
