/** A small picture left on an entry that is no longer an award. */
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  type Editor,
  EditorContext,
} from "../../app/components/editor/context";
import {
  LeftoverCover,
  RecognitionPanel,
} from "../../app/components/editor/recognitions";
import { EditorStore } from "../../app/components/editor/store";
import { type Site, SiteSchema } from "../../app/lib/deck/schema";
import { applyUnits, emptySite } from "../../app/lib/deck/site";

const COVER = "sample-cover";
const SRC = `src="/api/studio/deck/picture/${COVER}"`;
const REMOVE = "移除小圖關聯";

function siteWith(extra: object): Site {
  const site = emptySite();
  return SiteSchema.parse({
    ...site,
    software: {
      ...site.software,
      recognitions: [
        {
          id: "sample-award",
          listed: true,
          kind: "award",
          date: "2025",
          title: { zh: "虛構獎項", en: "Fictional Prize" },
          ...extra,
        },
      ],
    },
  });
}

function panel(extra: object) {
  const draft = siteWith(extra);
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
  // Opening the panel never clears a picture by itself.
  expect(store.getState().site).toStrictEqual(before);
  expect(store.getState().changes).toStrictEqual([]);
  expect(store.getState().undo).toBeNull();
  return html;
}

describe.each(["publication", "press"] as const)("edit panel of %s", (kind) => {
  it("shows the leftover picture and only offers to unlink it", () => {
    const html = panel({ kind, coverId: COVER });
    expect(html).toContain(SRC);
    expect(html).toContain("媒體庫仍算使用中");
    expect(html).toContain("圖片不會刪");
    expect(html).toContain(REMOVE);
    expect(html).not.toContain('type="file"');
    expect(html).not.toContain("換檔案");
    expect(html).not.toContain("選檔案");
  });

  it("shows nothing about pictures without one", () => {
    const html = panel({ kind });
    for (const text of [
      "/api/studio/deck/picture/",
      "媒體庫仍算使用中",
      "圖片不會刪",
      REMOVE,
      'type="file"',
      "換檔案",
      "選檔案",
    ])
      expect(html).not.toContain(text);
  });
});

describe("edit panel of an award", () => {
  it.each([
    ["with a picture", { coverId: COVER }],
    ["without a picture", {}],
  ])("keeps the file input %s", (_, extra) => {
    const html = panel(extra);
    expect(html).toContain('type="file"');
    expect(html).not.toContain(REMOVE);
  });
});

type Props = { children?: ReactNode; onClick?: () => void };
function buttons(node: ReactNode): ReactElement<Props>[] {
  if (Array.isArray(node)) return node.flatMap(buttons);
  if (!isValidElement<Props>(node)) return [];
  return [
    ...(node.type === "button" ? [node] : []),
    ...buttons(node.props.children),
  ];
}

describe("LeftoverCover", () => {
  it("calls onRemove once when its button is pressed", () => {
    const onRemove = vi.fn();
    const found = buttons(LeftoverCover({ coverId: COVER, onRemove }));
    expect(found).toHaveLength(1);
    expect(onRemove).not.toHaveBeenCalled();
    found[0].props.onClick?.();
    expect(onRemove).toHaveBeenCalledTimes(1);
  });
});

describe.each(["publication", "press"] as const)("unlinked %s", (kind) => {
  it("parses and is released without the picture", () => {
    const live = siteWith({ kind, coverId: COVER });
    const draft = structuredClone(live);
    delete draft.software.recognitions[0].coverId;
    expect(SiteSchema.safeParse(draft).success).toBe(true);
    const release = applyUnits(live, draft, ["recognitions:sample-award"]);
    expect(release.software.recognitions[0]).not.toHaveProperty("coverId");
    expect(live.software.recognitions[0].coverId).toBe(COVER);
  });
});
