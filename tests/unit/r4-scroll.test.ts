/**
 * Panels opened from a menu bring their part of the page into view
 * (app/components/editor/panel-scroll.ts): once per opening, computer only,
 * and never when the part is already in view.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { Editing } from "../../app/components/deck/edit";
import { DeckPage } from "../../app/components/deck/page";
import { nextReveal, reveal } from "../../app/components/editor/panel-scroll";
import type { DeckData } from "../../app/lib/deck/public.server";
import { SiteSchema } from "../../app/lib/deck/schema";
import type { PageName } from "../../app/lib/deck/site";

const works = { page: "home", to: "section:home:works" };
const honors = { page: "software", to: "section:software:honors" };
const services = { page: "home", to: "section:home:services" };
const days = { ...services, also: "section:home:process" };

const films = { page: "home", to: "section:home:video" };
const projects = { page: "software", to: "section:software:works" };

const PAGED = [
  ["#videos", "home", films],
  ["#video", "home", films],
  ["#projects", "software", projects],
  ["#project", "software", projects],
  ["#tracks", "home", works],
  ["#add-tracks", "home", works],
  ["#recognitions", "software", honors],
  ["#recognition", "software", honors],
  ["#prices", "home", services],
  ["#days", "home", days],
] as const;

const SHARED = [
  ["#footer", { to: "link:footer" }],
  ["#email", { to: "link:email" }],
] as const;

const ALL = [
  ...PAGED,
  ...SHARED.map(([hash, region]) => [hash, "home", region] as const),
];

const other = (page: PageName): PageName =>
  page === "home" ? "software" : "home";

const open = (
  sent: string,
  hash: string,
  page: PageName,
  ready = true,
  computer = true,
) => nextReveal(sent, hash, page, ready, computer);

describe("nextReveal", () => {
  it.each(ALL)("%s on %s is given once", (hash, page, region) => {
    const first = open("", hash, page);
    expect(first.region).toEqual(region);
    expect(first.sent).not.toBe("");

    // Every keystroke and redraw asks again.
    let sent = first.sent;
    for (let i = 0; i < 3; i++) {
      const again = open(sent, hash, page);
      expect(again).toEqual({ sent: first.sent, region: null });
      sent = again.sent;
    }
  });

  it.each(ALL)("%s is given again after closing", (hash, page, region) => {
    const first = open("", hash, page);
    const closed = open(first.sent, "", page);
    expect(closed).toEqual({ sent: "", region: null });
    expect(open(closed.sent, hash, page).region).toEqual(region);
  });

  it.each(PAGED)("%s is held back off its page", (hash, page, region) => {
    const wrong = open("", hash, other(page));
    expect(wrong).toEqual({ sent: "", region: null });
    expect(open(wrong.sent, hash, page).region).toEqual(region);
  });

  it.each(ALL)("%s waits for a ready frame", (hash, page, region) => {
    const early = open("", hash, page, false);
    expect(early).toEqual({ sent: "", region: null });
    expect(open(early.sent, hash, page).region).toEqual(region);
  });

  it.each(ALL)("%s is not given at phone width", (hash, page, region) => {
    const phone = open("", hash, page, true, false);
    expect(phone).toEqual({ sent: "", region: null });
    expect(open(phone.sent, hash, page).region).toEqual(region);
  });

  it.each(SHARED)("%s is on both pages, again on a change", (hash, region) => {
    const home = open("", hash, "home");
    expect(home.region).toEqual(region);
    const software = open(home.sent, hash, "software");
    expect(software.region).toEqual(region);
    expect(open(software.sent, hash, "software").region).toBeNull();
  });

  it.each([
    "#track/abc",
    "#video/abc",
    "#project/abc",
    "#recognition/abc",
    "#texts",
    "#more",
  ])("%s gives nothing", (hash) => {
    for (const page of ["home", "software"] as const)
      expect(open("", hash, page)).toEqual({ sent: "", region: null });
  });
});

describe("reveal", () => {
  const rect = (top: number, height: number) =>
    ({ top, height, bottom: top + height }) as DOMRect;

  const doc = (rects: Record<string, DOMRect>) => ({
    querySelector: ((selector: string) => {
      const id = /^\[data-edit="(.*)"\]$/.exec(selector)?.[1] ?? "";
      const found = rects[id];
      return found ? { getBoundingClientRect: () => found } : null;
    }) as Document["querySelector"],
  });

  const win = (scrollY: number) => {
    const fake = {
      innerHeight: 800,
      scrollY,
      scrollTo: vi.fn((options: ScrollToOptions) => {
        fake.scrollY = options.top ?? fake.scrollY;
      }),
    };
    return fake as typeof fake & Pick<Window, "scrollTo">;
  };

  it("is null, without scrolling, when the target is missing", () => {
    const w = win(100);
    expect(reveal({ to: "a" }, doc({}), w)).toBeNull();
    expect(w.scrollTo).not.toHaveBeenCalled();
  });

  it("is null, without scrolling, when the target has no height", () => {
    const w = win(100);
    expect(reveal({ to: "a" }, doc({ a: rect(2000, 0) }), w)).toBeNull();
    expect(w.scrollTo).not.toHaveBeenCalled();
  });

  it("leaves the page when the target is in view", () => {
    const w = win(100);
    expect(reveal({ to: "a" }, doc({ a: rect(200, 400) }), w)).toBe(100);
    expect(w.scrollTo).not.toHaveBeenCalled();
  });

  it.each([
    ["below", 1500, 100, 1520],
    ["above", -900, 1000, 20],
    ["near the top", -900, 930, 0],
  ])("scrolls to a target %s", (_, top, scrollY, expected) => {
    const w = win(scrollY);
    expect(reveal({ to: "a" }, doc({ a: rect(top, 400) }), w)).toBe(expected);
    expect(w.scrollTo).toHaveBeenCalledExactlyOnceWith({
      top: expected,
      behavior: "instant",
    });
  });

  it("leaves the page when `also` is in view", () => {
    const w = win(100);
    const page = doc({ a: rect(1500, 400), b: rect(100, 400) });
    expect(reveal({ to: "a", also: "b" }, page, w)).toBe(100);
    expect(w.scrollTo).not.toHaveBeenCalled();
  });

  it("scrolls to the target when `also` is out of view too", () => {
    const w = win(100);
    const page = doc({ a: rect(1500, 400), b: rect(2500, 400) });
    expect(reveal({ to: "a", also: "b" }, page, w)).toBe(1520);
  });
});

/** The regions above are drawn by the real page only when they have content. */
describe("page regions", () => {
  const film = {
    id: "film",
    title: { zh: "虛構影片", en: "Fake film" },
    source: "youtube",
    sourceId: "abc",
    placement: "home",
    embed: true,
  };
  const project = (id: string) => ({
    id,
    title: { zh: id, en: id },
    description: { zh: "", en: "" },
    role: { zh: "", en: "" },
  });
  const draw = (at: "" | "/software", home = {}, software = {}) => {
    const data: DeckData = {
      lang: "zh",
      site: SiteSchema.parse({ schema_version: 1, home, software }),
      analysis: {},
      services: [],
      email: "hi@example.com",
      fx: null,
      terms: null,
      privacy: null,
    };
    const Page = () =>
      createElement(
        Editing,
        { value: true },
        createElement(DeckPage, { data, social: [], at }),
      );
    const Stub = createRoutesStub([{ path: "/", Component: Page }]);
    return renderToStaticMarkup(createElement(Stub));
  };

  it.each([
    ["with a film", { videos: [film] }, true],
    ["without films", {}, false],
    [
      "with the section off",
      { videos: [film], sections: { video: false } },
      false,
    ],
  ])("幕後 %s", (_, home, drawn) => {
    expect(draw("", home).includes(`data-edit="${films.to}"`)).toBe(drawn);
  });

  const two = [project("a"), project("b")];
  it.each([
    ["with two projects", { projects: two }, true],
    ["with only the first", { projects: [project("a")] }, false],
    [
      "with the section off",
      { projects: two, sections: { works: false } },
      false,
    ],
  ])("其他作品 %s", (_, software, drawn) => {
    const html = draw("/software", {}, software);
    expect(html.includes(`data-edit="${projects.to}"`)).toBe(drawn);
  });
});
