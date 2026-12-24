import { env } from "cloudflare:workers";
import { beforeAll, beforeEach, expect, it } from "vitest";
import {
  homeDescription,
  serviceCopy,
  softwareSearch,
} from "../../app/components/deck/search-copy";
import { loadPublicDeck } from "../../app/lib/deck/public.server";
import { SiteSchema } from "../../app/lib/deck/schema";
import { changeSite, readDraft } from "../../app/lib/deck/store.server";
import { createTestEnv } from "../helpers/test-env";

const db = env.DB;
const runtime = createTestEnv({ DB: db });

const pair = (word: string) => ({ zh: `中-${word}`, en: `en-${word}` });
const page = (word: string) =>
  SiteSchema.parse({
    schema_version: 1,
    home: {
      text: {
        searchDesc: pair(`home-${word}`),
        vocal_mix_lead: pair(`lead-${word} {price}`),
        vocal_mix_intro: pair(`intro-${word}`),
      },
    },
    software: {
      text: {
        searchTitle: pair(`title-${word}`),
        searchDesc: pair(`desc-${word}`),
      },
    },
  });

const run = async (command: Record<string, unknown>) =>
  changeSite(db, { revision: (await readDraft(db)).revision, ...command });
const save = (word: string) => run({ op: "save", site: page(word) });
const publish = async (units?: string[]) =>
  (await run({ op: "publish", ...(units && { units }) })).publishedId as string;

async function shown(lang: "zh" | "en") {
  const data = await loadPublicDeck(db, lang, runtime);
  if (!data) throw new Error("Missing published deck");
  const copy = serviceCopy(data, "vocal_mix");
  return {
    home: homeDescription(data),
    lead: copy?.lead,
    intro: copy?.intro,
    amount: copy?.amount,
    ...softwareSearch(data),
  };
}
const expected = (lang: "zh" | "en", word: string, price: string) => {
  const at = lang === "zh" ? "中" : "en";
  return {
    home: `${at}-home-${word}`,
    lead: `${at}-lead-${word} ${price}`,
    intro: `${at}-intro-${word}`,
    title: `${at}-title-${word}`,
    description: `${at}-desc-${word}`,
  };
};
const nt = (amount: number | undefined) =>
  `NT$${amount?.toLocaleString("en-US")}`;

beforeAll(async () => {
  await db.prepare("UPDATE site_switch SET redesign_enabled=1").run();
});
beforeEach(async () => {
  await db.batch([
    db.prepare(
      `UPDATE page_documents SET revision=0,published_id=NULL,muted='[]',draft='{"schema_version":1,"home":{},"software":{}}'`,
    ),
    db.prepare("DELETE FROM publish_versions"),
  ]);
});

it("releases search texts with a version and rolls them back", async () => {
  await save("one");
  const first = await publish();
  const { amount } = await shown("zh");
  expect(amount).toBeGreaterThan(0);
  for (const lang of ["zh", "en"] as const)
    expect(await shown(lang)).toMatchObject(expected(lang, "one", nt(amount)));

  // A saved draft is not what visitors get.
  await save("two");
  for (const lang of ["zh", "en"] as const) {
    expect(await shown(lang)).toMatchObject(expected(lang, "one", nt(amount)));
    expect(
      JSON.stringify(await loadPublicDeck(db, lang, runtime)),
    ).not.toContain("-two");
  }

  await publish();
  for (const lang of ["zh", "en"] as const)
    expect(await shown(lang)).toMatchObject(expected(lang, "two", nt(amount)));

  await run({ op: "rollback", version: first });
  for (const lang of ["zh", "en"] as const)
    expect(await shown(lang)).toMatchObject(expected(lang, "one", nt(amount)));
  expect((await readDraft(db)).site.home.text.searchDesc).toEqual(
    pair("home-two"),
  );
});

it("publishes one chosen search text and leaves the others live", async () => {
  await save("one");
  await publish();
  await save("two");
  await publish(["text:home:vocal_mix_lead", "text:software:searchTitle"]);
  const now = await shown("zh");
  expect(now).toMatchObject({
    lead: `中-lead-two ${nt(now.amount)}`,
    title: "中-title-two",
    home: "中-home-one",
    intro: "中-intro-one",
    description: "中-desc-one",
  });
});

it("fills a released sentence with the price in force, without a new release", async () => {
  await save("one");
  await publish();
  const before = await shown("zh");
  const amount = (before.amount ?? 0) + 1234;
  await db
    .prepare(
      "INSERT INTO price_versions (id,service_id,base_twd,effective_from) VALUES ('r11-price','vocal_mix',?,?)",
    )
    .bind(amount, new Date().toISOString())
    .run();
  expect((await shown("zh")).lead).toBe(`中-lead-one ${nt(amount)}`);
  expect((await shown("en")).lead).toBe(`en-lead-one ${nt(amount)}`);
});
