import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  type Edits,
  getEdits,
  review,
  setEdits,
  shownProcess,
  webAddress,
} from "../../app/components/editor/business-edits";
import {
  BusinessFields,
  BusinessPanel,
} from "../../app/components/editor/business-panel";
import { send } from "../../app/components/editor/business-session";
import { Expired, Offline } from "../../app/components/editor/store";
import { type BusinessState, daysText } from "../../app/lib/cms/business-panel";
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
function fixture(): BusinessState {
  return {
    prices: SERVICE_IDS.map((serviceId) => ({
      serviceId,
      visible: true,
      active: {
        id: `${serviceId}-v1`,
        values: {
          baseTwd: AMOUNTS[serviceId],
          perSongAfterFiveTwd: 0,
          studentDiscountBps: 3000,
          rushBps: 5000,
          consultationBps: 0,
          sourcePrepBps: 500,
        },
      },
      versionCount: 1,
      next: null,
      termAmounts: [],
    })),
    days: SERVICE_IDS.map((serviceId) => ({
      serviceId,
      id: `svc-${serviceId}`,
      revision: 2,
      visible: true,
      text: daysText(DAYS[serviceId]),
      draft: null,
    })),
    footer: {
      links: [
        {
          key: "ig",
          platform: "instagram",
          label: "Instagram",
          url: "https://instagram.com/example",
          shown: true,
        },
        {
          key: "hidden",
          platform: "github",
          label: "GitHub",
          url: "https://github.com/example",
          shown: false,
        },
        {
          key: "new:youtube",
          platform: "youtube",
          label: "YouTube",
          url: "",
          shown: false,
        },
      ],
      token: "t1",
      groupShown: true,
    },
    email: { live: "hi@kamelkyp.com", revision: 3 },
  };
}

describe("what would change", () => {
  it("has nothing to publish until something differs", () => {
    const state = fixture();
    for (const section of ["prices", "days", "footer", "email"] as const)
      expect(review(section, state, {})).toMatchObject({
        changed: false,
        body: null,
        lines: [],
        problems: {},
      });
    expect(review("prices", state, { vocal_mix: "4,000" }).body).toBeNull();
    expect(review("days", state, { "vocal_mix:to": "7" }).body).toBeNull();
    expect(review("email", state, { email: " hi@kamelkyp.com " }).body).toBe(
      null,
    );
  });

  it("shows a price beside the starting price it moves", () => {
    const result = review("prices", fixture(), { vocal_mix: "4500" });
    expect(result.lines).toEqual([
      ["人聲混音", "NT$4,000 起", "NT$4,500 起"],
      ["首頁的「混音」", "NT$4,000 起", "NT$4,500 起"],
    ]);
    expect(result.body).toEqual({
      section: "prices",
      items: [
        {
          serviceId: "vocal_mix",
          baseTwd: 4500,
          activeId: "vocal_mix-v1",
          versionCount: 1,
        },
      ],
    });
    expect(
      review("prices", fixture(), { full_mix: "9000" }).lines,
    ).toHaveLength(1);
  });

  it("holds back everything while one price is wrong, and warns", () => {
    const state = fixture();
    const wrong = review("prices", state, { vocal_mix: "", full_mix: "9000" });
    expect(wrong.changed).toBe(true);
    expect(wrong.body).toBeNull();
    expect(Object.keys(wrong.problems)).toEqual(["vocal_mix"]);
    const price = state.prices.find((row) => row.serviceId === "vocal_mix");
    if (!price) throw new Error("fixture");
    price.next = { effectiveFrom: "2027-01-01T00:00:00.000Z", baseTwd: 5000 };
    price.termAmounts = [4000];
    const notes = review("prices", state, { vocal_mix: "400" }).notes.join();
    expect(notes).toContain("超過一半");
    expect(notes).toContain("NT$5,000");
    expect(notes).toContain("服務條款");
  });

  it("recounts the process while typing", () => {
    const state = fixture();
    expect(shownProcess(state)).toEqual([3, 14]);
    const edits = { "edit_transition:to": "20" };
    expect(shownProcess(state, edits)).toEqual([3, 20]);
    expect(review("days", state, edits).lines).toEqual([
      ["剪輯銜接", "7～14 個工作日", "7～20 個工作日"],
      ["流程的「製作」", "3～14 個工作日", "3～20 個工作日"],
    ]);
    const wrong = { "vocal_mix:from": "9" };
    expect(shownProcess(state, wrong)).toBeNull();
    expect(review("days", state, wrong).body).toBeNull();
    const [row] = state.days;
    if (row) row.visible = false;
    expect(shownProcess(state)).toBeNull();
  });

  it("hides an emptied link and accepts web addresses only", () => {
    const state = fixture();
    expect(review("footer", state, { ig: " " })).toMatchObject({
      lines: [["Instagram", "https://instagram.com/example", "不顯示"]],
      body: { token: "t1", items: [{ key: "ig", url: "" }] },
    });
    expect(review("footer", state, { hidden: "" }).body).toBeNull();
    expect(webAddress("instagram.com/me")).toBe("https://instagram.com/me");
    for (const bad of [
      "http://example.com",
      "javascript:alert(1)",
      "https://a:b@example.com",
      "https:example.com",
      "example",
    ]) {
      expect(webAddress(bad), bad).toBeNull();
      expect(review("footer", state, { ig: bad }).body, bad).toBeNull();
    }
  });

  it("wants a whole email address", () => {
    for (const email of ["", "nobody", "a@b"])
      expect(review("email", fixture(), { email })).toMatchObject({
        changed: true,
        body: null,
      });
    expect(
      review("email", fixture(), { email: "new@example.com" }).body,
    ).toEqual({ section: "email", revision: 3, value: "new@example.com" });
  });
});

