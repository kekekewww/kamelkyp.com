/** Unpublished prices, days, links and email: status, overview and previews. */
import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeckPage } from "../../app/components/deck/page";
import {
  type Edits,
  getEdits,
  SECTIONS,
  type Section,
  setEdits,
} from "../../app/components/editor/business-edits";
import {
  BusinessPanel,
  SectionFoot,
} from "../../app/components/editor/business-panel";
import {
  valuesOf,
  withBusiness,
} from "../../app/components/editor/business-preview";
import {
  discard,
  load,
  publish,
  refresh,
  resetSession,
  subscribe,
} from "../../app/components/editor/business-session";
import { usePendingBusiness } from "../../app/components/editor/business-status";
import {
  type Editor,
  EditorContext,
} from "../../app/components/editor/context";
import { Look, Review } from "../../app/components/editor/dialogs";
import { EditorStore } from "../../app/components/editor/store";
import { type BusinessState, daysText } from "../../app/lib/cms/business-panel";
import type { DeckData } from "../../app/lib/deck/public.server";
import { type Site, SiteSchema } from "../../app/lib/deck/schema";
import { SERVICE_IDS } from "../../app/lib/services/service-id";

const AMOUNTS = {
  vocal_mix: 4000,
  full_mix: 8000,
  simple_transition: 1000,
  edit_transition: 4000,
};
const DAYS = {
  vocal_mix: [5, 7],
  full_mix: [7, 14],
  simple_transition: [3, 5],
  edit_transition: [7, 14],
} as const;
const link = (key: string, url: string, shown: boolean) => ({
  key,
  platform: "other",
  label: key,
  url,
  shown,
});
function fixture(vocal = AMOUNTS.vocal_mix, versionCount = 1): BusinessState {
  return {
    prices: SERVICE_IDS.map((serviceId) => ({
      serviceId,
      visible: true,
      active: {
        id: `${serviceId}-${versionCount}`,
        values: {
          baseTwd: serviceId === "vocal_mix" ? vocal : AMOUNTS[serviceId],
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
    })),
    days: SERVICE_IDS.map((serviceId) => ({
      serviceId,
      id: `svc-${serviceId}`,
      revision: 1,
      visible: true,
      text: daysText(DAYS[serviceId]),
      draft: null,
    })),
    footer: {
      links: [
        link("ig", "https://instagram.com/example", true),
        link("gh", "https://github.com/example", false),
      ],
      token: "t1",
      groupShown: true,
    },
    email: { live: "hi@kamelkyp.com", revision: 1 },
  };
}
const EDITS: Edits = {
  prices: { vocal_mix: "4500" },
  days: { "full_mix:to": "21" },
  footer: { ig: "", gh: "https://github.com/new" },
  email: { email: "new@example.com" },
};

function Names() {
  return usePendingBusiness().join("、") || "無";
}
const pending = () => renderToStaticMarkup(<Names />);

let answers: (() => Promise<Response> | Response)[] = [];
let posts: { section: Section }[] = [];
const announced = vi.fn();
beforeEach(() => {
  answers = [];
  posts = [];
  announced.mockClear();
  vi.stubGlobal(
    "BroadcastChannel",
    class {
      postMessage = announced;
      addEventListener() {}
      removeEventListener() {}
    },
  );
  vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
    if (init?.body) posts.push(JSON.parse(String(init.body)));
    const next = answers.shift();
    if (!next) throw new TypeError("offline");
    return next();
  });
  resetSession();
  for (const section of SECTIONS) setEdits(section, {});
});
afterEach(() => vi.unstubAllGlobals());
const answer = (state: BusinessState, status = 200) =>
  answers.push(() => Response.json(state, { status }));
const type = (edits: Partial<Edits>) => {
  for (const section of SECTIONS)
    if (edits[section]) setEdits(section, edits[section]);
};

