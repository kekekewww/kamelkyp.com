import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  getEdits,
  SECTIONS,
  setEdits,
} from "../../app/components/editor/business-edits";
import {
  confirmation,
  load,
  publish,
  refresh,
  resetSession,
} from "../../app/components/editor/business-session";
import { BusinessNote } from "../../app/components/editor/dialogs";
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
    footer: { links: [], token: "t", groupShown: true },
    email: { live: "a@example.com", revision: 1 },
  };
}

let live: BusinessState;
let posts: BusinessPublish[];
beforeEach(async () => {
  live = fixture();
  posts = [];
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
  resetSession();
  for (const section of SECTIONS) setEdits(section, {});
  await load();
});
afterEach(() => vi.unstubAllGlobals());

it("價格背景更新後保留輸入，舊確認或未確認都不能發布", async () => {
  setEdits("prices", { vocal_mix: "5000" });
  const old = confirmation("prices");
  expect(old).toBeTruthy();
  live = fixture(6000, 2);
  await refresh();
  expect(renderToStaticMarkup(<BusinessNote />)).toContain("別的地方改過");
  await publish("prices", old);
  await publish("prices");
  expect(posts).toEqual([]);
  expect(getEdits().prices).toEqual({ vocal_mix: "5000" });

  live = fixture(5000, 3);
  await publish("prices", confirmation("prices"));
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
  expect(getEdits().prices).toEqual({});
}, 3000);

it("只改最長天數，背景更新後仍以原先的最短天數重新確認", async () => {
  setEdits("days", { "full_mix:to": "10" });
  const old = confirmation("days");
  expect(old).toBeTruthy();
  live.days[0].revision = 2;
  live.days[0].text = daysText([8, 14]);
  await refresh();
  expect(renderToStaticMarkup(<BusinessNote about={["days"]} />)).toContain(
    "別的地方改過",
  );
  expect(getEdits().days).toEqual({
    "full_mix:from": "3",
    "full_mix:to": "10",
  });
  await publish("days", old);
  await publish("days");
  expect(posts).toEqual([]);

  live.days[0].revision = 3;
  live.days[0].text = daysText([3, 10]);
  await publish("days", confirmation("days"));
  expect(posts).toEqual([
    {
      section: "days",
      items: [{ id: "svc-full_mix", revision: 2, from: 3, to: 10 }],
    },
  ]);
}, 3000);

it("價格衝突不影響信箱確認，發布信箱後仍保留價格衝突", async () => {
  setEdits("prices", { vocal_mix: "5000" });
  setEdits("email", { email: "b@example.com" });
  const email = confirmation("email");
  live = fixture(6000, 2);
  await refresh();
  expect(renderToStaticMarkup(<BusinessNote about={["email"]} />)).toBe("");
  live.email = { live: "b@example.com", revision: 2 };
  await publish("email", email);
  expect(posts).toEqual([
    { section: "email", revision: 1, value: "b@example.com" },
  ]);
  expect(getEdits().prices).toEqual({ vocal_mix: "5000" });
  expect(renderToStaticMarkup(<BusinessNote about={["prices"]} />)).toContain(
    "別的地方改過",
  );
  await publish("prices");
  expect(posts).toHaveLength(1);
}, 3000);

it("信箱和頁尾同時改過，各區舊確認都失效，重讀不解除衝突", async () => {
  live.footer.links = [
    {
      key: "gh",
      platform: "other",
      label: "作品",
      shown: true,
      url: "https://example.com/one",
    },
  ];
  await refresh();
  setEdits("footer", { gh: "https://example.com/two" });
  setEdits("email", { email: "new@example.com" });
  const footer = confirmation("footer");
  const email = confirmation("email");
  live.footer.token = "t2";
  live.footer.links[0].url = "https://example.com/three";
  live.email = { live: "other@example.com", revision: 2 };
  await refresh();
  await refresh();
  await publish("footer", footer);
  await publish("email", email);
  expect(posts).toEqual([]);
  for (const section of ["footer", "email"] as const) {
    expect(renderToStaticMarkup(<BusinessNote about={[section]} />)).toContain(
      "別的地方改過",
    );
  }
}, 3000);

it("同一區再遇到背景衝突，不沿用上一次的發布成功提示", async () => {
  setEdits("prices", { vocal_mix: "5000" });
  live = fixture(5000, 2);
  await publish("prices", confirmation("prices"));
  setEdits("prices", { vocal_mix: "5500" });
  live = fixture(6000, 3);
  await refresh();
  const message = renderToStaticMarkup(<BusinessNote />);
  expect(message).not.toContain("發布好了");
  expect(message).toContain("別的地方改過");
}, 3000);
