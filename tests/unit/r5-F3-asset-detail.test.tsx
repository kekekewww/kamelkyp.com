/** F3: what the asset screen says and offers for pictures the pages use. */
import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";
import { MediaDetailView } from "../../app/components/studio/media/asset-detail";
import {
  StudioSessionProvider,
  ToastProvider,
} from "../../app/components/studio/ui";
import type { MediaDetailData } from "../../app/lib/cms/repositories/media-library.server";
import type { DeckPictureUse } from "../../app/lib/deck/picture-usage.server";

const text = { zh: "", en: "" };
function render(
  deckUses: DeckPictureUse[] | null,
  archivedAt: string | null = null,
) {
  const data: MediaDetailData = {
    asset: {
      id: "fake",
      kind: "image",
      source: "r2",
      state: "ready",
      storageKey: "test/fake",
      externalUrl: null,
      provider: "r2",
      filename: "fake.png",
      mimeType: "image/png",
      sizeBytes: 4,
      width: 10,
      height: 10,
      durationMs: null,
      title: text,
      alt: text,
      caption: text,
      credit: null,
      focalX: null,
      focalY: null,
      previewStartSeconds: null,
      previewEndSeconds: null,
      tags: [],
      createdAt: "2026-12-01T00:00:00Z",
      updatedAt: "2026-12-01T00:00:00Z",
      archivedAt,
    },
    summary: {
      id: "fake",
      kind: "image",
      filename: "fake.png",
      url: null,
      alt: text,
    },
    usages: [],
    deckUses,
    publicUrl: null,
    image: null,
    analysis: { host: null, enabled: false, corsHosts: [] },
    analysable: false,
  };
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => (
        <StudioSessionProvider
          initial={{ csrfToken: "c", csrfExpiresAt: "", ownerEmail: "o" }}
        >
          <ToastProvider>
            <MediaDetailView data={data} />
          </ToastProvider>
        </StudioSessionProvider>
      ),
    },
  ]);
  return renderToStaticMarkup(<Stub />);
}
const use = (value: Partial<DeckPictureUse> = {}): DeckPictureUse => ({
  collection: "recognitions",
  itemId: "w1",
  label: "假獎項",
  draft: true,
  live: true,
  ...value,
});
const REMOVE = ">刪除…</button>";
const ARCHIVE = 'value="archive"';
const FREE = "目前的草稿和已發布內容都沒有使用這個檔案。";

describe("媒體詳情的使用中提示", () => {
  it.each([
    ["recognitions", "得獎", "#recognition/w1"],
    ["videos", "影片", "#video/w1"],
    ["projects", "開發作品", "#project/w1"],
  ] as const)("%s 列出位置，沒有封存與刪除", (collection, type, hash) => {
    const html = render([use({ collection })]);
    expect(html).toContain(`studio-usages__type">${type}</span>`);
    expect(html).toContain(`href="/studio/edit${hash}"`);
    expect(html).toContain(">已上線<");
    expect(html).toContain("不能封存或刪除：假獎項。請先換掉圖片並發布。");
    for (const part of [REMOVE, ARCHIVE, FREE])
      expect(html).not.toContain(part);
  });

  it.each([
    ["award", "得獎"],
    ["publication", "發表"],
    ["press", "報導"],
  ] as const)("%s 標示為%s，連結與保護不變", (kind, type) => {
    const html = render([use({ kind })]);
    expect(html).toContain(`studio-usages__type">${type}</span>`);
    expect(html).toContain('href="/studio/edit#recognition/w1"');
    expect(html).toContain("不能封存或刪除：假獎項。請先換掉圖片並發布。");
    for (const part of [REMOVE, ARCHIVE, FREE])
      expect(html).not.toContain(part);
    const live = render([use({ kind, draft: false })]);
    expect(live).toContain(`studio-usages__type">${type}</span>`);
    expect(live).toContain('href="/studio/edit#recognitions"');
  });

  it("只在草稿、只在發布版分開說明", () => {
    expect(render([use({ live: false })])).toContain(">僅草稿<");
    const live = render([use({ draft: false })]);
    expect(live).toContain("草稿已換掉，發布後才會停用");
    expect(live).toContain('href="/studio/edit#recognitions"');
  });

  it("讀不到時不說可以刪，也不給按鈕", () => {
    const html = render(null);
    expect(html).toContain("無法確認");
    for (const part of [REMOVE, ARCHIVE, FREE])
      expect(html).not.toContain(part);
  });

  it("沒人用時照舊可以封存與刪除", () => {
    const html = render([]);
    for (const part of [REMOVE, ARCHIVE, FREE]) expect(html).toContain(part);
  });

  it("先前已封存又在使用的圖，說明網頁看不到並可還原", () => {
    const html = render([use()], "2026-12-02T00:00:00Z");
    expect(html).toContain("網頁現在不會顯示這張圖，還原後才會出現");
    expect(html).toContain('value="restore"');
    expect(html).not.toContain(REMOVE);
  });
});
