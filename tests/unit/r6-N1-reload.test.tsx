import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Section } from "../../app/components/editor/business-edits";
import {
  type BusinessPublish,
  type BusinessState,
  daysText,
} from "../../app/lib/cms/business-panel";

function fixture(baseTwd = 4000, versionCount = 1): BusinessState {
  return {
    prices: [
      {
        serviceId: "vocal_mix",
        visible: true,
        active: {
          id: `price-${versionCount}`,
          values: {
            baseTwd,
            perSongAfterFiveTwd: 0,
            studentDiscountBps: 0,
            rushBps: 0,
            consultationBps: 0,
            sourcePrepBps: 0,
          },
        },
        versionCount,
        next: null,
        termAmounts: [],
      },
    ],
    days: [
      {
        serviceId: "full_mix",
        id: "svc-full_mix",
        revision: 1,
        visible: true,
        text: daysText([3, 7]),
        draft: null,
      },
    ],
    footer: {
      token: "t",
      groupShown: true,
      links: [
        {
          key: "gh",
          platform: "other",
          label: "作品",
          shown: true,
          url: "https://example.com/one",
        },
      ],
    },
    email: { live: "a@example.com", revision: 1 },
  };
}

let live: BusinessState;
let posts: BusinessPublish[];
beforeEach(() => {
  live = fixture();
  posts = [];
  const data = new Map<string, string>();
  vi.stubGlobal("window", {
    sessionStorage: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
      removeItem: (key: string) => data.delete(key),
    },
  });
  vi.stubGlobal(
    "BroadcastChannel",
    class {
      postMessage() {}
    },
  );
  vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
    if (init?.method === "POST") posts.push(JSON.parse(String(init.body)));
    return Response.json(live);
  });
});
afterEach(() => vi.unstubAllGlobals());

// Keep only the tab's storage and the fake server across page loads.
async function reload() {
  vi.resetModules();
  const session = await import("../../app/components/editor/business-session");
  const edits = await import("../../app/components/editor/business-edits");
  const { BusinessNote } = await import("../../app/components/editor/dialogs");
  await session.load();
  const note = (section: Section) =>
    renderToStaticMarkup(<BusinessNote about={[section]} />);
  return { ...session, ...edits, note };
}

it("改價重載後提醒，重新確認才送出，成功後重載清除草稿和衝突", async () => {
  const first = await reload();
  first.setEdits("prices", { vocal_mix: "5000" });
  const old = first.confirmation("prices");
  live = fixture(6000, 2);
  const page = await reload();
  expect(page.getEdits().prices).toEqual({ vocal_mix: "5000" });
  expect(page.note("prices")).toContain("別的地方改過");
  await page.publish("prices", old);
  await page.publish("prices");
  expect(posts).toEqual([]);

  const confirmed = page.confirmation("prices");
  live = fixture(5000, 3);
  await page.publish("prices", confirmed);
  expect(posts).toEqual([
    {
      section: "prices",
      items: [
        {
          serviceId: "vocal_mix",
          baseTwd: 5000,
          activeId: "price-2",
          versionCount: 2,
        },
      ],
    },
  ]);
  expect(page.getEdits().prices).toEqual({});
  live = fixture(7000, 4);
  const next = await reload();
  expect(next.getEdits().prices).toEqual({});
  expect(next.note("prices")).toBe("");
}, 3000);

it("只改最長天數，重載後保留原本的最短天數", async () => {
  const first = await reload();
  first.setEdits("days", { "full_mix:to": "10" });
  const old = first.confirmation("days");
  live.days[0].revision = 2;
  live.days[0].text = daysText([8, 14]);
  const page = await reload();
  expect(page.note("days")).toContain("別的地方改過");
  await page.publish("days", old);
  await page.publish("days");
  expect(posts).toEqual([]);

  live.days[0].revision = 3;
  live.days[0].text = daysText([3, 10]);
  await page.publish("days", page.confirmation("days"));
  expect(posts).toEqual([
    {
      section: "days",
      items: [{ id: "svc-full_mix", revision: 2, from: 3, to: 10 }],
    },
  ]);
}, 3000);

it("重載後信箱和頁尾各自提醒，放棄信箱只清除信箱", async () => {
  const first = await reload();
  first.setEdits("email", { email: "b@example.com" });
  first.setEdits("footer", { gh: "https://example.com/two" });
  const email = first.confirmation("email");
  const footer = first.confirmation("footer");
  live.email = { live: "other@example.com", revision: 2 };
  live.footer.token = "t2";
  live.footer.links[0].url = "https://example.com/three";
  const page = await reload();
  for (const section of ["email", "footer"] as const) {
    expect(page.note(section)).toContain("別的地方改過");
    await page.publish(section);
  }
  await page.publish("email", email);
  await page.publish("footer", footer);
  expect(posts).toEqual([]);
  page.discard("email");
  expect(page.note("email")).toBe("");
  page.setEdits("email", { email: "third@example.com" });
  const edited = await reload();
  expect(edited.note("email")).toBe("");
  edited.discard("email");
  const next = await reload();
  expect(next.getEdits().email).toEqual({});
  expect(next.note("email")).toBe("");
  expect(next.getEdits().footer).toEqual({ gh: "https://example.com/two" });
  expect(next.note("footer")).toContain("別的地方改過");
  await next.publish("footer");
  expect(posts).toEqual([]);
}, 3000);

it("重載時原價未變，保留輸入且不誤報", async () => {
  const first = await reload();
  first.setEdits("prices", { vocal_mix: "5000" });
  const page = await reload();
  expect(page.getEdits().prices).toEqual({ vocal_mix: "5000" });
  expect(page.note("prices")).toBe("");
  expect(page.confirmation("prices")).toBe(first.confirmation("prices"));
}, 3000);

it("原值相同但價格版本改變，首讀仍要求重確認", async () => {
  const first = await reload();
  first.setEdits("prices", { vocal_mix: "5000" });
  live = fixture(4000, 2);
  const page = await reload();
  expect(page.note("prices")).toContain("別的地方改過");
  await page.publish("prices", first.confirmation("prices"));
  await page.publish("prices");
  expect(posts).toEqual([]);
  page.discard("prices");
  expect(window.sessionStorage.getItem("kamel-business")).toBeNull();
}, 3000);
