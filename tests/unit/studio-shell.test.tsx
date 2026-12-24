import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import {
  activeNavItem,
  GO_TO_SHORTCUTS,
  STUDIO_NAV,
} from "../../app/components/studio/shell/nav";
import { StudioPage } from "../../app/components/studio/shell/studio-page";
import { StudioShell } from "../../app/components/studio/shell/studio-shell";
import { ShortcutHelp } from "../../app/components/studio/ui/shortcut-help";

function renderShell(path: string) {
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[path]}>
      <StudioShell
        ownerEmail="owner@example.com"
        attentionCount={8}
        pendingCommissions={2}
      >
        <p>Page body</p>
      </StudioShell>
    </MemoryRouter>,
  );
}

describe("Studio navigation", () => {
  it("names the groups and sections in Chinese", () => {
    expect(
      STUDIO_NAV.map((group) => [
        group.label,
        group.items.map((item) => item.label),
      ]),
    ).toEqual([
      ["", ["總覽"]],
      ["內容", ["作品", "音樂", "獲獎與肯定", "文章", "服務"]],
      ["網站", ["主頁", "社群連結", "媒體庫"]],
      ["設定", ["品牌", "網站設定", "分類與標籤", "頁尾"]],
      ["營運", ["委託", "價格", "條款"]],
    ]);
  });

  it("keeps every go-to shortcut key", () => {
    expect([...GO_TO_SHORTCUTS]).toEqual([
      ["h", "/studio/overview"],
      ["p", "/studio/projects"],
      ["m", "/studio/music"],
      ["r", "/studio/recognition"],
      ["w", "/studio/writing"],
      ["s", "/studio/services"],
      ["o", "/studio/homepage"],
      ["l", "/studio/social"],
      ["d", "/studio/media"],
      [",", "/studio/settings/brand"],
    ]);
  });

  it("resolves the active item by the longest matching path", () => {
    expect(activeNavItem("/studio/overview")?.label).toBe("總覽");
    expect(activeNavItem("/studio/projects/new")?.label).toBe("作品");
    expect(activeNavItem("/studio/services/abc")?.label).toBe("服務");
    expect(activeNavItem("/studio/services/pricing")?.label).toBe("價格");
    expect(activeNavItem("/studio/services/pricing/full_mix")?.label).toBe(
      "價格",
    );
    expect(activeNavItem("/studio/services/terms/common/zh")?.label).toBe(
      "條款",
    );
    expect(activeNavItem("/studio/settings/brand")?.label).toBe("品牌");
    expect(activeNavItem("/studio/settings/site")?.label).toBe("網站設定");
    expect(activeNavItem("/elsewhere")).toBeNull();
  });
});

describe("Studio shell", () => {
  it("renders the wordmark, every section link and the page body", () => {
    const html = renderShell("/studio/projects");
    expect(html).toContain('aria-label="KAMEL STUDIO"');
    expect(html).toContain('aria-label="Studio 導覽"');
    for (const group of STUDIO_NAV) {
      if (group.label) {
        expect(html).toContain(
          `<p class="studio-nav__label">${group.label}</p>`,
        );
      }
    }
    for (const item of STUDIO_NAV.flatMap((group) => group.items)) {
      expect(html).toContain(`href="${item.to}"`);
      expect(html).toContain(`<span>${item.label}</span>`);
    }
    expect(html).toContain('id="studio-main"');
    expect(html).toContain("Page body");
    expect(html).toMatch(/<a[^>]*href="#studio-main"[^>]*>跳至主要內容<\/a>/);
    expect(html).toMatch(/aria-expanded="false"[^>]*>選單<\/button>/);
  });

  it("marks exactly the current section", () => {
    const html = renderShell("/studio/projects/abc");
    const current = html.match(/aria-current="page"/g) ?? [];
    expect(current).toHaveLength(1);
    const currentLink = html.match(/<a[^>]*aria-current="page"[^>]*>/)?.[0];
    expect(currentLink).toContain('href="/studio/projects"');
  });

  it("reads the badge counts out in Chinese", () => {
    const html = renderShell("/studio");
    // One string per link name: a visually-hidden count after the visible
    // label would read as its own chunk ("總覽 ，8 項需要處理").
    expect(html).toMatch(
      /<a[^>]*aria-label="總覽，8 項需要處理"[^>]*><span>總覽<\/span><span class="studio-nav__count"><span aria-hidden="true">8<\/span><\/span><\/a>/,
    );
    expect(html).toMatch(
      /<a[^>]*aria-label="委託，2 件待審閱"[^>]*><span>委託<\/span><span class="studio-nav__count"><span aria-hidden="true">2<\/span><\/span><\/a>/,
    );
    expect(html).not.toContain("待審核");
  });

  it("links out to preview, live site and Access sign-out", () => {
    const html = renderShell("/studio");
    expect(html).toMatch(
      /href="\/studio\/preview\/home\?drafts=1"[^>]*><span>預覽網站<\/span>/,
    );
    expect(html).toMatch(/href="\/zh"[^>]*><span>正式網站<\/span>/);
    expect(html).toMatch(/href="\/cdn-cgi\/access\/logout"[^>]*>登出<\/a>/);
    expect(html).toContain(">鍵盤快捷鍵</button>");
    expect(html).toContain("owner@example.com");
  });
});

describe("Studio page", () => {
  it("sets the document title as the page name and the wordmark", () => {
    const html = renderToStaticMarkup(
      <StudioPage title="作品">
        <p>Body</p>
      </StudioPage>,
    );
    expect(html).toContain("<title>作品 — KAMEL STUDIO</title>");
    expect(html).toContain(">作品</h1>");
  });
});

describe("Keyboard shortcut help", () => {
  it("lists every shortcut in Chinese and keeps the keys", () => {
    const html = renderToStaticMarkup(<ShortcutHelp open onClose={() => {}} />);
    expect(html).toContain('id="studio-shortcuts-title">鍵盤快捷鍵</h2>');
    expect(html).toContain(">關閉</button>");
    // Key cells hold key names only; the prose 再按 sits between them.
    const rows = [...html.matchAll(/<dt>(.*?)<\/dt><dd>([^<]*)<\/dd>/g)].map(
      (match) => [match[1], match[2]],
    );
    expect(rows).toEqual([
      ["<kbd>Mod + S</kbd>", "儲存"],
      ["<kbd>Mod + Shift + Enter</kbd>", "預覽變更（編輯器）"],
      ["<kbd>/</kbd>", "移到清單的搜尋欄"],
      ["<kbd>n</kbd>", "新增項目（清單頁）"],
      [
        "<kbd>g</kbd> 再按 <kbd>h p m r w s</kbd>",
        "總覽、作品、音樂、獲獎與肯定、文章、服務",
      ],
      ["<kbd>g</kbd> 再按 <kbd>l d o ,</kbd>", "社群連結、媒體庫、主頁、設定"],
      ["<kbd>Alt + ↑ / ↓</kbd>", "移動焦點所在的列（手動排序）"],
      [
        "<kbd>Space / Enter</kbd>",
        "在拖曳把手上：拿起或放下一列，拿起後用方向鍵移動",
      ],
      ["<kbd>Escape</kbd>", "關閉面板、對話框或選單"],
      ["<kbd>?</kbd>", "顯示這份說明"],
    ]);
    expect(html).not.toMatch(/<kbd>[^<]*再按/);
    expect(html).toContain(">發布沒有快捷鍵，一定要親手點按。</p>");
  });

  it("renders nothing while closed", () => {
    expect(
      renderToStaticMarkup(<ShortcutHelp open={false} onClose={() => {}} />),
    ).toBe("");
  });
});
