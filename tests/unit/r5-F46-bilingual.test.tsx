/** Award rank and work: trimming, Chinese fallback and the owner's language hint. */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Software } from "../../app/components/deck/software";
import {
  type Editor,
  EditorContext,
} from "../../app/components/editor/context";
import {
  languageHint,
  RecognitionPanel,
  shownRank,
  storedRank,
} from "../../app/components/editor/recognitions";
import { EditorStore } from "../../app/components/editor/store";
import type { DeckData } from "../../app/lib/deck/public.server";
import { type Site, SiteSchema } from "../../app/lib/deck/schema";

type Text = { zh: string; en: string };
const ADD_ZH = "中文還沒填，中文頁看不到。請補中文。";
const FALLBACK = "英文沒填會用中文。";
const BLANK = " \t\n　 ";

const sample = (extra: object = {}) => ({
  id: "sample-award",
  listed: true,
  kind: "award",
  date: "2025",
  title: { zh: "虛構獎項", en: "Fictional Prize" },
  ...extra,
});
const parse = (extra: object = {}): Site =>
  SiteSchema.parse({
    schema_version: 1,
    home: {},
    software: { recognitions: [sample(extra)] },
  });

function render(lang: DeckData["lang"], site: Site) {
  const data: DeckData = {
    lang,
    analysis: {},
    services: [],
    terms: null,
    privacy: null,
    fx: null,
    email: "hi@example.invalid",
    site,
  };
  return renderToStaticMarkup(<Software data={data} order={["honors"]} />);
}

const FIELDS = [
  { field: "rank", tag: "strong", name: "rk" },
  { field: "description", tag: "p", name: "sub" },
] as const;

/** name, stored value, shown on the Chinese page, shown on the English page. */
const CASES: [string, Text, string, string][] = [
  ["both", { zh: "虛構中文", en: "Made up" }, "虛構中文", "Made up"],
  ["Chinese only", { zh: "虛構中文", en: "" }, "虛構中文", "虛構中文"],
  ["English only", { zh: "", en: "Made up" }, "", "Made up"],
  ["neither", { zh: "", en: "" }, "", ""],
  ["all blank", { zh: BLANK, en: BLANK }, "", ""],
  [
    "Chinese with blank English",
    { zh: "虛構中文", en: BLANK },
    "虛構中文",
    "虛構中文",
  ],
  ["English with blank Chinese", { zh: BLANK, en: "Made up" }, "", "Made up"],
  [
    "surrounding blanks",
    { zh: "  虛構中文\n　", en: "\n Made up \t" },
    "虛構中文",
    "Made up",
  ],
  [
    "surrounding blanks, Chinese only",
    { zh: "  虛構中文 ", en: "" },
    "虛構中文",
    "虛構中文",
  ],
];

describe.each(FIELDS)("public award $field", ({ field, tag, name }) => {
  it.each(CASES)("%s", (_, value, zh, en) => {
    const site = parse({ [field]: value });
    const before = structuredClone(site);
    for (const [lang, shown] of [
      ["zh", zh],
      ["en", en],
    ] as const) {
      const html = render(lang, site);
      if (shown)
        expect(html).toContain(`<${tag} class="${name}">${shown}</${tag}>`);
      else expect(html).not.toContain(`class="${name}"`);
    }
    expect(site).toStrictEqual(before);
  });

  it("is left out when it was never stored", () => {
    for (const lang of ["zh", "en"] as const)
      expect(render(lang, parse())).not.toContain(`class="${name}"`);
  });
});

describe.each(["publication", "press"] as const)("public %s", (kind) => {
  it("folds its own language and never falls back to Chinese", () => {
    const site = parse({ kind, description: { zh: "虛構中文", en: "" } });
    const before = structuredClone(site);
    expect(render("zh", site)).toContain("<details>");
    expect(render("zh", site)).toContain("虛構中文");
    const en = render("en", site);
    expect(en).not.toContain("<details");
    expect(en).not.toContain("虛構中文");
    expect(en).not.toContain('class="sub"');
    expect(site).toStrictEqual(before);
  });

  it("still folds the English description", () => {
    const html = render(
      "en",
      parse({ kind, description: { zh: "虛構中文", en: "Made up" } }),
    );
    expect(html).toContain(
      "<details><summary>Fictional Prize</summary><p>Made up",
    );
  });
});

