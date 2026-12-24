import { type Site, SiteSchema } from "./schema";

/*
 * Pure operations on the two-page document, shared by the server and the page
 * editor. One "unit" is the smallest thing the owner publishes, undoes or
 * resolves on its own: a text, one item of a list, a section switch, an order.
 */
export const COLLECTIONS = {
  tracks: "home",
  videos: "home",
  projects: "software",
  recognitions: "software",
} as const;
export type Collection = keyof typeof COLLECTIONS;
export type PageName = "home" | "software";
export type Item<C extends Collection = Collection> = C extends "tracks"
  ? Site["home"]["tracks"][number]
  : C extends "videos"
    ? Site["home"]["videos"][number]
    : C extends "projects"
      ? Site["software"]["projects"][number]
      : Site["software"]["recognitions"][number];

const PAGES: PageName[] = ["home", "software"];
const NAMES = Object.keys(COLLECTIONS) as Collection[];

export function emptySite(): Site {
  return SiteSchema.parse({ schema_version: 1, home: {}, software: {} });
}
export function rows<C extends Collection>(site: Site, name: C): Item<C>[] {
  const list =
    name === "tracks" || name === "videos"
      ? site.home[name as "tracks" | "videos"]
      : site.software[name as "projects" | "recognitions"];
  return list as Item<C>[];
}
function setRows(site: Site, name: Collection, list: Item[]) {
  const current = rows(site, name) as Item[];
  current.splice(0, current.length, ...list);
}

/** Key order and absent optional fields never count as a difference. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  return [...new Set([...Object.keys(left), ...Object.keys(right)])].every(
    (key) => same(left[key], right[key]),
  );
}

/** What visitors get: listed items only. */
export function visible(site: Site): Site {
  const result = structuredClone(site);
  for (const name of NAMES)
    setRows(
      result,
      name,
      (rows(result, name) as Item[]).filter((row) => row.listed),
    );
  return result;
}
/** A release with the immediate stops written into it. */
export function withStops(site: Site, muted: Iterable<string>): Site {
  const stopped = new Set(muted);
  const result = structuredClone(site);
  for (const track of result.home.tracks)
    if (stopped.has(track.id)) track.playable = false;
  return result;
}

// ---- Units --------------------------------------------------------------

type Units = Map<string, unknown>;
function common(order: string[], other: string[]) {
  const known = new Set(other);
  return order.filter((id) => known.has(id));
}
/** Everything except orders, keyed by unit id. */
function values(site: Site): Units {
  const units: Units = new Map();
  for (const page of PAGES) {
    for (const [key, value] of Object.entries(site[page].text))
      if (value.zh || value.en) units.set(`text:${page}:${key}`, value);
    for (const [key, value] of Object.entries(site[page].sections))
      if (!value) units.set(`show:${page}:${key}`, false);
    if (site[page].order.length)
      units.set(`layout:${page}`, [...site[page].order]);
  }
  for (const name of NAMES)
    for (const row of rows(site, name) as Item[])
      units.set(`${name}:${row.id}`, row);
  return units;
}
/** The current value of one unit, or undefined. */
export const unitValue = (site: Site, id: string) =>
  id.startsWith("sort:")
    ? ids(site, id.slice(5) as Collection)
    : values(site).get(id);
/** Well-formed unit ids, for input from outside. */
export const UNIT =
  /^(?:(?:text|show):(?:home|software):[\w-]{1,96}|layout:(?:home|software)|sort:(?:tracks|videos|projects|recognitions)|(?:tracks|videos|projects|recognitions):[\w-]{1,96})$/;
