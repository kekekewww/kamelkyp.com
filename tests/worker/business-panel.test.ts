/**
 * Page editor business panel. The file shares one database, so every test
 * reads the state it builds on, and publish times only move forward (in the
 * past, so the route's real clock is always later).
 */
import { env } from "cloudflare:workers";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { beforeAll, describe, expect, it } from "vitest";
import { publishPriceVersions } from "../../app/lib/admin/service-catalog-service.server";
import { createCsrfToken } from "../../app/lib/auth/csrf.server";
import { createCloudflareContextProvider } from "../../app/lib/cloudflare/context";
import {
  type BusinessState,
  DEFAULT_EMAIL,
} from "../../app/lib/cms/business-panel";
import {
  loadBusiness,
  publishBusiness,
} from "../../app/lib/cms/business-panel.server";
import {
  getEntity,
  saveEntity,
  unpublishEntity,
} from "../../app/lib/cms/db/lifecycle.server";
import { listPublicServices } from "../../app/lib/cms/public/services.server";
import { getPublicSiteContext } from "../../app/lib/cms/public/site.server";
import {
  saveSocialLink,
  setSocialLinkEnabled,
} from "../../app/lib/cms/repositories/social-links.server";
import { getBrandSettings } from "../../app/lib/cms/settings.server";
import {
  ownerContext,
  STUDIO_CSRF_HEADER,
} from "../../app/lib/cms/studio/auth.server";
import { getActivePriceRule } from "../../app/lib/pricing/price-repository.server";
import { SERVICE_IDS, type ServiceId } from "../../app/lib/services/service-id";
import { action, loader } from "../../app/routes/api/studio/business-panel";
import { publishViaView } from "../helpers/cms";
import { createTestEnv } from "../helpers/test-env";

const db = env.DB;
const testEnv = createTestEnv({ DB: db });
const start = Date.now() - 60 * 60 * 1000;
let ticks = 0;
function tick(): Date {
  ticks += 1;
  return new Date(start + ticks * 1000);
}
const publish = (body: unknown, now = tick()) => publishBusiness(db, body, now);
const state = () => loadBusiness(db, tick());

beforeAll(async () => {
  for (const id of SERVICE_IDS) {
    await publishViaView(db, "services", `svc-${id}`);
  }
});

// ---- Prices

async function priceOf(serviceId: ServiceId) {
  const price = (await state()).prices.find(
    (item) => item.serviceId === serviceId,
  );
  if (!price?.active) throw new Error(`no price for ${serviceId}`);
  return { ...price, active: price.active };
}

async function priceItem(serviceId: ServiceId, add = 100) {
  const price = await priceOf(serviceId);
  return {
    serviceId,
    baseTwd: price.active.values.baseTwd + add,
    activeId: price.active.id,
    versionCount: price.versionCount,
  };
}

async function priceRows() {
  const [versions, publications] = await db.batch([
    db.prepare("SELECT * FROM price_versions ORDER BY id"),
    db.prepare("SELECT * FROM price_version_publications ORDER BY version_id"),
  ]);
  return {
    versions: (versions?.results ?? []) as Record<string, unknown>[],
    publications: (publications?.results ?? []) as Record<string, unknown>[],
  };
}

async function publicAmount(serviceId: ServiceId, now: Date) {
  const items = await listPublicServices(db, testEnv, "zh", { now });
  return items.find((item) => item.commissionServiceId === serviceId)?.price
    ?.amount;
}

