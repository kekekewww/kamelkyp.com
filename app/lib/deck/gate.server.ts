import type { Env } from "../env.server";
import { switches } from "./store.server";

// Only deployment configuration may opt a PR into the empty preview.
// A production worker always requires both the DB switch and a release.
export function previewDeck(env: Env) {
  return (
    env.DECK_PREVIEW === "on" &&
    /^https:\/\/kamelkyp-com-pr-\d+\.[a-z0-9-]+\.workers\.dev$|^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(
      env.APP_ORIGIN,
    )
  );
}
export async function deckEnabled(env: Env) {
  if (previewDeck(env)) return true;
  const [release, { redesign }] = await Promise.all([
    env.DB.prepare("SELECT 1 FROM deck_published LIMIT 1").first(),
    switches(env.DB),
  ]);
  return redesign && !!release;
}

export function destination(pathname: string) {
  const [, lang, ...parts] = pathname
    .toLowerCase()
    .replace(/\/+$/, "")
    .split("/");
  if (lang !== "en" && lang !== "zh") return null;
  const path = parts.join("/");
  const home = "/" + lang;
  if (path === "services/software") return home + "/software";
  if (["mixing", "song-transition", "services"].includes(path))
    return home + "#services";
  if (
    ["commission", "commission/mixing", "commission/song-transition"].includes(
      path,
    )
  )
    return home + "#contact";
  if (/^works(\/|$)/.test(path)) return home + "#works";
  if (/^(other|writing)(\/|$)/.test(path) || path === "about") return home;
  return null;
}