function assign(site: Site, id: string, value: unknown) {
  const [kind, page, key] = id.split(":");
  if (kind === "text") {
    const text = site[page as PageName].text;
    if (value === undefined) delete text[key];
    else text[key] = structuredClone(value) as (typeof text)[string];
  } else if (kind === "show") {
    if (value === undefined) delete site[page as PageName].sections[key];
    else site[page as PageName].sections[key] = value as boolean;
  } else if (kind === "layout") {
    site[page as PageName].order = [...((value as string[]) ?? [])];
  } else if (kind === "sort") {
    if (value) arrange(site, page as Collection, value as string[]);
  } else {
    const list = rows(site, kind as Collection) as Item[];
    const at = list.findIndex((row) => row.id === page);
    if (value === undefined) {
      if (at >= 0) list.splice(at, 1);
    } else {
      const row = structuredClone(value) as Item;
      if (at >= 0) list[at] = row;
      else list.push(row);
    }
  }
}
/** Puts ids in the wanted order. Ids it does not name keep their neighbour. */
function arrange(site: Site, name: Collection, wanted: string[]) {
  const list = rows(site, name) as Item[];
  const byId = new Map(list.map((row) => [row.id, row]));
  const order = wanted.filter((id) => byId.has(id));
  const placed = new Set(order);
  let before = "";
  for (const { id } of list) {
    if (!placed.has(id)) {
      order.splice(before ? order.indexOf(before) + 1 : 0, 0, id);
      placed.add(id);
    }
    before = id;
  }
  setRows(
    site,
    name,
    order.map((id) => byId.get(id) as Item),
  );
}
const ids = (site: Site, name: Collection) =>
  (rows(site, name) as Item[]).map((row) => row.id);

export type Change = {
  id: string;
  page: PageName;
  kind: "new" | "changed" | "removed";
};
/** Units in which the draft differs from what visitors see now. */
export function changes(live: Site | null, draft: Site): Change[] {
  const from = values(live ?? emptySite());
  const to = values(draft);
  const result: Change[] = [];
  for (const id of new Set([...from.keys(), ...to.keys()])) {
    const a = from.get(id);
    const b = to.get(id);
    if (same(a, b)) continue;
    const [kind, page] = id.split(":");
    const collection = kind in COLLECTIONS ? (kind as Collection) : null;
    // Something visitors never saw and still would not see is not news.
    if (
      collection &&
      !(a as Item | undefined)?.listed &&
      !(b as Item | undefined)?.listed
    )
      continue;
    result.push({
      id,
      page: collection ? COLLECTIONS[collection] : (page as PageName),
      kind: a === undefined ? "new" : b === undefined ? "removed" : "changed",
    });
  }
  if (live)
    for (const name of NAMES) {
      const shown = (site: Site) => ids(visible(site), name);
      const before = common(shown(live), shown(draft));
      if (!same(before, common(shown(draft), shown(live))))
        result.push({
          id: `sort:${name}`,
          page: COLLECTIONS[name],
          kind: "changed",
        });
    }
  return result;
}

/** Units and the video each one shows: songs, and projects with a film. */
function shows(site: Site): [unit: string, video: string][] {
  const videos = new Set(site.home.videos.map((video) => video.id));
  return [
    ...site.home.tracks.map(
      (track) => [`tracks:${track.id}`, track.videoId ?? ""] as const,
    ),
    ...site.software.projects.flatMap((project) =>
      project.screenIds.map((id) => [`projects:${project.id}`, id] as const),
    ),
  ]
    .filter(([, id]) => videos.has(id))
    .map(([unit, id]) => [unit, `videos:${id}`]);
}
/** What shows a video and the video itself are only released together. */
function complete(units: Set<string>, live: Site, draft: Site) {
  const [now, next] = [shows(live), shows(draft)];
  for (let size = -1; size !== units.size; ) {
    size = units.size;
    for (const [unit, video] of [...now, ...next])
      if (units.has(unit)) units.add(video);
    for (const [unit, video] of now) if (units.has(video)) units.add(unit);
  }
}
/**
 * A song may only point to a listed video. When the video is taken away, the
 * song stays, without it.
 */
export function repair(site: Site): Site {
  const videos = new Map(site.home.videos.map((video) => [video.id, video]));
  for (const track of site.home.tracks) {
    if (!track.videoId) continue;
    const video = videos.get(track.videoId);
    if (
      video &&
      (video.listed || !track.listed) &&
      (track.source !== "youtube" || video.source === "youtube")
    )
      continue;
    track.videoId = null;
    if (track.source === "youtube") track.source = "title";
  }
  return site;
}
/** The next release: what is live now plus the chosen units of the draft. */
export function applyUnits(
  live: Site | null,
  draft: Site,
  chosen: Iterable<string>,
): Site {
  const base = live ?? emptySite();
  const units = new Set(chosen);
  complete(units, base, draft);
  const result = structuredClone(base);
  const to = values(draft);
  const added = new Set<Collection>();
  for (const id of units) {
    const kind = id.split(":")[0];
    if (kind === "sort") continue;
    if (kind in COLLECTIONS) added.add(kind as Collection);
    assign(result, id, to.get(id));
  }
  for (const name of NAMES) {
    const wanted = ids(draft, name);
    if (units.has(`sort:${name}`) || !live) arrange(result, name, wanted);
    else if (added.has(name)) {
      // Rows visitors did not see yet take their place from the draft. The
      // rest stay where they are.
      const now = ids(result, name);
      const old = new Set(ids(visible(base), name));
      const order = now.filter((id) => old.has(id));
      for (const id of wanted) {
        if (old.has(id) || !now.includes(id)) continue;
        const previous = wanted
          .slice(0, wanted.indexOf(id))
          .reverse()
          .find((other) => order.includes(other));
        order.splice(previous ? order.indexOf(previous) + 1 : 0, 0, id);
      }
      arrange(result, name, order);
    }
  }
  return result;
}