describe("what is waiting to be published", () => {
  it("is nothing until something differs from what visitors see", async () => {
    expect(pending()).toBe("無");
    answer(fixture());
    await load();
    expect(pending()).toBe("無");
    type({
      prices: { vocal_mix: "4,000" },
      email: { email: "hi@kamelkyp.com" },
    });
    expect(pending()).toBe("無");
    type(EDITS);
    expect(pending()).toBe("價格、天數、頁尾連結、聯絡信箱");
  });

  it("does not say all is published before, or without, a first answer", async () => {
    type({ prices: { vocal_mix: "4500" } });
    expect(pending()).toBe("價格");
    await load();
    expect(pending()).toBe("價格");
    answer(fixture(4500));
    await load();
    expect(pending()).toBe("無");
  });

  it("still counts a field that is not filled in properly", async () => {
    answer(fixture());
    await load();
    type({ prices: { vocal_mix: "" }, days: { "vocal_mix:from": "99" } });
    expect(pending()).toBe("價格、天數");
  });

  it("drops only the section that was published", async () => {
    answer(fixture());
    await load();
    type(EDITS);
    answer(fixture(4500, 2));
    await publish("prices");
    expect(posts.map((post) => post.section)).toEqual(["prices"]);
    expect(pending()).toBe("天數、頁尾連結、聯絡信箱");
    expect(getEdits().days).toEqual(EDITS.days);
    expect(announced).toHaveBeenCalledTimes(1);
  });

  it("keeps the section after a conflict, against the newer values", async () => {
    answer(fixture());
    await load();
    type({ prices: { vocal_mix: "4500" } });
    answers.push(() => Response.json({ code: "stale" }, { status: 409 }));
    answer(fixture(4200, 2));
    await publish("prices");
    expect(posts).toHaveLength(1);
    expect(pending()).toBe("價格");
    expect(announced).not.toHaveBeenCalled();
    expect(renderToStaticMarkup(<BusinessPanel section="prices" />)).toContain(
      "訪客現在看到 NT$4,200",
    );
  });

  it("forgets one section, with the message about it, on request", async () => {
    answer(fixture());
    await load();
    type({
      prices: { vocal_mix: "4500" },
      email: { email: "new@example.com" },
    });
    answers.push(() => Response.json({ code: "stale" }, { status: 409 }));
    answer(fixture(4200, 2));
    await publish("prices");
    expect(overview()).toContain("別的地方改過");
    discard("prices");
    expect(overview()).not.toContain("別的地方改過");
    expect(pending()).toBe("聯絡信箱");
  });

  it("clears when the newer values are the same as what was typed", async () => {
    answer(fixture());
    await load();
    type({ prices: { vocal_mix: "4500" } });
    answer(fixture(4500, 2));
    await refresh();
    expect(pending()).toBe("無");
  });

  it("never lets a slow read replace what was just published", async () => {
    answer(fixture());
    await load();
    type({ prices: { vocal_mix: "4500" } });
    let slow: (response: Response) => void = () => {};
    answers.push(() => new Promise((resolve) => (slow = resolve)));
    const reading = refresh();
    answer(fixture(4500, 2));
    await publish("prices");
    slow(Response.json(fixture()));
    await reading;
    type({ prices: { vocal_mix: "4500" } });
    expect(pending()).toBe("無");
  });
});

