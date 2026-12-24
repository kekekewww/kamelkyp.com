/** What visitors get from the redesigned pages before and after publishing. */
import { env } from "cloudflare:workers";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { beforeAll, expect, it } from "vitest";
import { DeckPage } from "../../app/components/deck/page";
import {
  loadBusiness,
  publishBusiness,
} from "../../app/lib/cms/business-panel.server";
import { getPublicSiteContext } from "../../app/lib/cms/public/site.server";
import {
  loadPublicDeck,
  loadStudioDeck,
} from "../../app/lib/deck/public.server";
import { changeSite } from "../../app/lib/deck/store.server";
import { publishViaView } from "../helpers/cms";
import { createTestEnv } from "../helpers/test-env";

const db = env.DB;
const testEnv = createTestEnv({ DB: db });
async function visit(path: "") {
  const data = await loadPublicDeck(db, "zh", testEnv);
  if (!data) throw new Error("not public");
  const site = await getPublicSiteContext(db, testEnv, "zh");
  const social = site.footerGroups
    .filter((group) => group.id === "find_me")
    .flatMap((group) => group.links);
  const Stub = createRoutesStub([
    {
      path: "*",
      Component: () => createElement(DeckPage, { data, social }),
    },
  ]);
  return renderToStaticMarkup(
    createElement(Stub, { initialEntries: [`/zh${path}`] }),
  );
}

/** The address the contact section prints. */
const contactAddress = (html: string) => html.match(/id="mail">([^<]+)</)?.[1];

beforeAll(async () => {
  for (const id of [
    "vocal_mix",
    "full_mix",
    "simple_transition",
    "edit_transition",
  ]) {
    await db
      .prepare("UPDATE services SET todo_content = 0 WHERE id = ?")
      .bind(`svc-${id}`)
      .run();
    await publishViaView(db, "services", `svc-${id}`);
  }
  await changeSite(db, {
    op: "save",
    revision: 0,
    site: { schema_version: 1, home: {}, software: {} },
  });
  await changeSite(db, { op: "publish", revision: 1 });
  await db
    .prepare("UPDATE site_switch SET redesign_enabled = 1 WHERE id = 1")
    .run();
});

it("changes every public place only once each section is published", async () => {
  const now = () => new Date();
  const link = "https://instagram.com/example";
  const before = await visit("");
  expect(before).toContain("NT$4,000");
  expect(before).toContain("3～14 個工作日");
  expect(before).toContain("mailto:hi@kamelkyp.com");
  expect(before).not.toContain(link);

  const state = await loadBusiness(db, now());
  const price = state.prices.find((row) => row.serviceId === "vocal_mix");
  const days = state.days.find((row) => row.serviceId === "edit_transition");
  if (!price?.active || !days) throw new Error("fixture");
  expect(await visit("")).toBe(before);

  await publishBusiness(
    db,
    {
      section: "prices",
      items: [
        {
          serviceId: "vocal_mix",
          baseTwd: 4567,
          activeId: price.active.id,
          versionCount: price.versionCount,
        },
      ],
    },
    now(),
  );
  await publishBusiness(
    db,
    {
      section: "days",
      items: [{ id: days.id, revision: days.revision, from: 7, to: 21 }],
    },
    now(),
  );
  await publishBusiness(
    db,
    {
      section: "footer",
      token: state.footer.token,
      items: [{ key: "new:instagram", url: link }],
    },
    now(),
  );
  await publishBusiness(
    db,
    {
      section: "email",
      revision: state.email.revision,
      value: "new@example.com",
    },
    now(),
  );

  const after = await visit("");
  expect(after).toContain("NT$4,567");
  expect(after).toContain("7～21 個工作日");
  expect(after).toContain("3～21 個工作日");
  expect(after).toContain(link);
  expect(contactAddress(after)).toBe("new@example.com");
});

it.each([
  ["no settings row", null, "hi@kamelkyp.com"],
  [
    "no confirmation on record",
    { contactEmail: "old@example.com" },
    "hi@kamelkyp.com",
  ],
  [
    "not confirmed",
    { contactEmail: "old@example.com", contactEmailConfirmedAt: null },
    "hi@kamelkyp.com",
  ],
  [
    "confirmed but empty",
    {
      contactEmail: "",
      contactEmailConfirmedAt: "2026-12-24T00:00:00.000Z",
    },
    "hi@kamelkyp.com",
  ],
  [
    "confirmed",
    {
      contactEmail: "old@example.com",
      contactEmailConfirmedAt: "2026-12-24T00:00:00.000Z",
    },
    "old@example.com",
  ],
])("shows the right address with %s", async (_name, brand, address) => {
  await db.prepare("DELETE FROM settings WHERE key = 'brand'").run();
  if (brand)
    await db
      .prepare(
        "INSERT INTO settings (key, data_json, revision, updated_at) VALUES ('brand', ?, 1, ?)",
      )
      .bind(
        JSON.stringify({ schemaVersion: 1, brandName: "Kamel", ...brand }),
        "2026-12-24T00:00:00.000Z",
      )
      .run();
  expect((await loadPublicDeck(db, "zh", testEnv))?.email).toBe(address);
  expect((await loadStudioDeck(db, "en", testEnv, false)).email).toBe(address);
  expect((await loadBusiness(db, new Date())).email.live).toBe(address);
  expect(contactAddress(await visit(""))).toBe(address);
});