describe("storedRank", () => {
  it.each([
    [
      { zh: " 第一名 ", en: "\nFirst \t" },
      { zh: "第一名", en: "First" },
    ],
    [
      { zh: "　第一名", en: BLANK },
      { zh: "第一名", en: "" },
    ],
    [
      { zh: "", en: "First " },
      { zh: "", en: "First" },
    ],
    [{ zh: "", en: "" }, undefined],
    [{ zh: BLANK, en: BLANK }, undefined],
  ])("%j", (typed, stored) => {
    const before = { ...typed };
    expect(storedRank(typed)).toStrictEqual(stored);
    expect(typed).toStrictEqual(before);
  });
});

describe("shownRank", () => {
  const stored = { zh: "第一名", en: "First" };

  it("keeps the space being typed", () => {
    const typed = { zh: "第一名　", en: "First " };
    expect(shownRank(typed, stored)).toStrictEqual(typed);
  });

  it("compares both sides without surrounding blanks", () => {
    const typed = { zh: "第一名", en: "First" };
    expect(shownRank(typed, { zh: " 第一名 ", en: "First " })).toStrictEqual(
      typed,
    );
  });

  it.each([
    { zh: "第一名", en: "Second " },
    { zh: "第二名", en: "First" },
    { zh: "", en: "" },
  ])("shows the stored value once it differs from %j", (typed) => {
    expect(shownRank(typed, stored)).toStrictEqual(stored);
  });

  it("shows the stored value, or empty fields, when nothing was typed", () => {
    expect(shownRank(null, stored)).toStrictEqual(stored);
    expect(shownRank(null, undefined)).toStrictEqual({ zh: "", en: "" });
  });

  it("shows empty fields when the stored value was removed elsewhere", () => {
    expect(shownRank({ zh: "", en: "First" }, undefined)).toStrictEqual({
      zh: "",
      en: "",
    });
  });
});

describe("languageHint", () => {
  it.each([
    [{ zh: "", en: "First" }, ADD_ZH],
    [{ zh: BLANK, en: " First " }, ADD_ZH],
    [{ zh: "第一名", en: "First" }, FALLBACK],
    [{ zh: "第一名", en: "" }, FALLBACK],
    [{ zh: "", en: "" }, FALLBACK],
    [{ zh: BLANK, en: BLANK }, FALLBACK],
  ])("%j", (value, hint) => {
    expect(languageHint(value)).toBe(hint);
  });
});

function panel(extra: object) {
  const draft = parse(extra);
  const before = structuredClone(draft);
  const store = new EditorStore(
    {
      site: draft,
      live: structuredClone(draft),
      revision: 1,
      publishedId: "v1",
      analysis: {},
      versions: [],
    },
    async () => new Response(null, { status: 500 }),
  );
  const editor: Editor = {
    store,
    state: store.getState(),
    files: {} as Editor["files"],
    page: "software",
    lang: "zh",
    go: () => {},
    toast: () => {},
    ask: () => {},
    review: () => {},
  };
  const html = renderToStaticMarkup(
    <EditorContext.Provider value={editor}>
      <RecognitionPanel id="sample-award" />
    </EditorContext.Provider>,
  );
  // Opening the panel leaves old data exactly as it was.
  expect(store.getState().site).toStrictEqual(before);
  expect(store.getState().changes).toStrictEqual([]);
  expect(store.getState().undo).toBeNull();
  return html;
}

describe("edit panel language hint", () => {
  it.each([
    ["rank", { rank: { zh: "", en: "First" } }],
    ["work", { description: { zh: "", en: "Made up work" } }],
    ["blank Chinese rank", { rank: { zh: BLANK, en: " First " } }],
    ["blank Chinese work", { description: { zh: BLANK, en: " Made up " } }],
  ])("asks for Chinese when the %s is English only", (_, extra) => {
    expect(panel(extra)).toContain(ADD_ZH);
  });

  it.each([
    ["nothing stored", {}],
    [
      "both languages",
      {
        rank: { zh: " 第一名 ", en: "First " },
        description: { zh: "虛構作品", en: "Made up work" },
      },
    ],
    [
      "Chinese only",
      {
        rank: { zh: "第一名", en: "" },
        description: { zh: "虛構作品", en: BLANK },
      },
    ],
    [
      "blank values",
      {
        rank: { zh: BLANK, en: BLANK },
        description: { zh: "", en: "" },
      },
    ],
  ])("mentions the fallback with %s", (_, extra) => {
    const html = panel(extra);
    expect(html).toContain(FALLBACK);
    expect(html).not.toContain(ADD_ZH);
  });
});
