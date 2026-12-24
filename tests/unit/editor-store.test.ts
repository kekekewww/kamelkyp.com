import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  EditorStore,
  Expired,
  Offline,
  type Send,
  type Snapshot,
} from "../../app/components/editor/store";
import { type Site, SiteSchema } from "../../app/lib/deck/schema";
import { applyUnits } from "../../app/lib/deck/site";

const name = (text: string) => ({ zh: text, en: text });
const initial = () =>
  SiteSchema.parse({
    schema_version: 1,
    home: {
      text: { intro: name("start"), outro: name("start") },
      tracks: [{ id: "a", title: name("a"), source: "title" }],
    },
    software: {},
  });

type Fail = "expired" | "offline" | 422;
function server() {
  const state = {
    site: initial(),
    live: initial() as Site | null,
    revision: 1,
    posts: [] as { op: string; revision: number; site?: Site }[],
    calls: 0,
    active: 0,
    most: 0,
    fail: null as Fail | null,
    failPublish: 0,
    hold: null as Promise<void> | null,
  };
  const snapshot = (): Snapshot =>
    structuredClone({
      site: state.site,
      live: state.live,
      revision: state.revision,
      publishedId: null,
      analysis: {},
      versions: [],
    });
  const send: Send = async (_path, init) => {
    state.calls++;
    state.active++;
    state.most = Math.max(state.most, state.active);
    try {
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      if (body) state.posts.push(body);
      await state.hold;
      if (state.fail === "expired") throw new Expired();
      if (state.fail === "offline") throw new Offline();
      if (!body) return Response.json(snapshot());
      if (state.fail) return new Response(null, { status: state.fail });
      if (body.revision !== state.revision)
        return new Response(null, { status: 409 });
      if (body.op === "save") state.site = SiteSchema.parse(body.site);
      else if (state.failPublish)
        return new Response(null, { status: state.failPublish });
      else state.live = applyUnits(state.live, state.site, body.units);
      state.revision++;
      return Response.json({ revision: state.revision });
    } finally {
      state.active--;
    }
  };
  /** Another tab saves a change. */
  const other = (change: (site: Site) => void) => {
    change(state.site);
    state.revision++;
  };
  const gate = () => {
    let open = () => {};
    state.hold = new Promise<void>((resolve) => {
      open = () => {
        state.hold = null;
        resolve();
      };
    });
    return () => open();
  };
  return { state, send, snapshot, other, gate };
}
function memory() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  };
}
const type = (store: EditorStore, key: "intro" | "outro", value: string) =>
  store.edit(
    `edit ${key}`,
    (site) => {
      site.home.text[key] = name(value);
    },
    key,
  );
const text = (site: Site, key = "intro") => site.home.text[key].zh;
const wait = (ms = 700) => vi.advanceTimersByTimeAsync(ms);

let fake: ReturnType<typeof server>;
let storage: ReturnType<typeof memory>;
let store: EditorStore;
const create = (snapshot = fake.snapshot()) =>
  new EditorStore(snapshot, fake.send, storage);
beforeEach(() => {
  vi.useFakeTimers();
  fake = server();
  storage = memory();
  store = create();
});
afterEach(() => vi.useRealTimers());

describe("saving", () => {
  it("waits for a pause in typing, then saves once", async () => {
    type(store, "intro", "h");
    await wait(600);
    type(store, "intro", "hi");
    await wait(600);
    expect(fake.state.calls).toBe(0);
    await wait(100);
    expect(fake.state.posts).toHaveLength(1);
    expect(text(fake.state.site)).toBe("hi");
    expect(store.getState().status).toBe("saved");
    expect(storage.map.size).toBe(0);
  });

  it("keeps one request at a time and saves what was typed meanwhile", async () => {
    const open = fake.gate();
    type(store, "intro", "one");
    await wait();
    type(store, "intro", "two");
    await wait();
    expect(fake.state.calls).toBe(1);
    open();
    await wait(2000);
    expect(fake.state.most).toBe(1);
    expect(text(fake.state.site)).toBe("two");
    expect(store.getState().status).toBe("saved");
  });

  it("stays one at a time when two callers flush during a save", async () => {
    const open = fake.gate();
    type(store, "intro", "one");
    await wait();
    type(store, "intro", "two");
    await wait(); // the timer's flush now waits
    const publish = store.publish(["text:home:intro"]); // and so does this one
    open();
    await wait(3000);
    await publish;
    expect(fake.state.most).toBe(1);
  });

  it("sends no save beside a running publish", async () => {
    type(store, "intro", "one");
    await wait();
    const open = fake.gate();
    const publish = store.publish(["text:home:intro"]);
    await wait(0);
    type(store, "outro", "typed during publish");
    await wait();
    expect(fake.state.most).toBe(1);
    open();
    await wait(3000);
    expect(await publish).toBeNull();
  });

  it("does not let a half-typed item block other edits", async () => {
    store.edit("add", (site) => {
      site.home.tracks.push({
        ...site.home.tracks[0],
        id: "n",
        title: name(""),
      });
    });
    type(store, "intro", "done");
    await wait();
    expect(text(fake.state.site)).toBe("done");
    expect(fake.state.site.home.tracks).toHaveLength(1);
    expect(store.getState().site.home.tracks).toHaveLength(2);
    expect(store.getState()).toMatchObject({
      status: "dirty",
      incomplete: ["tracks:n"],
    });
    expect(storage.map.size).toBe(1);
  });

  it("shows a stop as live as soon as it is saved", async () => {
    store.edit("stop", (site) => {
      site.home.tracks[0].playable = false;
    });
    await wait();
    expect(store.getState().live?.home.tracks[0].playable).toBe(false);
    expect(fake.state.posts.map((p) => p.op)).toEqual(["save"]);
  });
});

