import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type Editor,
  EditorContext,
} from "../../app/components/editor/context";
import { TextsPanel } from "../../app/components/editor/page-panels";
import { EditorStore, type Send } from "../../app/components/editor/store";
import { TEXTS } from "../../app/components/editor/words";
import { SiteSchema } from "../../app/lib/deck/schema";
import { changes, type PageName, UNIT } from "../../app/lib/deck/site";

type Text = { zh: string; en: string };
type Pair = {
  label: string;
  value: Text;
  onChange: (value: Text) => void;
};

// Static markup cannot type into a field, so keep what each field was given.
const fields = vi.hoisted(() => [] as unknown[]);
vi.mock("../../app/components/editor/ui", async (original) => {
  const ui = await original<typeof import("../../app/components/editor/ui")>();
  return {
    ...ui,
    Bilingual: (props: Parameters<typeof ui.Bilingual>[0]) => {
      fields.push(props);
      return <ui.Bilingual {...props} />;
    },
  };
});

const SERVICES = [
  "vocal_mix",
  "full_mix",
  "simple_transition",
  "edit_transition",
];
const NEW_KEYS: Record<PageName, string[]> = {
  home: [
    "searchDesc",
    ...SERVICES.flatMap((id) => [`${id}_lead`, `${id}_intro`]),
  ],
  software: ["searchTitle", "searchDesc"],
};

function panel(page: PageName, text: Record<string, Text> = {}) {
  const site = SiteSchema.parse({
    schema_version: 1,
    home: page === "home" ? { text } : {},
    software: page === "software" ? { text } : {},
  });
  const send: Send = async () => Response.json({ revision: 2 });
  const store = new EditorStore(
    {
      site,
      live: null,
      revision: 1,
      publishedId: "v1",
      analysis: {},
      versions: [],
    },
    send,
  );
  const show = () => {
    fields.length = 0;
    return renderToStaticMarkup(
      <EditorContext
        value={
          {
            store,
            state: store.getState(),
            files: { audio: vi.fn(), ticket: vi.fn() },
            page,
            lang: "zh",
            go: vi.fn(),
            ask: vi.fn(),
            review: vi.fn(),
            toast: vi.fn(),
          } as unknown as Editor
        }
      >
        <TextsPanel />
      </EditorContext>,
    );
  };
  const html = show();
  return { store, html, show, pairs: () => fields as Pair[] };
}
const alerts = (html: string) =>
  [...html.matchAll(/<p class="k-warn" role="alert">(.*?)<\/p>/g)].map(
    (m) => m[1],
  );

describe.each(["home", "software"] as const)("search texts: %s", (page) => {
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("lists every new key, each a valid publishable unit", () => {
    for (const key of NEW_KEYS[page]) {
      expect(TEXTS[page]).toHaveProperty(key);
      expect(`text:${page}:${key}`).toMatch(UNIT);
    }
  });

  it("shows each text of the page exactly once", () => {
    // One value per field tells the fields apart.
    const text = Object.fromEntries(
      Object.keys(TEXTS[page]).map((key) => [
        key,
        { zh: `值-${key}-`, en: `value-${key}-` },
      ]),
    );
    const { pairs } = panel(page, text);
    // Each field of the page, and no field a second time.
    expect(
      pairs()
        .map((field) => field.value.zh)
        .sort(),
    ).toEqual(
      Object.keys(TEXTS[page])
        .map((key) => `值-${key}-`)
        .sort(),
    );
  });

  it("writes what is typed to its own unit, one language at a time", () => {
    vi.useFakeTimers();
    for (const key of NEW_KEYS[page]) {
      const { store, pairs } = panel(page, {
        [key]: { zh: `原-${key}`, en: "" },
      });
      const field = pairs().find((p) => p.value.zh === `原-${key}`);
      if (!field) throw new Error(`Missing field ${key}`);
      field.onChange({ zh: `原-${key}`, en: "typed" });
      const site = store.getState().site;
      expect(site[page].text[key]).toEqual({ zh: `原-${key}`, en: "typed" });
      expect(Object.keys(site[page].text)).toEqual([key]);
      expect(changes(null, site).map((c) => c.id)).toEqual([
        `text:${page}:${key}`,
      ]);
      expect(() => SiteSchema.parse(site)).not.toThrow();
    }
  });

  it("says nothing while the fields are empty", () => {
    expect(alerts(panel(page).html)).toEqual([]);
  });
});

describe("warnings for codes that will not be filled", () => {
  it("stays quiet for the codes each home field knows", () => {
    const text = {
      searchDesc: {
        zh: "{mixPrice} {transitionPrice} {days}",
        en: "{days} {mixPrice}",
      },
      ...Object.fromEntries(
        SERVICES.flatMap((id) =>
          ["lead", "intro"].map((key) => [
            `${id}_${key}`,
            { zh: "{price} {days}", en: "{days} {price}" },
          ]),
        ),
      ),
    };
    expect(alerts(panel("home", text).html)).toEqual([]);
  });

  it("names the language and the code, field by field", () => {
    const [first, second, ...more] = alerts(
      panel("home", {
        searchDesc: { zh: "{price}", en: "ok {mixPrice}" },
        full_mix_intro: { zh: "{price}", en: "{mixPrice} and {days" },
      }).html,
    );
    expect(more).toEqual([]);
    expect(first).toContain("中文的 {price}");
    expect(first).not.toContain("英文的");
    expect(second).toContain("英文的 {mixPrice}");
    expect(second).toContain("英文的 {");
    expect(second).not.toContain("中文的");
  });

  it("reports both languages and full-width braces", () => {
    const [only] = alerts(
      panel("home", {
        vocal_mix_lead: { zh: "｛price｝", en: "{cost}" },
      }).html,
    );
    expect(only).toContain("中文的 ｛");
    expect(only).toContain("中文的 ｝");
    expect(only).toContain("英文的 {cost}");
  });

  it("flags any code on the software page", () => {
    const found = alerts(
      panel("software", {
        searchTitle: { zh: "{days}", en: "plain" },
        searchDesc: { zh: "一般文字", en: "{price}" },
      }).html,
    );
    expect(found).toHaveLength(2);
    expect(found[0]).toContain("中文的 {days}");
    expect(found[1]).toContain("英文的 {price}");
  });
});
