import { env } from "cloudflare:workers";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { beforeAll, expect, it, vi } from "vitest";
import { createCloudflareContextProvider } from "../../app/lib/cloudflare/context";
import {
  getCommissionReadiness,
  isCommissionEnabled,
} from "../../app/lib/commission/availability.server";
import { CommissionDraftSchema } from "../../app/lib/commission/schema";
import {
  SERVICE_TERM_DOCUMENT,
  TERM_DOCUMENT_IDS,
} from "../../app/lib/commission/term-outline";
import type { Env } from "../../app/lib/env.server";
import { SERVICE_IDS, type ServiceId } from "../../app/lib/services/service-id";
import { action as prepare } from "../../app/routes/api/commission-prepare";
import { action as submit } from "../../app/routes/api/commission-submit";
import { loader } from "../../app/routes/public/commission-service";
import { createTestEnv } from "../helpers/test-env";

const languages = ["zh", "en"] as const;
const services = [
  "mixing/full",
  "mixing/vocal",
  "song-transition/simple",
  "song-transition/edit",
];
const limit = vi.fn(async () => ({ success: true }));
const context = createCloudflareContextProvider(
  {
    ...createTestEnv({
      DB: env.DB,
      TURNSTILE_SITE_KEY: "1x00000000000000000000AA",
    }),
    SUBMISSION_RATE_LIMITER: { limit },
  } as unknown as Env,
  {} as ExecutionContext,
  { nonce: "test", requestId: "test" },
);

beforeAll(async () => {
  const at = "2026-08-10T00:00:00Z";
  for (const lang of languages) {
    for (const doc of TERM_DOCUMENT_IDS) {
      const id = `test-${doc}-${lang}`;
      await env.DB.batch([
        env.DB.prepare(
          "INSERT INTO term_versions (id, document_id, locale, version_number, body_json, created_at, effective_from) VALUES (?, ?, ?, 1, ?, ?, ?)",
        ).bind(
          id,
          doc,
          lang,
          '[{"key":"test","title":"Test","text":"Test"}]',
          at,
          at,
        ),
        env.DB.prepare(
          "INSERT INTO term_publications (document_id, locale, version_id, effective_from) VALUES (?, ?, ?, ?)",
        ).bind(doc, lang, id, at),
      ]);
    }
  }
  const now = new Date().toISOString();
  await env.DB.prepare(
    "INSERT INTO fx_rates (rate_date, base_currency, quote_currency, rate_scaled, scale, source, fetched_at) VALUES (?, 'TWD', 'USD', 3050000, 100000000, 'Frankfurter', ?)",
  )
    .bind(now.slice(0, 10), now)
    .run();
});

function serviceDetails(service: ServiceId) {
  const song = { order: 1, url: "https://example.com/source" };
  const transition = { targetDuration: "1:00", transitionStyle: "Test" };
  switch (service) {
    case "simple_transition":
      return {
        ...transition,
        songs: [{ ...song, transitionAt: "0:30" }],
        sequenceConfirmed: true,
        seamless: true,
        consultation: false,
      };
    case "edit_transition":
      return {
        ...transition,
        songs: [{ ...song, segmentDuration: "1:00", transitionPoint: "0:30" }],
        referenceUrls: [],
        cuts: "",
        reorderNotes: "",
        tempoPitchNotes: "",
        introOutroNotes: "",
        effectNotes: "",
      };
    default:
      return {
        genre: "Test",
        referenceUrls: ["https://example.com/reference"],
        bpm: "unknown",
        key: "unknown",
        direction: "test",
      };
  }
}