describe("undo", () => {
  it("takes typing in one field back as one step", async () => {
    type(store, "intro", "h");
    type(store, "intro", "hi");
    type(store, "outro", "bye");
    expect(store.undo()).toBe("edit outro");
    expect(store.undo()).toBe("edit intro");
    expect(store.undo()).toBeNull();
    expect(text(store.getState().site)).toBe("start");
    expect(text(store.getState().site, "outro")).toBe("start");
  });

  it("keeps another tab's edit", async () => {
    type(store, "intro", "mine");
    fake.other((site) => {
      site.home.text.outro = name("theirs");
    });
    await wait();
    store.undo();
    await wait();
    expect(text(fake.state.site)).toBe("start");
    expect(text(fake.state.site, "outro")).toBe("theirs");
  });

  it("keeps another tab's edit that arrived between two keystrokes", async () => {
    type(store, "intro", "m");
    fake.other((site) => {
      site.home.text.outro = name("theirs");
    });
    await wait();
    type(store, "intro", "mine");
    await wait();
    store.undo();
    await wait();
    expect(text(fake.state.site)).toBe("start");
    expect(text(fake.state.site, "outro")).toBe("theirs");
  });
});

describe("two tabs", () => {
  const collide = async () => {
    fake.other((site) => {
      site.home.text.intro = name("theirs");
    });
    type(store, "intro", "mine");
    await wait();
  };

  it("merges a 409 without a collision and saves", async () => {
    fake.other((site) => {
      site.home.text.outro = name("theirs");
    });
    type(store, "intro", "mine");
    await wait();
    expect(text(fake.state.site)).toBe("mine");
    expect(text(fake.state.site, "outro")).toBe("theirs");
    expect(store.getState().status).toBe("saved");
  });

  it("sends nothing after a collision until it is settled", async () => {
    await collide();
    expect(store.getState().status).toBe("conflict");
    const calls = fake.state.calls;
    type(store, "outro", "more");
    await wait(5000);
    expect(await store.flush()).toBe(false);
    expect(await store.publish(["text:home:intro"])).toEqual(
      expect.any(String),
    );
    expect(fake.state.calls).toBe(calls);
    expect(text(fake.state.site)).toBe("theirs");
    store.settle("text:home:intro", "mine");
    await wait();
    expect(text(fake.state.site)).toBe("mine");
    expect(text(fake.state.site, "outro")).toBe("more");
  });

  it("can settle for the other tab's version", async () => {
    await collide();
    store.settle("text:home:intro", "theirs");
    await wait();
    expect(text(store.getState().site)).toBe("theirs");
    expect(store.getState().status).toBe("saved");
  });

  it("keeps the open question across a refresh", async () => {
    await collide();
    await store.refresh();
    await wait(2000);
    expect(store.getState().conflicts).toHaveLength(1);
    expect(text(fake.state.site)).toBe("theirs");
  });

  it("asks again after a reload that happens before settling", async () => {
    await collide();
    store = create();
    store.recover();
    await wait(2000);
    expect(text(fake.state.site)).toBe("theirs");
    expect(store.getState().conflicts).toHaveLength(1);
  });
});

describe("failures", () => {
  for (const [fail, status] of [
    ["expired", "expired"],
    ["offline", "offline"],
  ] as const) {
    it(`keeps edits when ${fail} and recovers them in a new store`, async () => {
      fake.state.fail = fail;
      type(store, "intro", "kept");
      await wait();
      expect(store.getState().status).toBe(status);
      expect(text(store.getState().site)).toBe("kept");
      expect(storage.map.size).toBe(1);
      fake.state.fail = null;
      store = create();
      expect(store.recover()).toBe(true);
      expect(text(store.getState().site)).toBe("kept");
      await wait();
      expect(text(fake.state.site)).toBe("kept");
      expect(storage.map.size).toBe(0);
    });
  }

  it("marks a refused save and keeps the edit", async () => {
    fake.state.fail = 422;
    type(store, "intro", "refused");
    await wait();
    expect(store.getState().status).toBe("refused");
    expect(text(store.getState().site)).toBe("refused");
    expect(storage.map.size).toBe(1);
  });

  it("publishes only after the save has finished", async () => {
    const open = fake.gate();
    type(store, "intro", "new");
    const publish = store.publish(["text:home:intro"]);
    await wait(0);
    expect(fake.state.posts.map((p) => p.op)).toEqual(["save"]);
    expect(store.getState().busy).toBe(true);
    open();
    await wait(2000);
    expect(await publish).toBeNull();
    expect(fake.state.posts.map((p) => p.op)).toEqual(["save", "publish"]);
    expect(store.getState()).toMatchObject({ busy: false, changes: [] });
  });

  it("stays readable after a refused publish", async () => {
    type(store, "intro", "new");
    fake.state.failPublish = 422;
    expect(await store.publish(["text:home:intro"])).toEqual(
      expect.any(String),
    );
    expect(store.getState()).toMatchObject({ status: "saved", busy: false });
    expect(text(store.getState().site)).toBe("new");
    expect(store.getState().changes.map((c) => c.id)).toEqual([
      "text:home:intro",
    ]);
  });
});
