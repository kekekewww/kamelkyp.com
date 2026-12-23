import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PreviewBar } from "../../app/components/layout/preview-bar";
import { previewMeta } from "../../app/lib/cms/public/meta";

describe("preview bar", () => {
  it("says the page is not published and keeps the query when switching locale", () => {
    const html = renderToStaticMarkup(
      <PreviewBar locale="en" search="?locale=en&drafts=1" />,
    );
    expect(html).toMatch(
      /<aside class="preview-bar" aria-label="預覽" lang="zh-Hant">/,
    );
    expect(html).toContain(
      '<p class="preview-bar__status">預覽 · 尚未發布</p>',
    );
    expect(html).toContain('aria-label="預覽語言"');
    expect(html).toMatch(/href="\?locale=zh&amp;drafts=1">中文<\/a>/);
    expect(html).toMatch(
      /href="\?locale=en&amp;drafts=1" aria-current="page">英文<\/a>/,
    );
    expect(html).toMatch(/href="\/studio">關閉預覽<\/a>/);
    expect(html).toContain(
      '<p class="preview-bar__note">此頁的連結會開啟正式網站。</p>',
    );
    expect(html).not.toMatch(/\sstyle="/);
  });

  it("defaults to adding the locale when the URL has no query", () => {
    const html = renderToStaticMarkup(<PreviewBar locale="zh" search="" />);
    expect(html).toContain('href="?locale=en"');
    expect(html).toMatch(/href="\?locale=zh" aria-current="page">中文</);
  });
});

describe("preview title", () => {
  it("prefixes the previewed page's name and keeps the wordmark", () => {
    expect(previewMeta("Signal Garden")[0]).toEqual({
      title: "預覽：Signal Garden — KAMEL STUDIO",
    });
    expect(previewMeta("  訊號花園  ")[0]).toEqual({
      title: "預覽：訊號花園 — KAMEL STUDIO",
    });
  });

  it("calls a page without a title 未命名", () => {
    for (const title of ["", "   ", null, undefined]) {
      expect(previewMeta(title)[0]).toEqual({
        title: "預覽：未命名 — KAMEL STUDIO",
      });
    }
  });
});
