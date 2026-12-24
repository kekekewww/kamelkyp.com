import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { deckEnabled } from "../../app/lib/deck/gate.server";
import { loadPublicDeck } from "../../app/lib/deck/public.server";
import { changeSite, switches } from "../../app/lib/deck/store.server";
import { createTestEnv } from "../helpers/test-env";

it("shows an empty preview before the first release, never the draft or a production override", async () => {
  const db = env.DB;
  const preview = createTestEnv({
    DB: db,
    APP_ORIGIN: "https://kamelkyp-com-pr-1.example.workers.dev",
    DECK_PREVIEW: "on",
  });
  const production = createTestEnv({ DB: db, DECK_PREVIEW: "on" });
  await changeSite(db, {
    op: "save",
    revision: 0,
    site: {
      schema_version: 1,
      home: { text: { intro: { zh: "draft-only", en: "draft-only" } } },
      software: {},
    },
  });
  expect(await deckEnabled(preview)).toBe(true);
  expect(await deckEnabled(production)).toBe(false);
  expect(await loadPublicDeck(db, "zh", production)).toBeNull();
  const empty = await loadPublicDeck(db, "en", preview);
  expect(empty?.site.home.text).toEqual({});
  expect(empty?.site.home.tracks).toEqual([]);
  expect(empty?.site.software.projects).toEqual([]);
  expect(JSON.stringify(empty)).not.toContain("draft-only");
  expect(await switches(db)).toEqual({ redesign: false, commission: false });
  await db
    .prepare("UPDATE site_switch SET redesign_enabled=1 WHERE id=1")
    .run();
  expect(await deckEnabled(production)).toBe(false);
  expect(await loadPublicDeck(db, "en", production)).toBeNull();
});
