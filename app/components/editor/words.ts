import type { Site } from "../../lib/deck/schema";
import type { PageName } from "../../lib/deck/site";

type Pair = readonly [zh: string, en: string];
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