describe("prices", () => {
  it("inserts one version per service, in force now, keeping other values", async () => {
    const ids = ["simple_transition", "edit_transition"] as const;
    const before = await Promise.all(ids.map(priceOf));
    const items = await Promise.all(ids.map((id) => priceItem(id)));
    const rows = await priceRows();
    for (const [index, id] of ids.entries()) {
      expect(await publicAmount(id, tick())).toBe(
        before[index]?.active.values.baseTwd,
      );
    }
    const now = tick();
    await publish({ section: "prices", items }, now);

    const after = await priceRows();
    expect(after.versions).toHaveLength(rows.versions.length + 2);
    expect(after.publications).toHaveLength(rows.publications.length + 2);
    // Nothing that existed was changed or removed.
    expect(after.versions).toEqual(expect.arrayContaining(rows.versions));
    expect(after.publications).toEqual(
      expect.arrayContaining(rows.publications),
    );
    for (const [index, id] of ids.entries()) {
      const rule = await getActivePriceRule(db, id, now.toISOString());
      expect(rule.baseTwd).toBe(items[index]?.baseTwd);
      expect(await publicAmount(id, now)).toBe(items[index]?.baseTwd);
      const price = await priceOf(id);
      expect(price.versionCount).toBe((before[index]?.versionCount ?? 0) + 1);
      expect(price.active.values).toEqual({
        ...before[index]?.active.values,
        baseTwd: items[index]?.baseTwd,
      });
      expect(price.next).toBeNull();
    }
  });

  it.each([0, 1])(
    "inserts nothing when the version count of item %i is outdated",
    async (stale) => {
      const items = [await priceItem("vocal_mix"), await priceItem("full_mix")];
      const rows = await priceRows();
      await expect(
        publish({
          section: "prices",
          items: items.map((item, index) =>
            index === stale
              ? { ...item, versionCount: item.versionCount - 1 }
              : item,
          ),
        }),
      ).rejects.toMatchObject({ code: "stale_revision" });
      expect(await priceRows()).toEqual(rows);
    },
  );

  it("refuses a wrong active id and an unchanged price", async () => {
    const good = await priceItem("vocal_mix");
    const other = await priceItem("full_mix");
    const rows = await priceRows();
    await expect(
      publish({
        section: "prices",
        items: [good, { ...other, activeId: "not-the-active-one" }],
      }),
    ).rejects.toMatchObject({ code: "stale_revision" });
    await expect(
      publish({
        section: "prices",
        items: [good, await priceItem("full_mix", 0)],
      }),
    ).rejects.toMatchObject({ code: "invalid_content" });
    await expect(
      publish({ section: "prices", items: [good, good] }),
    ).rejects.toMatchObject({ code: "invalid_content" });
    expect(await priceRows()).toEqual(rows);
  });

  it("guards every count inside the insert batch", async () => {
    const now = tick().toISOString();
    const inputs = await Promise.all(
      (["vocal_mix", "full_mix"] as const).map(async (serviceId) => {
        const { active, versionCount } = await priceOf(serviceId);
        return {
          serviceId,
          ...active.values,
          baseTwd: active.values.baseTwd + 100,
          effectiveFrom: now,
          publishedAt: now,
          expectedVersionCount: versionCount,
        };
      }),
    );
    const [first, second] = inputs;
    if (!first || !second) throw new Error("two inputs");
    const rows = await priceRows();
    await expect(
      publishPriceVersions(db, [
        first,
        { ...second, expectedVersionCount: second.expectedVersionCount + 1 },
      ]),
    ).rejects.toThrow("price_history_changed");
    expect(await priceRows()).toEqual(rows);
  });
});

// ---- Working days

async function serviceRow(id: ServiceId) {
  const row = await db
    .prepare(
      `SELECT revision, published_revision, turnaround_i18n, published_json,
              short_description_i18n FROM services WHERE id = ?`,
    )
    .bind(`svc-${id}`)
    .first<{
      revision: number;
      published_revision: number;
      turnaround_i18n: string;
      published_json: string;
      short_description_i18n: string;
    }>();
  if (!row) throw new Error(`no service ${id}`);
  return row;
}

async function dayItem(serviceId: ServiceId, from: number, to: number) {
  const { revision } = await serviceRow(serviceId);
  return { id: `svc-${serviceId}`, revision, from, to };
}

const allServices = () => Promise.all(SERVICE_IDS.map(serviceRow));

async function publicItem(serviceId: ServiceId, locale: "zh" | "en") {
  const items = await listPublicServices(db, testEnv, locale);
  return items.find((item) => item.commissionServiceId === serviceId);
}

