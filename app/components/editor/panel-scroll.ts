/**
 * A panel opened from a menu brings its part of the page into view. Once per
 * opening, on a computer only, and never when that part is already in view, so
 * typing and a choice made on the page leave the page where it is.
 */
import type { PageName } from "../../lib/deck/site";

export type Region = {
  /** The page that has it. Unset: both pages. */
  page?: PageName;
  to: string;
  /** Seeing this one is just as good. */
  also?: string;
};
const works: Region = { page: "home", to: "section:home:works" };
const honors: Region = { page: "software", to: "section:software:honors" };
const services: Region = { page: "home", to: "section:home:services" };
/** The film list under 幕後. Not drawn when there is none or it is off. */
const films: Region = { page: "home", to: "section:home:video" };
/** 其他作品, under the first project. Not drawn with only that one. */
const projects: Region = { page: "software", to: "section:software:works" };
/** By address hash. One item (`#track/<id>`) is shown by its outline instead. */
const REGIONS = new Map<string, Region>([
  ["tracks", works],
  ["add-tracks", works],
  ["videos", films],
  ["video", films],
  ["projects", projects],
  ["project", projects],
  ["recognitions", honors],
  ["recognition", honors],
  ["prices", services],
  ["days", { ...services, also: "section:home:process" }],
  ["footer", { to: "link:footer" }],
  ["email", { to: "link:email" }],
]);
/** Room for the section's tool bar above it. */
const ABOVE = 80;

export function nextReveal(
  sent: string,
  hash: string,
  page: PageName,
  ready: boolean,
  computer: boolean,
): { sent: string; region: Region | null } {
  const region = REGIONS.get(hash.replace(/^#/, ""));
  if (!region) return { sent: "", region: null };
  const key = `${page}${hash}`;
  if (
    !ready ||
    !computer ||
    sent === key ||
    (region.page && region.page !== page)
  )
    return { sent, region: null };
  return { sent: key, region };
}

/** Where the page is afterwards, or null when the part is not drawn. */
export function reveal(
  { to, also }: Pick<Region, "to" | "also">,
  doc: Pick<Document, "querySelector">,
  win: Pick<Window, "innerHeight" | "scrollY" | "scrollTo">,
): number | null {
  const box = (id: string) => {
    const rect = doc
      .querySelector(`[data-edit="${id}"]`)
      ?.getBoundingClientRect();
    return rect?.height ? rect : null;
  };
  const inView = (rect: DOMRect | null) =>
    !!rect &&
    Math.min(rect.bottom, win.innerHeight) - Math.max(rect.top, 0) >=
      Math.min(rect.height, win.innerHeight * 0.4);
  const rect = box(to);
  if (!rect) return null;
  if (!inView(rect) && !(also && inView(box(also))))
    win.scrollTo({
      top: Math.max(0, rect.top + win.scrollY - ABOVE),
      behavior: "instant",
    });
  return win.scrollY;
}
