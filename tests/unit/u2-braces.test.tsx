import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { fill, unknownCodes } from "../../app/components/deck/search-fill";
import {
  type Editor,
  EditorContext,
} from "../../app/components/editor/context";
import { TextsPanel } from "../../app/components/editor/page-panels";
import { EditorStore, type Send } from "../../app/components/editor/store";
import { SiteSchema } from "../../app/lib/deck/schema";
import type { PageName } from "../../app/lib/deck/site";

const WIDE = ["｛", "｝", "﹛", "﹜"];

describe("look-alike braces", () => {
  it.each(WIDE)("reports %s and does not use the line", (brace) => {
    expect(unknownCodes(`價格 ${brace}`, ["price"])).toEqual([brace]);
    expect(fill(`價格 ${brace}`, { price: "NT$1" })).toBeNull();
  });

  it.each([
    ["｛", "｝"],
    ["﹛", "﹜"],
  ])("does not treat %sprice%s as a code", (open, close) => {
    const line = `${open}price${close}`;
    expect(unknownCodes(line, ["price"])).toEqual([open, close]);
    expect(fill(line, { price: "NT$1" })).toBeNull();
  });
});

function alerts(page: PageName, text: Record<string, object>) {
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
  const html = renderToStaticMarkup(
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
  return [...html.matchAll(/<p class="k-warn" role="alert">(.*?)<\/p>/g)].map(
    (m) => m[1],
  );
}

describe("the warning under a search text", () => {
  it.each([
    ["｛", "｝"],
    ["﹛", "﹜"],
  ])("asks for half-width braces instead of %s %s", (open, close) => {
    const [only, ...more] = alerts("home", {
      searchDesc: { zh: `${open}days${close}`, en: "{days}" },
    });
    expect(more).toEqual([]);
    expect(only).toContain(`中文的 ${open}、中文的 ${close}`);
    expect(only).toContain("大括號打成全形了");
    expect(only).toContain("請改成半形 { }");
  });

  it("says a field without codes cannot use them", () => {
    const [only, ...more] = alerts("software", {
      searchTitle: { zh: "｛days｝", en: "plain" },
    });
    expect(more).toEqual([]);
    expect(only).toContain("這一格不能用代號，請拿掉大括號");
    expect(only).not.toContain("請改成半形");
  });

  it.each([
    ["home", "{cost}"],
    ["software", "{days}"],
  ] as const)("still names a wrong half-width code: %s", (page, code) => {
    const [only, ...more] = alerts(page, {
      searchDesc: { zh: "一般文字", en: code },
    });
    expect(more).toEqual([]);
    expect(only).toContain(`不認得的代號：英文的 ${code}`);
    expect(only).not.toContain("全形");
  });

  it("reports both kinds together", () => {
    const [only] = alerts("home", {
      searchDesc: { zh: "｛days｝", en: "{cost}" },
    });
    expect(only).toContain("大括號打成全形了");
    expect(only).toContain("中文的 ｝、英文的 {cost}");
  });
});
