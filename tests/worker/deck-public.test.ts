import { env } from "cloudflare:workers";
import { beforeAll, expect, it } from "vitest";
import { priceText } from "../../app/components/deck/price";
import { loadPublicDeck } from "../../app/lib/deck/public.server";
import { changeSite } from "../../app/lib/deck/store.server";
import { SERVICE_IDS } from "../../app/lib/services/service-id";
import { createTestEnv } from "../helpers/test-env";

const db = env.DB;
const locales = ["zh", "en"] as const;
type Language = (typeof locales)[number];
const load = (locale: Language, database = db) =>
  loadPublicDeck(database, locale, createTestEnv({ DB: database }));

beforeAll(async () => {
  const site = {
    schema_version: 1,
    home: {
      tracks: [
        { id: "listed", title: { zh: "測試", en: "Test" }, source: "title" },
        {
          id: "unlisted",
          title: { zh: "測試", en: "Test" },
          source: "title",
          listed: false,
        },
      ],
    },
    software: {},
  };
  await changeSite(db, { op: "save", revision: 0, site });
  await changeSite(db, { op: "publish", revision: 1 });
  await changeSite(db, {
    op: "save",
    revision: 2,
    site: {
      ...site,
      home: { text: { intro: { zh: "draft-only", en: "draft-only" } } },
    },
  });
  await db
    .prepare("UPDATE site_switch SET redesign_enabled=1 WHERE id=1")
    .run();
});

it("reads only the live version and listed items, and rolls back to legacy when switched off", async () => {
  const data = await load("zh");
  expect(data?.site.home.tracks.map((row) => row.id)).toEqual(["listed"]);
  expect(JSON.stringify(data)).not.toContain("draft-only");
  await db
    .prepare("UPDATE site_switch SET redesign_enabled=0 WHERE id=1")
    .run();
  try {
    expect(await load("zh")).toBeNull();
  } finally {
    await db
      .prepare("UPDATE site_switch SET redesign_enabled=1 WHERE id=1")
      .run();
  }
});

it("exposes only effective documents for each language in all four combinations", async () => {
  const past = "2026-08-10T00:00:00Z";
  const future = "2099-01-01T00:00:00Z";
  for (const locale of locales) {
    for (const doc of ["common", "privacy"]) {
      const id = `fixture-${locale}-${doc}`;
      await db.batch([
        db
          .prepare(
            "INSERT INTO term_versions (id,document_id,locale,version_number,body_json,created_at,effective_from) VALUES (?,?,?,1,?,?,?)",
          )
          .bind(
            id,
            doc,
            locale,
            JSON.stringify([{ key: "test", title: "Test", text: id }]),
            past,
            past,
          ),
        db
          .prepare(
            "INSERT INTO term_publications (document_id,locale,version_id,effective_from) VALUES (?,?,?,?)",
          )
          .bind(doc, locale, id, future),
      ]);
    }
  }
  // Keep the languages in opposite states to catch cross-language fallbacks.
  for (const [zhTerms, zhPrivacy] of [
    [false, false],
    [true, false],
    [false, true],
    [true, true],
  ]) {
    for (const locale of locales) {
      await db
        .prepare(
          "UPDATE term_publications SET effective_from=CASE WHEN document_id='common' THEN ? ELSE ? END WHERE locale=?",
        )
        .bind(
          zhTerms === (locale === "zh") ? past : future,
          zhPrivacy === (locale === "zh") ? past : future,
          locale,
        )
        .run();
    }
    for (const locale of locales) {
      const data = await load(locale);
      for (const [key, visible, doc] of [
        ["terms", zhTerms, "common"],
        ["privacy", zhPrivacy, "privacy"],
      ] as const) {
        if (visible === (locale === "zh")) {
          expect(data?.[key]).toMatchObject([
            {
              locale,
              documentId: doc,
              clauses: [{ text: `fixture-${locale}-${doc}` }],
            },
          ]);
        } else {
          expect(data?.[key]).toBeNull();
        }
      }
    }
  }
});

it("uses current TWD prices and the last valid published FX, tolerating missing, stale and failed reads", async () => {
  const now = new Date();
  const date = (daysAgo: number) =>
    new Date(now.getTime() - daysAgo * 86400000).toISOString().slice(0, 10);
  const addRate = (daysAgo: number, rate: number) =>
    db
      .prepare(
        "INSERT INTO fx_rates VALUES (?, 'TWD','USD',?,100000000,'Frankfurter',?)",
      )
      .bind(date(daysAgo), rate, now.toISOString())
      .run();

  await db
    .prepare(
      "INSERT INTO price_versions (id,service_id,base_twd,effective_from) VALUES ('fixture-price','full_mix',7000,?)",
    )
    .bind(now.toISOString())
    .run();
  const englishPrice = async (database = db) => {
    const data = await load("en", database);
    if (!data) throw new Error("Missing published deck");
    for (const id of SERVICE_IDS) {
      expect(
        data.services.find((item) => item.commissionServiceId === id)?.price
          ?.amount,
      ).toBeGreaterThan(0);
    }
    const service = data.services.find(
      (item) => item.commissionServiceId === "full_mix",
    );
    return priceText("en", service?.price?.amount ?? null, data.fx);
  };
  expect(await englishPrice()).toBe("From NT$7,000");
  await addRate(14, 3050000);
  expect(await englishPrice()).toBe("From NT$7,000");
  await addRate(1, 3050000);
  await addRate(-3, 4100000);
  expect(await englishPrice()).toBe("From NT$7,000 (about US$214)");
  const unavailable = new Proxy(db, {
    get(target, prop) {
      if (prop === "prepare")
        return (sql: string) => {
          if (/FROM fx_rates/i.test(sql)) throw new Error("Read unavailable");
          return target.prepare(sql);
        };
      const value = Reflect.get(target, prop, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  expect(await englishPrice(unavailable)).toBe("From NT$7,000");
});