describe("what was typed", () => {
  beforeEach(() => setEdits("prices", {}));
  it("stays by section until published", () => {
    setEdits("email", { email: "new@example.com" });
    setEdits("prices", { vocal_mix: "4500" });
    setEdits("prices", {});
    expect(getEdits().email).toEqual({ email: "new@example.com" });
    setEdits("email", {});
  });
});

describe("publishing", () => {
  const edits = { vocal_mix: "4500" };
  const body = review("prices", fixture(), edits).body;
  if (!body) throw new Error("fixture");
  const after = fixture();
  for (const row of after.prices)
    if (row.active && row.serviceId === "vocal_mix")
      row.active.values.baseTwd = 4500;
  const run = (...answers: (Response | Error)[]) => {
    const call = vi.fn(async () => {
      const next = answers.shift();
      if (!next || next instanceof Error) throw next ?? new Error("extra call");
      return next;
    });
    return send("prices", body, edits, call).then((outcome) => ({
      outcome,
      calls: call.mock.calls.length,
    }));
  };

  it("takes the fresh state from the answer", async () => {
    const { outcome, calls } = await run(Response.json(after));
    expect(outcome).toMatchObject({ published: true, fresh: after });
    expect(calls).toBe(1);
  });
  it("reads again after a conflict and never sends twice", async () => {
    const { outcome, calls } = await run(
      Response.json({ code: "stale_revision" }, { status: 409 }),
      Response.json(after),
    );
    expect(outcome).toMatchObject({ published: false, fresh: after });
    expect(outcome.note.text).toContain("別的地方改過");
    expect(calls).toBe(2);
  });
  it("finds out what happened when the answer was lost", async () => {
    const sent = await run(new Offline(), Response.json(after));
    expect(sent.outcome.published).toBe(true);
    const lost = await run(new Offline(), Response.json(fixture()));
    expect(lost.outcome.published).toBe(false);
    const dark = await run(new Offline(), new Offline());
    expect(dark.outcome.published).toBe(false);
    expect(dark.outcome.note.text).toContain("不確定");
  });
  it("says why it was refused and when to sign in again", async () => {
    const refused = await run(
      Response.json({ issues: [{ message: "太長" }] }, { status: 422 }),
    );
    expect(refused.outcome.note.text).toBe("沒有發布。太長");
    const expired = await run(new Expired());
    expect(expired.outcome.note.expired).toBe(true);
  });
});

describe("the drawer", () => {
  const show = (
    section: "prices" | "days" | "footer" | "email",
    edits: Partial<Edits> = {},
    state = fixture(),
  ) =>
    renderToStaticMarkup(
      <BusinessFields
        section={section}
        state={state}
        edits={{ prices: {}, days: {}, footer: {}, email: {}, ...edits }}
      />,
    );
  it("offers four prices and four pairs of days together, all named", () => {
    const html = show("prices", {
      prices: { vocal_mix: "4500" },
      days: { "edit_transition:to": "20" },
    });
    expect(html.match(/<input/g)).toHaveLength(12);
    expect(html).toContain('aria-label="人聲混音的起價，新台幣"');
    expect(html).toContain('aria-label="人聲混音最短幾個工作日"');
    expect(html).toContain("訪客現在看到 NT$4,000");
    expect(html).toContain("會寫 NT$4,500 起");
    expect(html).toContain("流程會自動寫 3～20 個工作日。");
    expect(show("days")).toBe(show("prices"));
  });
  it("does not show a hidden link as if visitors saw it", () => {
    const html = show("footer");
    expect(html).toContain("放回 https://github.com/example");
    expect(html).not.toContain('value="https://github.com/example"');
    const off = fixture();
    off.footer.groupShown = false;
    expect(show("footer", {}, off)).toContain("訪客一個都看不到");
  });
  it("switches between the links and the address inside the footer", () => {
    const html = renderToStaticMarkup(<BusinessPanel section="footer" />);
    expect(html).toContain("聯絡信箱");
    expect(
      renderToStaticMarkup(<BusinessPanel section="days" />),
    ).not.toContain("聯絡信箱");
  });
});
