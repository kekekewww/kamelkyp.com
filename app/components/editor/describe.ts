import type { Site } from "../../lib/deck/schema";
import {
  type Change,
  COLLECTIONS,
  type Collection,
  type Item,
  rows,
  same,
  unitValue,
} from "../../lib/deck/site";
import { LIST_NAME, SECTIONS, shownText, TEXTS } from "./words";

export type Line = [label: string, from: string, to: string];
export type Described = { what: string; title: string; lines: Line[] };

const NOUN: Record<Collection, string> = {
  tracks: "歌曲",
  videos: "影片",
  projects: "開發作品",
  recognitions: "得獎與發表",
};
const VALUES: Record<string, Record<string, string>> = {
  category: { mix: "混音", original: "原創", transition: "歌曲銜接" },
  source: {
    title: "只列曲名",
    youtube: "YouTube",
    instagram: "Instagram",
    file: "自己的檔案",
  },
  comparison: {
    mix: "混音前後",
    vocal: "人聲",
    transition: "銜接",
    none: "不比較",
  },
  kind: { award: "得獎", publication: "發表", press: "報導" },
  placement: { home: "幕後", track: "歌曲裡", software: "開發作品裡" },
};
const FIELDS: Record<string, string> = {
  title: "名稱",
  listed: "放在網頁上",
  playable: "可以播放",
  category: "分類",
  subtitle: "小字",
  source: "怎麼放",
  afterId: "完成版音檔",
  beforeId: "處理前音檔",
  vocalId: "處理後人聲",
  videoId: "影片",
  comparison: "比較方式",
  highlight: "差別明顯的地方",
  cue: "開始的地方",
  end: "結束的地方",
  sourceId: "影片來源",
  placement: "放在哪裡",
  embed: "在頁面裡播",
  coverId: "封面",
  rank: "名次",
  durationMs: "長度",
  description: "說明",
  role: "角色",
  technology: "技術",
  screenIds: "畫面",
  actions: "連結",
  kind: "種類",
  date: "日期",
  url: "來源連結",
};
const time = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds) % 60).padStart(2, "0")}`;

function say(key: string, value: unknown): string {
  if (value === undefined || value === null || value === "") return "沒有";
  if (typeof value === "boolean") return value ? "是" : "否";
  if (VALUES[key]) return VALUES[key][String(value)] ?? String(value);
  // File ids mean nothing to a reader.
  if (/Id$/.test(key)) return "有";
  if (["highlight", "cue", "end"].includes(key)) return time(Number(value));
  if (key === "durationMs") return time(Number(value) / 1000);
  if (key === "screenIds") return `${(value as string[]).length} 張`;
  if (key === "actions")
    return (
      (value as { label: { zh: string }; url: string }[])
        .map((action) => `${action.label.zh} ${action.url}`)
        .join("、") || "沒有"
    );
  return String(value);
}
function fieldLines(from: Item, to: Item): Line[] {
  const [a, b] = [from, to] as unknown as Record<string, unknown>[];
  const lines: Line[] = [];
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (key === "id" || same(a[key], b[key])) continue;
    const label = FIELDS[key] ?? key;
    const pair = [a[key], b[key]] as ({ zh: string; en: string } | undefined)[];
    if (pair.some((v) => v && typeof v === "object" && "zh" in v)) {
      for (const [lang, name] of [
        ["zh", ""],
        ["en", "（英文）"],
      ] as const)
        if ((pair[0]?.[lang] ?? "") !== (pair[1]?.[lang] ?? ""))
          lines.push([
            label + name,
            pair[0]?.[lang] || "沒有",
            pair[1]?.[lang] || "沒有",
          ]);
    } else if (/Id$/.test(key) && a[key] && b[key])
      lines.push([label, "原本的", "換成新的"]);
    else lines.push([label, say(key, a[key]), say(key, b[key])]);
  }
  return lines;
}

/** One change in the owner's words: what visitors see now, and will see. */
export function describe(
  change: Change,
  live: Site | null,
  draft: Site,
): Described {
  const [kind, page, key] = change.id.split(":");
  if (kind === "text") {
    const from = live ? shownText(live, change.page, key) : { zh: "", en: "" };
    const to = shownText(draft, change.page, key);
    return {
      what: "文字",
      title: TEXTS[change.page][key]?.name ?? key,
      lines: (["zh", "en"] as const)
        .filter((lang) => from[lang] !== to[lang])
        .map((lang) => [
          lang === "zh" ? "中文" : "英文",
          from[lang] || "沒有",
          to[lang] || "沒有",
        ]),
    };
  }
  if (kind === "show") {
    const on = draft[change.page].sections[key] !== false;
    return {
      what: "區塊",
      title: SECTIONS[change.page][key] ?? key,
      lines: [["放在網頁上", on ? "否" : "是", on ? "是" : "否"]],
    };
  }
  if (kind === "layout")
    return { what: "版面", title: "區塊的順序", lines: [] };
  if (kind === "sort") {
    const name = page as Collection;
    const order = (site: Site) =>
      (rows(site, name) as Item[])
        .filter((row) => row.listed)
        .slice(0, 4)
        .map((row) => row.title.zh)
        .join("、");
    return {
      what: "順序",
      title: `${LIST_NAME[name]}的順序`,
      lines: live ? [["最前面", order(live), order(draft)]] : [],
    };
  }
  const name = kind as Collection;
  const from = live && (unitValue(live, change.id) as Item | undefined);
  const to = unitValue(draft, change.id) as Item | undefined;
  const title = (to ?? from)?.title.zh ?? "";
  if (!from?.listed) return { what: `新的${NOUN[name]}`, title, lines: [] };
  if (!to) return { what: `拿掉${NOUN[name]}`, title, lines: [] };
  return { what: NOUN[name], title, lines: fieldLines(from, to) };
}
/** The panel where a change is made. */
export function panelOf(id: string) {
  const [kind, item] = id.split(":");
  if (kind === "text") return { name: "texts" as const };
  if (kind === "show" || kind === "layout")
    return { name: "sections" as const };
  if (kind === "sort") return { name: item as Collection };
  return {
    name: (
      {
        tracks: "track",
        videos: "video",
        projects: "project",
        recognitions: "recognition",
      } as const
    )[kind as Collection],
    id: item,
  };
}
export const isItem = (id: string) => id.split(":")[0] in COLLECTIONS;
