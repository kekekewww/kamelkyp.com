/**
 * Studio → Settings → Footer (wp3 spec §4.5, §6.1): the screen rendered with
 * the six seeded groups (custom Work & Resources with GitHub shown and
 * "Website repository" hidden).
 */
import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";
import { FooterSettings } from "../../app/components/studio/footer/footer-settings";
import {
  StudioSessionProvider,
  ToastProvider,
} from "../../app/components/studio/ui";
import {
  FOOTER_SYSTEM_GROUPS,
  type FooterSystemKey,
} from "../../app/lib/cms/public/footer";
import type {
  FooterScreenSources,
  StudioFooterGroup,
  StudioFooterLink,
} from "../../app/lib/cms/schemas/footer";

const text = (zh: string, en = zh) => ({ zh, en });
const FINGERPRINT = "f".repeat(64);

function render(element: React.ReactNode, path = "/studio/settings/footer") {
  const Stub = createRoutesStub([
    {
      path,
      Component: () => (
        <StudioSessionProvider
          initial={{ csrfToken: "csrf-1", csrfExpiresAt: "", ownerEmail: "o" }}
        >
          <ToastProvider>{element}</ToastProvider>
        </StudioSessionProvider>
      ),
    },
  ]);
  return renderToStaticMarkup(<Stub initialEntries={[path]} />);
}

function builtIn(key: FooterSystemKey): StudioFooterGroup {
  return {
    id: FOOTER_SYSTEM_GROUPS[key].seedId,
    key,
    kind: key,
    stored: true,
    label: { ...FOOTER_SYSTEM_GROUPS[key].label },
    enabled: true,
    hideable: FOOTER_SYSTEM_GROUPS[key].hideable,
    links: [],
    fingerprint: FINGERPRINT,
  };
}

function link(
  key: string,
  label: { zh: string; en: string },
  url: string,
  enabled: boolean,
  notes: string[] = [],
): StudioFooterLink {
  return {
    key,
    rows: {
      zh: { id: `${key}-zh`, url, enabled },
      en: { id: `${key}-en`, url, enabled },
    },
    label,
    url,
    enabled,
    notes,
  };
}

function workResources(links: StudioFooterLink[]): StudioFooterGroup {
  return {
    id: "seed-work-resources",
    key: "work_resources",
    kind: "custom",
    stored: true,
    label: text("作品與資源", "Work & Resources"),
    enabled: true,
    hideable: true,
    links,
    fingerprint: FINGERPRINT,
  };
}

const SEEDED_LINKS = [
  link("github", text("GitHub"), "https://github.com/kamel-fixture", true),
  link(
    "repository",
    text("網站專案", "Website repository"),
    "https://github.com/kamel-fixture/site",
    false,
  ),
];

function seededGroups(custom = workResources(SEEDED_LINKS)) {
  return [
    builtIn("navigate"),
    builtIn("services"),
    custom,
    builtIn("find_me"),
    builtIn("contact"),
    builtIn("legal"),
  ];
}

const SOURCES: FooterScreenSources = {
  navigation: [
    { key: "work", visible: true },
    { key: "services", visible: true },
    { key: "about", visible: true },
    { key: "writing", visible: true },
  ],
  serviceAreas: [],
  socialLinks: [
    {
      id: "social-1",
      label: text("IG", "Instagram"),
      url: "https://instagram.com/kamel-fixture",
    },
  ],
  contactEmail: "studio@example.com",
};

function screen(groups = seededGroups(), sources = SOURCES) {
  return render(<FooterSettings groups={groups} sources={sources} />);
}

function between(html: string, start: string, end: string): string {
  const from = html.indexOf(start);
  expect(from, start).toBeGreaterThanOrEqual(0);
  const to = html.indexOf(end, from + start.length);
  return html.slice(from, to === -1 ? undefined : to);
}

