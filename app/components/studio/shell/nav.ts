/**
 * Studio navigation (admin-architecture §4.1). One source for the sidebar,
 * the mobile menu and the `g` + key shortcuts (§4.15).
 */

interface StudioNavItem {
  label: string;
  to: string;
  /** Second key of the `g` chord (Go to …). */
  shortcut?: string;
  /** Exact match only (the Studio home). */
  end?: boolean;
  /** Which badge count to show next to the label. */
  count?: "attention" | "commissions";
}

interface StudioNavGroup {
  label: string;
  items: StudioNavItem[];
}

export const STUDIO_NAV: readonly StudioNavGroup[] = [
  {
    // The home item stands alone at the top (no group label).
    label: "",
    items: [
      {
        label: "總覽",
        to: "/studio/overview",
        shortcut: "h",
        end: true,
        count: "attention",
      },
    ],
  },
  {
    label: "內容",
    items: [
      { label: "作品", to: "/studio/projects", shortcut: "p" },
      { label: "音樂", to: "/studio/music", shortcut: "m" },
      { label: "獲獎與肯定", to: "/studio/recognition", shortcut: "r" },
      { label: "文章", to: "/studio/writing", shortcut: "w" },
      { label: "服務", to: "/studio/services", shortcut: "s" },
    ],
  },
  {
    label: "網站",
    items: [
      { label: "主頁", to: "/studio/homepage", shortcut: "o" },
      { label: "社群連結", to: "/studio/social", shortcut: "l" },
      { label: "媒體庫", to: "/studio/media", shortcut: "d" },
    ],
  },
  {
    label: "設定",
    items: [
      { label: "品牌", to: "/studio/settings/brand", shortcut: "," },
      { label: "網站設定", to: "/studio/settings/site" },
      { label: "分類與標籤", to: "/studio/settings/taxonomies" },
      { label: "頁尾", to: "/studio/settings/footer" },
    ],
  },
  {
    label: "營運",
    items: [
      { label: "委託", to: "/studio/commissions", count: "commissions" },
      { label: "價格", to: "/studio/services/pricing" },
      { label: "條款", to: "/studio/services/terms" },
    ],
  },
];

/** `g` chord targets: key → path. */
export const GO_TO_SHORTCUTS: ReadonlyMap<string, string> = new Map(
  STUDIO_NAV.flatMap((group) => group.items)
    .filter((item) => item.shortcut)
    .map((item) => [item.shortcut as string, item.to]),
);

/** The nav item a pathname belongs to (longest matching prefix wins). */
export function activeNavItem(pathname: string): StudioNavItem | null {
  const path = pathname.replace(/\/+$/, "") || "/";
  let best: StudioNavItem | null = null;
  for (const item of STUDIO_NAV.flatMap((group) => group.items)) {
    const match = item.end
      ? path === item.to
      : path === item.to || path.startsWith(`${item.to}/`);
    if (match && (!best || item.to.length > best.to.length)) best = item;
  }
  return best;
}