function args(locale: string, endpoint: string, serviceId: ServiceId) {
  const draft = CommissionDraftSchema.parse({
    serviceId,
    displayName: "Test",
    email: "test@example.com",
    contacts: [{ platform: "Test", account: "test" }],
    projectLinks: ["https://example.com/project"],
    usagePurpose: "Test",
    desiredDate: "",
    adultStatus: "adult",
    guardianAuthorized: false,
    studentRequested: false,
    studentProofUrl: "",
    creditAccountId: "test",
    portfolioConsent: false,
    rush: false,
    sourcePrep: false,
    ...serviceDetails(serviceId),
  });
  return {
    request: new Request(`https://example.com/api/commission/${endpoint}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "CF-Connecting-IP": "203.0.113.10",
      },
      body: JSON.stringify({
        locale,
        draft,
        termVersionIds: [
          "common",
          SERVICE_TERM_DOCUMENT[serviceId],
          "privacy",
        ].map((doc) => `test-${doc}-${locale}`),
        termsAccepted: true,
        turnstileToken: "test",
      }),
    }),
    context,
    params: {},
  } as unknown as ActionFunctionArgs;
}

async function counts() {
  return env.DB.prepare(
    "SELECT (SELECT COUNT(*) FROM cases) AS cases_count, (SELECT COUNT(*) FROM submission_attempts) AS attempts, (SELECT COUNT(*) FROM case_runtime) AS runtime",
  ).first();
}

it("keeps all eight wizard URLs and both actions closed despite complete publications, prices and FX", async () => {
  expect(await isCommissionEnabled(env.DB)).toBe(false);
  const before = await counts();
  const fetcher = vi.fn(async () =>
    Response.json({ success: true, hostname: "localhost", action: "test" }),
  );
  vi.stubGlobal("fetch", fetcher);
  try {
    for (const redesign of [0, 1]) {
      await env.DB.prepare(
        "UPDATE site_switch SET redesign_enabled = ? WHERE id = 1",
      )
        .bind(redesign)
        .run();
      const readiness = await getCommissionReadiness(env.DB, new Date());
      expect(readiness).toHaveLength(4);
      for (const row of readiness) {
        expect(row.price?.baseTwd).toBeGreaterThan(0);
        expect(row.terms.zh.ready && row.terms.en.ready).toBe(true);
        expect(row.open).toEqual({ zh: false, en: false });
      }
      for (const lang of languages) {
        for (const path of services) {
          const [category, service] = path.split("/");
          await expect(
            loader({
              request: new Request(
                `https://example.com/${lang}/commission/${path}`,
              ),
              context,
              params: { lang, category, service },
            } as unknown as LoaderFunctionArgs),
          ).rejects.toMatchObject({ status: 404 });
        }
        for (const serviceId of SERVICE_IDS) {
          for (const [endpoint, action] of [
            ["prepare", prepare],
            ["submit", submit],
          ] as const) {
            const response = await action(args(lang, endpoint, serviceId));
            expect(response.status).toBe(403);
            expect(await response.json()).toMatchObject({
              ok: false,
              error: { code: "commission_closed" },
            });
            expect(response.headers.get("cache-control")).toBe("no-store");
          }
        }
      }
    }
    expect(await counts()).toEqual(before);
    expect(fetcher).not.toHaveBeenCalled();
    expect(limit).not.toHaveBeenCalled();
    // Prove the very same requests are otherwise valid, with a local challenge stub.
    await env.DB.prepare(
      "UPDATE site_switch SET commission_enabled = 1 WHERE id = 1",
    ).run();
    for (const lang of languages) {
      for (const serviceId of SERVICE_IDS) {
        expect(
          await (await prepare(args(lang, "prepare", serviceId))).json(),
        ).toMatchObject({ ok: true, data: { readyToSubmit: true } });
      }
    }
    expect(fetcher).toHaveBeenCalledTimes(
      languages.length * SERVICE_IDS.length,
    );
  } finally {
    vi.unstubAllGlobals();
    await env.DB.prepare(
      "UPDATE site_switch SET commission_enabled = 0, redesign_enabled = 0 WHERE id = 1",
    ).run();
  }
});

it("requires explicit opt-in even when the singleton row is missing", async () => {
  await env.LEGACY_DB.prepare(
    "CREATE TABLE site_switch (id INTEGER PRIMARY KEY, commission_enabled INTEGER)",
  ).run();
  expect(await isCommissionEnabled(env.LEGACY_DB)).toBe(false);
});