describe("working days", () => {
  it("changes the published text of the listed services only", async () => {
    const untouched = await serviceRow("full_mix");
    const now = tick();
    await publish(
      {
        section: "days",
        items: [
          await dayItem("vocal_mix", 2, 4),
          await dayItem("simple_transition", 1, 1),
        ],
      },
      now,
    );
    expect((await publicItem("vocal_mix", "zh"))?.turnaround).toBe(
      "2–4 個工作日",
    );
    expect((await publicItem("vocal_mix", "en"))?.turnaround).toBe(
      "2–4 business days",
    );
    expect((await publicItem("simple_transition", "zh"))?.turnaround).toBe(
      "1 個工作日",
    );
    expect((await publicItem("simple_transition", "en"))?.turnaround).toBe(
      "1 business day",
    );
    for (const id of ["vocal_mix", "simple_transition"] as const) {
      const row = await serviceRow(id);
      expect(row.published_revision).toBe(row.revision);
    }
    expect(await serviceRow("full_mix")).toEqual(untouched);
  });

  it("leaves other unpublished edits unpublished", async () => {
    const id = "svc-full_mix";
    const entity = await getEntity(db, "service", id);
    if (!entity) throw new Error("no service");
    const before = (await publicItem("full_mix", "zh"))?.shortDescription;
    await saveEntity(
      db,
      "service",
      id,
      entity.meta.revision,
      {
        ...entity.content,
        shortDescription: { zh: "還沒發布", en: "Not published yet" },
      },
      tick(),
    );

    await publish({
      section: "days",
      items: [await dayItem("full_mix", 3, 9)],
    });

    const item = await publicItem("full_mix", "zh");
    expect(item?.turnaround).toBe("3–9 個工作日");
    expect(item?.shortDescription).toBe(before);
    const row = await serviceRow("full_mix");
    expect(row.short_description_i18n).toContain("Not published yet");
    expect(row.published_json).not.toContain("Not published yet");
    expect(row.published_revision).toBeLessThan(row.revision);
    expect(JSON.parse(row.turnaround_i18n)).toEqual({
      zh: "3–9 個工作日",
      en: "3–9 business days",
    });
  });

  it("changes nothing when one of two revisions is stale", async () => {
    const good = await dayItem("vocal_mix", 8, 9);
    const stale = await dayItem("edit_transition", 8, 9);
    const rows = await allServices();
    for (const items of [
      [good, { ...stale, revision: stale.revision + 1 }],
      [{ ...good, revision: good.revision + 1 }, stale],
    ]) {
      await expect(publish({ section: "days", items })).rejects.toMatchObject({
        code: "stale_revision",
      });
    }
    expect(await allServices()).toEqual(rows);
  });

  it("refuses an unpublished service", async () => {
    await unpublishEntity(db, "service", "svc-edit_transition", tick());
    try {
      const items = [
        await dayItem("vocal_mix", 8, 9),
        await dayItem("edit_transition", 8, 9),
      ];
      const rows = await allServices();
      await expect(publish({ section: "days", items })).rejects.toMatchObject({
        code: "stale_revision",
      });
      expect(await allServices()).toEqual(rows);
    } finally {
      await publishViaView(db, "services", "svc-edit_transition");
    }
  });

  it("refuses impossible ranges and a repeated id", async () => {
    const item = await dayItem("vocal_mix", 3, 5);
    const rows = await allServices();
    for (const items of [
      [{ ...item, from: 6, to: 5 }],
      [{ ...item, from: 0 }],
      [{ ...item, to: 366 }],
      [item, item],
    ]) {
      await expect(publish({ section: "days", items })).rejects.toMatchObject({
        code: "invalid_content",
      });
    }
    expect(await allServices()).toEqual(rows);
  });
});

// ---- Footer links

async function linkRows() {
  const { results } = await db
    .prepare("SELECT * FROM social_links ORDER BY id")
    .all<{
      id: string;
      platform: string;
      label_i18n: string;
      url: string;
      enabled: number;
    }>();
  return results;
}

async function findMe(locale: "zh" | "en") {
  const site = await getPublicSiteContext(db, testEnv, locale);
  return (
    site.footerGroups.find((group) => group.id === "find_me")?.links ?? []
  ).map((link) => link.url);
}

async function footer(items: { key: string; url: string }[], token?: string) {
  return publish({
    section: "footer",
    token: token ?? (await state()).footer.token,
    items,
  });
}