// ---- Two writers --------------------------------------------------------

export type Conflict = { id: string; mine: unknown; theirs: unknown };
/**
 * Joins two edits of the same base. Fields of one item merge separately. A
 * real collision keeps `mine` in the result and is reported, never dropped.
 */
export function merge(base: Site, mine: Site, theirs: Site) {
  const [a, b, c] = [base, mine, theirs].map(values);
  const site = structuredClone(theirs);
  const conflicts: Conflict[] = [];
  for (const id of new Set([...a.keys(), ...b.keys(), ...c.keys()])) {
    const old = a.get(id);
    const own = b.get(id);
    const other = c.get(id);
    if (same(own, old) || same(own, other)) continue;
    let value = own;
    if (!same(other, old)) {
      const parts = [old, own, other] as Record<string, unknown>[];
      let clash = true;
      if (
        !id.startsWith("layout:") &&
        parts.every((part) => part && typeof part === "object")
      ) {
        const joined: Record<string, unknown> = { ...parts[2] };
        clash = false;
        for (const key of new Set(parts.flatMap((p) => Object.keys(p)))) {
          const [was, here, there] = parts.map((part) => part[key]);
          if (same(here, was)) continue;
          if (!same(there, was) && !same(there, here)) clash = true;
          joined[key] = here;
        }
        value = joined;
      }
      if (clash) conflicts.push({ id, mine: own, theirs: other });
    }
    assign(site, id, value);
  }
  for (const name of NAMES) {
    const [before, here, there] = [base, mine, theirs].map((x) => ids(x, name));
    const moved = (order: string[]) =>
      !same(common(before, order), common(order, before));
    if (moved(here)) {
      if (moved(there) && !same(common(here, there), common(there, here)))
        conflicts.push({ id: `sort:${name}`, mine: here, theirs: there });
      arrange(site, name, here);
    } else if (here.some((id) => !before.includes(id))) {
      const order = [...there];
      const present = new Set(ids(site, name));
      here.forEach((id, i) => {
        if (order.includes(id) || !present.has(id)) return;
        const previous = here
          .slice(0, i)
          .reverse()
          .find((x) => order.includes(x));
        order.splice(previous ? order.indexOf(previous) + 1 : 0, 0, id);
      });
      arrange(site, name, order);
    }
  }
  return { site: repair(site), conflicts };
}
/** Settles one conflict for the other side. */
export function choose(site: Site, id: string, value: unknown): Site {
  const result = structuredClone(site);
  assign(result, id, value);
  return result;
}

/**
 * The part of an edit the server accepts now. A half-typed item stays on the
 * page and its last valid version (or nothing, when new) goes to the server.
 */
export function savable(site: Site, saved: Site) {
  const result = structuredClone(site);
  const incomplete: string[] = [];
  const parsed = SiteSchema.safeParse(result);
  if (parsed.success) return { site: parsed.data, incomplete };
  const old = values(saved);
  const hold = (id: string) => {
    if (incomplete.includes(id)) return;
    incomplete.push(id);
    assign(result, id, old.get(id));
  };
  for (const name of NAMES)
    for (const row of [...rows(result, name)] as Item[]) {
      const alone = emptySite();
      (rows(alone, name) as Item[]).push(row);
      const video =
        name === "tracks" &&
        result.home.videos.find(
          (v) => v.id === (row as Item<"tracks">).videoId,
        );
      if (video) alone.home.videos.push(video);
      if (!SiteSchema.safeParse(alone).success) hold(`${name}:${row.id}`);
    }
  const again = SiteSchema.safeParse(result);
  return again.success
    ? { site: again.data, incomplete }
    : { site: saved, incomplete: incomplete.length ? incomplete : ["site"] };
}