describe("footer settings screen", () => {
  it("lists the groups in footer order with a switch for each but Legal", () => {
    const html = screen();
    expect(html).toContain("<title>頁尾 — KAMEL STUDIO</title>");
    const list = between(html, 'aria-label="頁尾群組"', "新增群組");
    const positions = [
      "Navigate",
      "Services",
      "Work &amp; Resources",
      "Find Me",
      "Contact",
      "Legal",
    ].map((name) => list.indexOf(`studio-footer__name"><span>${name}</span>`));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    expect(html.match(/studio-footer__always">一律顯示</g)).toHaveLength(1);
    expect(html.match(/role="switch"/g)).toHaveLength(5);
    expect(html).toContain("每項變更儲存後立即上線。");
    expect(html).toContain('studio-footer__kind">網站導覽</p>');
    expect(html).toContain(
      'studio-footer__kind">自訂連結 · 顯示 1 / 2 個連結</p>',
    );
    expect(html).toMatch(
      /role="switch"[^>]*aria-label="顯示（頁尾的「Navigate」）"[^>]*>.*?<span class="p3-switch__label">顯示<\/span>/,
    );
  });

  it("links each built-in group to the screen that edits its links", () => {
    const html = screen();
    const nextToggle = 'visually-hidden">編輯「';
    const section = (name: string, next: string) =>
      between(html, `visually-hidden">編輯「${name}」`, next);
    expect(section("Navigate", nextToggle)).toContain(
      'href="/studio/settings/site"',
    );
    expect(section("Navigate", nextToggle)).toContain(
      "開啟「設定 → 網站設定」",
    );
    expect(section("Services", nextToggle)).toContain(
      'href="/studio/settings/site"',
    );
    expect(section("Find Me", nextToggle)).toContain('href="/studio/social"');
    expect(section("Find Me", nextToggle)).toContain("開啟社群連結");
    expect(section("Contact", nextToggle)).toContain(
      'href="/studio/settings/brand"',
    );
    expect(section("Legal", "新增群組")).toContain(
      'href="/studio/services/terms"',
    );
    expect(section("Legal", "新增群組")).toContain(
      "條款與隱私權頁面。這個群組一律顯示。",
    );
  });

  it("edits a custom group's links and only the labels of built-in groups", () => {
    const html = screen();
    const custom = between(
      html,
      'aria-label="群組：Work &amp; Resources"',
      "</form>",
    );
    expect(custom).toContain('aria-label="第 1 個連結的中文連結文字"');
    expect(custom).toContain('aria-label="第 1 個連結的英文連結文字"');
    expect(custom).toContain('aria-label="第 2 個連結的網址"');
    expect(custom).toContain(
      'placeholder="https://…、name@example.com 或 /works"',
    );
    expect(custom).toContain("將第 2 個連結上移");
    expect(custom).toContain("新增連結");
    expect(custom).toContain("儲存群組");
    expect(custom).toMatch(
      /name="links\.0\.label\.zh"[^>]*lang="zh-Hant"|lang="zh-Hant"[^>]*name="links\.0\.label\.zh"/,
    );
    expect(custom).toContain('name="links.1.url"');
    expect(custom).toContain('name="links.0.enabled:bool"');
    expect(custom).toMatch(/type="hidden" name="fingerprint" value="f{64}"/);
    expect(custom).toContain('value="save-group"');
    const navigate = between(html, 'aria-label="群組：Navigate"', "</form>");
    expect(navigate).toContain('value="save-group"');
    expect(navigate).not.toContain('name="links.');
    expect(navigate).toContain('studio-footer__locale-tag">中文</p>');
    expect(navigate).toContain('studio-footer__locale-tag">英文</p>');
    const legal = between(html, 'aria-label="群組：Legal"', "</form>");
    expect(legal).not.toContain('name="links.');
  });

  it("names each order handle with its position", () => {
    expect(screen()).toContain(
      "調整順序：Work &amp; Resources，第 3 個，共 6 個",
    );
  });

  it("previews the saved footer", () => {
    const html = screen();
    const preview = html.slice(html.indexOf("p3-footer-preview"));
    expect(preview).toContain("公開頁尾");
    expect(preview).toContain("GitHub");
    expect(preview).not.toContain("Website repository");
    expect(preview).toContain("Legal");
    expect(preview).toContain('aria-label="預覽語言"');
    expect(preview).toMatch(/aria-pressed="false">中文<\/button>/);
    expect(preview).toMatch(/aria-pressed="true">英文<\/button>/);
    expect(preview).toContain(
      "這裡顯示已儲存的頁尾；尚未儲存的變更會在儲存後出現。",
    );
  });

  it("adds groups through save-group without an id", () => {
    const html = screen();
    const add = between(html, "新增群組", "</section>");
    expect(add).toContain('aria-label="新的頁尾群組"');
    expect(add).toContain('value="save-group"');
    expect(add).not.toContain('name="id"');
    expect(add).toContain('name="enabled:bool"');
    expect(add).toContain("顯示在網站上");
    expect(add).toContain(
      "中文與英文都必填。新群組會排在「社群」、「聯絡」與「條款與網站」之前。",
    );
    expect(html).toContain("顯示 1 / 2 個連結");
  });

  it("shows load notes of legacy rows", () => {
    const html = screen(
      seededGroups(
        workResources([
          link("legacy", text("只有中文", ""), "https://example.com/zh", true, [
            "缺少英文連結文字，請在儲存前補上。",
          ]),
        ]),
      ),
    );
    expect(html).toContain("缺少英文連結文字，請在儲存前補上。");
  });

  it("asks for both labels without the publish wording", () => {
    const html = screen();
    expect(html).not.toContain("發布前必填");
    expect(html).toContain("中文與英文都必填。");
    expect(html).toContain("預設：導覽 / Navigate。");
    expect(html).not.toMatch(/Required in ZH|Default: /);
  });

  it("flags a shown group that would render nothing", () => {
    const html = screen(
      seededGroups(
        workResources([
          link("hidden", text("隱藏", "Hidden"), "https://example.com", false),
        ]),
      ),
    );
    expect(html).toContain("頁尾不會列出：沒有可顯示的連結。");
    expect(screen()).not.toContain("頁尾不會列出");
  });
});