/** A visible link of its own for one test. */
function addLink(platform: string, path: string) {
  return saveSocialLink(
    db,
    {
      platform,
      label: { zh: path, en: path },
      url: `https://example.com/${path}`,
    },
    tick(),
  );
}

describe("footer links", () => {
  it("hides a cleared link, keeps its row and address, and shows it again", async () => {
    const link = await addLink("threads", "threads");
    expect(await findMe("zh")).toContain(link.url);
    const count = (await linkRows()).length;

    await footer([{ key: link.id, url: "" }]);
    let rows = await linkRows();
    expect(rows).toHaveLength(count);
    expect(rows.find((row) => row.id === link.id)).toMatchObject({
      url: link.url,
      enabled: 0,
    });
    expect(await findMe("zh")).not.toContain(link.url);
    expect(
      (await state()).footer.links.find((item) => item.key === link.id),
    ).toMatchObject({ url: link.url, shown: false });

    await footer([{ key: link.id, url: link.url }]);
    rows = await linkRows();
    expect(rows).toHaveLength(count);
    expect(rows.find((row) => row.id === link.id)?.enabled).toBe(1);
    expect(await findMe("en")).toContain(link.url);
  });

  it("creates one row with both labels, public only after publishing", async () => {
    const url = "https://instagram.com/example";
    const count = (await linkRows()).length;
    const { token, links } = (await state()).footer;
    expect(links.map((link) => link.key)).toContain("new:instagram");
    expect(await findMe("zh")).not.toContain(url);

    await footer([{ key: "new:instagram", url }], token);

    const rows = await linkRows();
    expect(rows).toHaveLength(count + 1);
    const row = rows.find((item) => item.platform === "instagram");
    expect(row).toMatchObject({ url, enabled: 1 });
    expect(JSON.parse(row?.label_i18n ?? "{}")).toEqual({
      zh: "Instagram",
      en: "Instagram",
    });
    expect(await findMe("zh")).toContain(url);
    expect(await findMe("en")).toContain(url);
    expect((await state()).footer.links.map((link) => link.key)).not.toContain(
      "new:instagram",
    );
  });

  it("writes nothing when a link changed elsewhere", async () => {
    const link = await addLink("spotify", "spotify");
    const other = await addLink("other", "other");
    const { token } = (await state()).footer;
    await setSocialLinkEnabled(db, other.id, false, tick());
    const rows = await linkRows();

    const update = { key: link.id, url: "https://example.com/changed" };
    const create = {
      key: "new:youtube",
      url: "https://youtube.com/@example",
    };
    for (const items of [[update], [create], [update, create]]) {
      await expect(footer(items, token)).rejects.toMatchObject({
        code: "stale_revision",
      });
    }
    expect(await linkRows()).toEqual(rows);
  });

  it.each([
    "http://example.com/me",
    "javascript:alert(1)",
    "https://user:pass@example.com/me",
  ])("refuses %s and writes nothing", async (url) => {
    const link = await addLink("linkedin", "linkedin");
    const rows = await linkRows();
    await expect(
      footer([
        { key: link.id, url: "https://example.com/fine" },
        { key: "new:github", url },
      ]),
    ).rejects.toMatchObject({ code: "invalid_content" });
    expect(await linkRows()).toEqual(rows);
  });

  it("refuses a made-up new platform", async () => {
    const rows = await linkRows();
    for (const key of ["new:nothing", "new:constructor", "missing-id"]) {
      await expect(
        footer([{ key, url: "https://example.com/me" }]),
      ).rejects.toMatchObject({ code: "stale_revision" });
    }
    expect(await linkRows()).toEqual(rows);
  });

  it("does not list an email row", async () => {
    const email = await saveSocialLink(
      db,
      {
        platform: "email",
        label: { zh: "信箱", en: "Email" },
        url: "someone@example.com",
      },
      tick(),
    );
    const keys = (await state()).footer.links.map((link) => link.key);
    expect(keys).not.toContain(email.id);
  });
});

// ---- Contact email

/** Compared as one string so a failure never prints the stored address. */
const brandJson = async () => JSON.stringify(await getBrandSettings(db));

