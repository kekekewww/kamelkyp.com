import type { Site } from "../../lib/deck/schema";
import type { PageName } from "../../lib/deck/site";
import { CODES } from "../deck/search-fill";

type Pair = readonly [zh: string, en: string];

type SearchGroup = {
  title: string;
  hint?: string;
  codes: readonly string[];
  fields: [key: string, name: string][];
};
const SERVICE_HINT =
  "四個服務都一樣：可用 {price}（現在的起價，如 NT$4,000，後面要自己寫「起」）和 {days}（現在的天數，已含「個工作日」）。開頭句是服務頁大標下看得到的那句；搜尋介紹是搜尋結果標題下的那段。空著或代換不到時，用服務的短描述。";
const service = (id: string, title: string, hint?: string): SearchGroup => ({
  title,
  hint,
  codes: CODES.service,
  fields: [
    [`${id}_lead`, "開頭句"],
    [`${id}_intro`, "搜尋介紹"],
  ],
});
/** Text for search engines and the service pages. Empty changes nothing. */
export const SEARCH: Record<PageName, SearchGroup[]> = {
  home: [
    {
      title: "首頁",
      hint: "可用 {vocalMixPrice}（人聲混音）、{fullMixPrice}（完整歌曲混音）、{simpleTransitionPrice}（簡單銜接）、{editTransitionPrice}（剪輯銜接），是各項現在的起價；{mixPrice}（混音起價）、{transitionPrice}（歌曲銜接起價）是兩項裡較低的。價格後面要自己寫「起」；{days}（四項服務的天數範圍，已含「個工作日」）。代換不到時，首頁就不放描述。",
      codes: CODES.home,
      fields: [["searchDesc", "描述"]],
    },
    service("vocal_mix", "人聲混音", SERVICE_HINT),
    service("full_mix", "完整歌曲混音"),
    service("simple_transition", "簡單銜接"),
    service("edit_transition", "剪輯銜接"),
  ],
  software: [
    {
      title: "開發頁",
      hint: "這兩格不能用代號。分頁標題後面會自動接「 — Kamel」。空著就用原本的。",
      codes: CODES.software,
      fields: [
        ["searchTitle", "分頁標題"],
        ["searchDesc", "描述"],
      ],
    },
  ],
};
const searchTexts = (page: PageName) =>
  Object.fromEntries(
    SEARCH[page].flatMap(({ title, fields }) =>
      fields.map(([key, name]) => [
        key,
        { name: `${title}${name}`, standard: ["", ""] as Pair },
      ]),
    ),
  );
/** Text the owner can change: its name here, and what an empty one shows. */
export const TEXTS: Record<
  PageName,
  Record<string, { name: string; standard: Pair }>
> = {
  home: {
    machine: {
      name: "首頁標題（搜尋和報讀用）",
      standard: ["Kamel 混音與歌曲銜接", "Kamel, mixing and song transitions"],
    },
    works: { name: "作品標題", standard: ["作品", "Work"] },
    video: { name: "幕後標題", standard: ["幕後", "Making of"] },
    services: { name: "價格標題", standard: ["價格", "Prices"] },
    processTitle: { name: "流程標題", standard: ["流程", "Steps"] },
    brief: { name: "流程第一步", standard: ["需求告知", "Brief"] },
    quote: {
      name: "流程第二步",
      standard: ["報價與確認", "Quote and confirm"],
    },
    production: { name: "流程第三步", standard: ["製作", "Production"] },
    delivery: {
      name: "流程第四步",
      standard: ["交付與修改", "Delivery and revisions"],
    },
    contactTitle: { name: "聯絡標題", standard: ["聯絡", "Contact"] },
    ...searchTexts("home"),
  },
  software: {
    hero: {
      name: "開發頁標題",
      standard: ["Kamel 做跟聲音有關的軟體", "Kamel builds software for sound"],
    },
    asks: { name: "接案標題", standard: ["接案", "For hire"] },
    web: { name: "接案第一項", standard: ["互動網頁", "Interactive web"] },
    app: {
      name: "接案第二項",
      standard: ["電腦程式與外掛", "Desktop & plug-ins"],
    },
    mobile: { name: "接案第三項", standard: ["手機 App", "Mobile apps"] },
    site: { name: "接案第四項", standard: ["網站", "Websites"] },
    honors: {
      name: "得獎與發表標題",
      standard: ["得獎與發表", "Awards and talks"],
    },
    contact: { name: "寫信按鈕", standard: ["寫信給 Kamel", "Email Kamel"] },
    ...searchTexts("software"),
  },
};
export const SECTIONS: Record<PageName, Record<string, string>> = {
  home: {
    machine: "試聽機器",
    works: "作品",
    video: "幕後",
    services: "價格",
    process: "流程",
    contact: "聯絡",
  },
  software: {
    hero: "標題和主打",
    works: "其他作品",
    asks: "接案",
    honors: "得獎與發表",
    contact: "聯絡",
  },
};
export const PAGE_NAME: Record<PageName, string> = {
  home: "音樂首頁",
  software: "開發頁",
};
export const LIST_NAME = {
  tracks: "歌曲",
  videos: "影片",
  projects: "開發作品",
  recognitions: "得獎與發表",
} as const;

/** What the page shows for a text, with the standard wording filled in. */
export function shownText(site: Site, page: PageName, key: string) {
  const own = site[page].text[key];
  const [zh, en] = TEXTS[page][key]?.standard ?? ["", ""];
  return { zh: own?.zh || zh, en: own?.en || en };
}
/** Stores one language. Text equal to the standard wording is not stored. */
export function setText(
  site: Site,
  page: PageName,
  key: string,
  lang: "zh" | "en",
  value: string,
) {
  const [zh, en] = TEXTS[page][key]?.standard ?? ["", ""];
  const clean = value.replace(/\s*\n\s*/g, " ");
  const text = { ...(site[page].text[key] ?? { zh: "", en: "" }) };
  text[lang] = clean.trim() === (lang === "zh" ? zh : en) ? "" : clean;
  if (text.zh || text.en) site[page].text[key] = text;
  else delete site[page].text[key];
}
