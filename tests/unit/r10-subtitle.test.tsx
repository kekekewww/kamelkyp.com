import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DeckPage } from "../../app/components/deck/page";
import {
  type Editor,
  EditorContext,
} from "../../app/components/editor/context";
import { EditorStore, type Send } from "../../app/components/editor/store";
import { TrackPanel } from "../../app/components/editor/tracks";
import type { DeckData } from "../../app/lib/deck/public.server";
import { SiteSchema } from "../../app/lib/deck/schema";

type Text = { zh: string; en: string };
type Pair = {
  label: string;
  value: Text;
  required?: boolean;
  onChange: (value: Text) => void;
};

// Static markup cannot type into a field, so keep what each field was given.
const fields = vi.hoisted(() => new Map<string, unknown>());
vi.mock("../../app/components/editor/ui", async (original) => {
  const ui = await original<typeof import("../../app/components/editor/ui")>();
  return {
    ...ui,
    Bilingual: (props: Parameters<typeof ui.Bilingual>[0]) => {
      fields.set(props.label, props);
      return <ui.Bilingual {...props} />;
    },
  };
});

const words = { zh: "中文小字", en: "English small print" };
const rows = (subtitle?: Text) => {
  const extra = subtitle ? { subtitle } : {};
  return [
    { id: "file", afterId: "file-after", comparison: "none", ...extra },
    { id: "name", source: "title", ...extra },
    { id: "tube", source: "youtube", videoId: "film", ...extra },
  ].map((row) => ({
    title: { zh: `歌-${row.id}`, en: `Song-${row.id}` },
    category: "mix",
    ...row,
  }));
};
const parse = (tracks: object[]) =>
  SiteSchema.parse({
    schema_version: 1,
    home: {
      tracks,
      videos: [
        {
          id: "film",
          title: { zh: "片", en: "Film" },
          source: "youtube",
          sourceId: "dQw4w9WgXcQ",
          placement: "track",
          embed: true,
        },
      ],
    },
    software: {},
  });

/** The three kinds of rows in the song list of the home page. */
function list(lang: "zh" | "en", subtitle?: Text) {
  const data: DeckData = {
    lang,
    analysis: {},
    services: [],
    terms: null,
    privacy: null,
    fx: null,
    email: "demo@example.invalid",
    site: parse(rows(subtitle)),
  };
  const Stub = createRoutesStub([
    { path: "*", Component: () => <DeckPage data={data} social={[]} /> },
  ]);
  const html = renderToStaticMarkup(<Stub initialEntries={[`/${lang}`]} />);
  const slots = html.match(/<ul class="slots[^"]*">(.*?)<\/ul>/s)?.[1] ?? "";
  const items = slots.match(/<li\b.*?<\/li>/gs) ?? [];
  expect(items).toHaveLength(3);
  expect(items[0]).toContain('class="t-file"');
  expect(items[1]).toMatch(/class="t-(name|join)"/);
  expect(items[2]).toContain('class="t-yt"');
  return items;
}

describe("small print in the song list", () => {
  it.each(["zh", "en"] as const)(
    "shows it in every kind of row: %s",
    (lang) => {
      const other = lang === "zh" ? "en" : "zh";
      for (const item of list(lang, words)) {
        expect(item).toMatch(
          new RegExp(`<small(\\s[^>]*)?>${words[lang]}</small>`),
        );
        expect(item.match(/<small\b/g)).toHaveLength(1);
        expect(item).not.toContain(words[other]);
      }
    },
  );

  it.each(["zh", "en"] as const)("adds nothing without one: %s", (lang) => {
    for (const item of list(lang)) expect(item).not.toContain("<small");
  });

  it.each(["zh", "en"] as const)(
    "adds nothing when this language is empty: %s",
    (lang) => {
      for (const item of list(lang, { ...words, [lang]: "" }))
        expect(item).not.toContain("<small");
    },
  );
});

function panel(subtitle?: Text) {
  const send: Send = async () => Response.json({ revision: 2 });
  const store = new EditorStore(
    {
      site: parse(rows(subtitle)),
      live: null,
      revision: 1,
      publishedId: "v1",
      analysis: {},
      versions: [],
    },
    send,
  );
  fields.clear();
  const show = () =>
    renderToStaticMarkup(
      <EditorContext
        value={
          {
            store,
            state: store.getState(),
            files: { audio: vi.fn(), ticket: vi.fn() },
            page: "home",
            lang: "zh",
            go: vi.fn(),
            ask: vi.fn(),
            review: vi.fn(),
            toast: vi.fn(),
          } as unknown as Editor
        }
      >
        <TrackPanel id="name" />
      </EditorContext>,
    );
  const html = show();
  const track = () => {
    const found = store
      .getState()
      .site.home.tracks.find((t) => t.id === "name");
    if (!found) throw new Error("Missing track");
    return found;
  };
  const type = (value: Text) => {
    show();
    const field = fields.get("小字") as Pair | undefined;
    if (!field) throw new Error("Missing field");
    field.onChange(value);
  };
  const fieldset =
    html.match(/<fieldset[^>]*><legend>小字<\/legend>.*?<\/fieldset>/s)?.[0] ??
    "";
  return { store, fieldset, track, type };
}

describe("small print in the song panel", () => {
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("offers an optional field in both languages with what is stored", () => {
    const { fieldset } = panel(words);
    expect(fieldset).toContain(`value="${words.zh}"`);
    expect(fieldset).toContain(`value="${words.en}"`);
    const empty = panel().fieldset;
    expect(empty.match(/<input\b/g)).toHaveLength(2);
    expect(empty).not.toContain("aria-invalid");
    expect(empty).not.toContain("k-warn");
    expect((fields.get("小字") as Pair).required).toBeFalsy();
  });

  it("writes the draft and drops the property once both are empty", () => {
    vi.useFakeTimers();
    const { track, type, store } = panel();
    type({ zh: "新的", en: "" });
    expect(track().subtitle).toEqual({ zh: "新的", en: "" });
    type({ zh: "新的", en: "New" });
    expect(track().subtitle).toEqual({ zh: "新的", en: "New" });
    type({ zh: "", en: "New" });
    expect(track().subtitle).toEqual({ zh: "", en: "New" });
    type({ zh: "", en: "" });
    expect(track()).not.toHaveProperty("subtitle");
    expect(() => SiteSchema.parse(store.getState().site)).not.toThrow();
  });
});
