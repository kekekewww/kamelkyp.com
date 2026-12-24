import { publicEmail } from "../cms/business-panel";
import { listPublicServices } from "../cms/public/services.server";
import { getBrandSettings } from "../cms/settings.server";
import { listPublishedTerms } from "../content/public-content.server";
import type { Env } from "../env.server";
import type { Locale } from "../i18n/locale";
import { getUsableFxSnapshot } from "../pricing/fx-repository.server";
import { previewDeck } from "./gate.server";
import type { Site } from "./schema";
import { emptySite, visible } from "./site";
import {
  analysisFor,
  readDraft,
  readPublished,
  switches,
} from "./store.server";

export async function loadPublicDeck(
  db: D1Database,
  lang: Locale,
  env: Env,
  home = true,
) {
  const preview = previewDeck(env);
  const [open, published] = await Promise.all([
    preview || switches(db).then((s) => s.redesign),
    readPublished(db),
  ]);
  if (!open) return null;
  const site = published ?? (preview ? emptySite() : null);
  return site && deckData(db, lang, env, site, home);
}
/** For owner-guarded routes only: works before any release or switch. */
export async function loadStudioDeck(
  db: D1Database,
  lang: Locale,
  env: Env,
  live: boolean,
) {
  const site = live
    ? ((await readPublished(db)) ?? emptySite())
    : visible((await readDraft(db)).site);
  return deckData(db, lang, env, site, true);
}
async function deckData(
  db: D1Database,
  lang: Locale,
  env: Env,
  site: Site,
  home: boolean,
) {
  const now = new Date();
  const documents = async (kind: "terms" | "privacy") => {
    const docs = await listPublishedTerms(
      db,
      lang,
      kind,
      now.toISOString(),
    ).catch(() => []);
    return docs.length ? docs : null;
  };
  const [services, terms, privacy, fx, analysis, brand] = await Promise.all([
    listPublicServices(db, env, lang, { now }),
    documents("terms"),
    documents("privacy"),
    lang === "en"
      ? getUsableFxSnapshot(db, now.toISOString().slice(0, 10)).catch(
          () => null,
        )
      : null,
    home ? analysisFor(db, site) : {},
    getBrandSettings(db),
  ]);
  return {
    site,
    lang,
    analysis,
    services: services.filter((s) => s.commissionServiceId && !s.todoContent),
    terms,
    privacy,
    fx,
    email: publicEmail(brand.value),
  };
}
export type DeckData = NonNullable<Awaited<ReturnType<typeof loadPublicDeck>>>;