describe("closing or reloading the tab", () => {
  const listeners = new Map<string, (event: Event) => void>();
  const target = {
    addEventListener: (name: string, run: (event: Event) => void) =>
      listeners.set(name, run),
    removeEventListener: (name: string) => listeners.delete(name),
  };
  const asks = () => {
    const event = new Event("beforeunload", { cancelable: true });
    listeners.get("beforeunload")?.(event);
    return event.defaultPrevented;
  };
  let stop = () => {};
  beforeEach(() => {
    listeners.clear();
    vi.stubGlobal("window", target);
    vi.stubGlobal("document", target);
    stop = subscribe(() => {});
  });
  afterEach(() => stop());

  it.each(SECTIONS)(
    "asks while %s waits, until it is taken back",
    async (name) => {
      answer(fixture());
      await load();
      expect(asks()).toBe(false);
      type({ [name]: EDITS[name] });
      expect(asks()).toBe(true);
      discard(name);
      expect(asks()).toBe(false);
    },
  );
  it("asks until the last waiting section is published", async () => {
    answer(fixture());
    await load();
    type({ prices: EDITS.prices, email: EDITS.email });
    answer(fixture(4500, 2));
    await publish("prices");
    expect(asks()).toBe(true);
    const state = fixture(4500, 2);
    state.email = { live: "new@example.com", revision: 2 };
    answer(state);
    await publish("email");
    expect(asks()).toBe(false);
  });
  it("asks after a refused publish and before the first read", async () => {
    type({ prices: EDITS.prices });
    expect(asks()).toBe(true);
    answer(fixture());
    await load();
    answers.push(() => Response.json({ code: "stale" }, { status: 409 }));
    answer(fixture(4200, 2));
    await publish("prices");
    expect(asks()).toBe(true);
  });
  it("does not ask for a value typed back to what visitors see", async () => {
    answer(fixture());
    await load();
    type({ prices: { vocal_mix: "4,000" }, footer: { gh: "" } });
    expect(asks()).toBe(false);
  });
  it("stops listening only when the whole editor is gone", () => {
    const other = subscribe(() => {});
    stop();
    expect(listeners.has("beforeunload")).toBe(true);
    other();
    expect(listeners.has("beforeunload")).toBe(false);
  });
});

const site = (text?: string) =>
  SiteSchema.parse({
    schema_version: 1,
    home: text ? { text: { services: { zh: text, en: text } } } : {},
    software: {},
  });
function editor(draft: Site): Editor {
  const store = new EditorStore(
    {
      site: draft,
      live: site(),
      revision: 1,
      publishedId: "v1",
      analysis: {},
      versions: [],
    },
    async () => new Response(null, { status: 500 }),
  );
  return {
    store,
    state: store.getState(),
    files: {} as Editor["files"],
    page: "home",
    lang: "zh",
    go: () => {},
    toast: () => {},
    ask: () => {},
    review: () => {},
  };
}
const overview = (draft = site()) =>
  renderToStaticMarkup(
    <EditorContext value={editor(draft)}>
      <Review onClose={() => {}} onLook={() => {}} />
    </EditorContext>,
  );
const EMPTY = "沒有要發布的，訪客看到的就是最新版";

describe("the overview", () => {
  it("says all is published only when it is", async () => {
    answer(fixture());
    await load();
    expect(overview()).toContain(EMPTY);
    type({ days: { "full_mix:to": "21" } });
    expect(overview()).not.toContain(EMPTY);
  });

  it("lists every section with its difference and its own button", async () => {
    answer(fixture());
    await load();
    type(EDITS);
    const html = overview();
    for (const text of [
      "NT$4,500 起",
      "7～21 個工作日",
      "https://github.com/new",
      "new@example.com",
      "確認改價",
      "發布天數",
      "發布連結",
      "發布信箱",
      "各自確認發布",
      "訪客看到舊版",
    ])
      expect(html, text).toContain(text);
    // Nothing of the page is waiting, so there is no shared button.
    expect(html).not.toContain("沒有勾選");
  });

  it("keeps the page button to page changes", async () => {
    answer(fixture());
    await load();
    expect(overview(site("新的標題"))).toContain("發布 1 項");
    type(EDITS);
    const html = overview(site("新的標題"));
    expect(html).toContain("發布網頁的 1 項");
    expect(html.match(/type="checkbox"/g)).toHaveLength(1);
  });

  it("cannot publish a wrong value or before the published one is known", async () => {
    type({ prices: { vocal_mix: "4500" } });
    expect(overview()).toMatch(/disabled=""[^>]*>確認改價/);
    answer(fixture());
    await load();
    expect(overview()).not.toMatch(/disabled=""[^>]*>確認改價/);
    type({ prices: { vocal_mix: "x" } });
    expect(overview()).toMatch(/disabled=""[^>]*>確認改價/);
    expect(overview()).toContain("還有欄位沒填好");
  });

  it("says what the preview after publishing includes", async () => {
    answer(fixture());
    await load();
    type({ prices: { vocal_mix: "4500" } });
    const look = (draft: boolean) =>
      renderToStaticMarkup(
        <EditorContext value={editor(site())}>
          <Look page="home" lang="zh" draft={draft} onClose={() => {}} />
        </EditorContext>,
      );
    expect(look(true)).toContain("包含還沒發布的價格");
    expect(look(false)).not.toContain("包含還沒發布的");
  });
});