describe("contact email", () => {
  const address = "bookings@example.com";

  it("publishes and confirms the address, leaving other fields alone", async () => {
    const before = await getBrandSettings(db);
    const { email } = await state();
    expect(email.live).toBe(DEFAULT_EMAIL);
    expect(before.value.contactEmail === email.live).toBe(false);
    expect(before.value.contactEmailConfirmedAt).toBeNull();

    const now = tick();
    await publish(
      { section: "email", revision: email.revision, value: address },
      now,
    );

    const after = await getBrandSettings(db);
    expect((await state()).email).toEqual({
      live: address,
      revision: after.revision,
    });
    expect(after.value.contactEmailConfirmedAt).toBe(now.toISOString());
    const rest = ({
      contactEmail: _email,
      contactEmailConfirmedAt: _at,
      ...others
    }: typeof after.value) => others;
    expect(rest(after.value)).toEqual(rest(before.value));
  });

  it("refuses a stale revision, empty and malformed addresses", async () => {
    const { revision } = (await state()).email;
    const stored = await brandJson();
    await expect(
      publish({
        section: "email",
        revision: revision - 1,
        value: "new@example.com",
      }),
    ).rejects.toMatchObject({ code: "stale_revision" });
    for (const value of ["", "   ", "not-an-address", "a@b", "a b@c.com"]) {
      await expect(
        publish({ section: "email", revision, value }),
      ).rejects.toMatchObject({ code: "invalid_content" });
    }
    expect((await brandJson()) === stored).toBe(true);
  });
});

// ---- Route

const owner = { subject: "owner-subject", email: "admin@example.com" };
const URL_ = "https://kamelkyp.com/api/studio/business";

function args(request: Request, identity?: typeof owner) {
  const context = createCloudflareContextProvider(
    testEnv,
    {} as ExecutionContext,
    { nonce: "n", requestId: "r" },
  );
  if (identity) context.set(ownerContext, identity);
  return { request, params: {}, context } as unknown as LoaderFunctionArgs &
    ActionFunctionArgs;
}

async function post(body: string, csrf = true) {
  const headers: Record<string, string> = {
    Origin: "https://kamelkyp.com",
    "Content-Type": "application/json",
  };
  if (csrf) {
    headers[STUDIO_CSRF_HEADER] = await createCsrfToken({
      subject: owner.subject,
      secret: testEnv.CSRF_SECRET,
      now: new Date(),
    });
  }
  return new Request(URL_, { method: "POST", headers, body });
}

async function refusal(run: () => unknown): Promise<number> {
  try {
    return ((await run()) as Response).status;
  } catch (error) {
    if (error instanceof Response) return error.status;
    throw error;
  }
}

describe("/api/studio/business", () => {
  const emailBody = async () =>
    JSON.stringify({
      section: "email",
      revision: (await state()).email.revision,
      value: "route@example.com",
    });

  it("refuses a read without an owner", async () => {
    expect(await refusal(() => loader(args(new Request(URL_))))).toBe(403);
  });

  it("refuses a write without CSRF or owner, and writes nothing", async () => {
    const body = await emailBody();
    const stored = await brandJson();
    const noToken = args(await post(body, false), owner);
    expect(await refusal(() => action(noToken))).toBe(403);
    const noOwner = args(await post(body));
    expect(await refusal(() => action(noOwner))).toBe(403);
    expect((await brandJson()) === stored).toBe(true);
  });

  it("publishes and answers the fresh state, then 409 for the same body", async () => {
    const body = await emailBody();
    const response = (await action(args(await post(body), owner))) as Response;
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const fresh = (await response.json()) as BusinessState;
    expect(fresh.email.live).toBe("route@example.com");
    expect(fresh.prices).toHaveLength(SERVICE_IDS.length);

    const again = (await action(args(await post(body), owner))) as Response;
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({
      code: "stale_revision",
      message: expect.any(String),
    });
  });

  it("answers 422 for malformed JSON", async () => {
    const response = (await action(
      args(await post("{not json"), owner),
    )) as Response;
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      code: "invalid_content",
      message: expect.any(String),
    });
  });
});