describe("prices and days in one panel", () => {
  it("offers both from either address, each with its own confirmation", async () => {
    answer(fixture());
    await load();
    type({ prices: { vocal_mix: "4500" } });
    for (const section of ["prices", "days"] as const) {
      const html = renderToStaticMarkup(<BusinessPanel section={section} />);
      expect(html.match(/<input/g)).toHaveLength(12);
      // Prices first, then days, each with its own way out.
      const [prices, days] = html.split('aria-label="要幾個工作日"');
      const off = /aria-label="[^"]*看差異並發布"[^>]*disabled=""/;
      expect(prices).toContain('aria-label="價格：看差異並發布"');
      expect(prices).not.toMatch(off);
      expect(prices).toContain("價格不改了");
      expect(prices).not.toContain("幾個工作日");
      expect(days).toContain('aria-label="天數：看差異並發布"');
      expect(days).toMatch(off);
      expect(days).not.toContain("不改了");
      expect(days).not.toContain("的起價");
    }
  });
  it("states what visitors see of each", () => {
    const state = fixture();
    const reviewed = {
      changed: false,
      lines: [],
      notes: [],
      problems: {},
      body: null,
    };
    const foot = () =>
      renderToStaticMarkup(
        <SectionFoot section="days" state={state} reviewed={reviewed} />,
      );
    expect(foot()).toContain("訪客看得到");
    for (const row of state.days) row.visible = false;
    expect(foot()).toContain("只有我看得到");
  });
});

describe("the page beside the panel", () => {
  const data = (lang: "zh" | "en") =>
    ({
      lang,
      analysis: {},
      services: SERVICE_IDS.map((id) => ({
        commissionServiceId: id,
        turnaround: daysText(DAYS[id])[lang],
        price: { mode: "starting_from", amount: AMOUNTS[id], currency: "TWD" },
        shortDescription: "",
        deliverables: [],
        requirements: [],
        process: [],
        faq: [],
        revisions: "",
      })),
      terms: null,
      privacy: null,
      fx: null,
      email: "hi@kamelkyp.com",
      site: site(),
    }) as unknown as DeckData;
  const social = [
    { id: "ig", label: "IG name", url: "https://instagram.com/example" },
  ];
  const draw = (edits: Edits, lang: "zh" | "en" = "zh", state = fixture()) => {
    const shown = withBusiness(data(lang), social, valuesOf(state, edits));
    const Stub = createRoutesStub([
      {
        path: "*",
        Component: () => <DeckPage data={shown.data} social={shown.social} />,
      },
    ]);
    return renderToStaticMarkup(<Stub initialEntries={[`/${lang}`]} />);
  };
  const NONE: Edits = { prices: {}, days: {}, footer: {}, email: {} };

  it("shows all four as typed, in both languages", () => {
    const zh = draw(EDITS);
    for (const text of [
      "NT$4,500",
      "7～21 個工作日",
      "3～21 個工作日",
      "https://github.com/new",
      "mailto:new@example.com",
    ])
      expect(zh, text).toContain(text);
    for (const text of ["instagram.com", "hi@kamelkyp.com"])
      expect(zh, text).not.toContain(text);
    const en = draw(EDITS, "en");
    expect(en).toContain("From NT$4,500");
    expect(en).toContain("3–21 business days");
  });

  it("is the published page while nothing, or something wrong, is typed", () => {
    const now = draw(NONE);
    expect(now).toContain("NT$4,000");
    expect(now).toContain("IG name");
    expect(
      draw({
        prices: { vocal_mix: "x" },
        days: { "full_mix:to": "1" },
        footer: { ig: "http://example.com" },
        email: { email: "nobody" },
      }),
    ).toBe(now);
  });

  it("shows no links while the whole group is off", () => {
    const state = fixture();
    state.footer.groupShown = false;
    expect(draw(EDITS, "zh", state)).not.toContain("github.com");
  });
});
