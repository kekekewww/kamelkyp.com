import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const renderer = "scripts/render-wrangler-config.mjs";
const required = {
  D1_DATABASE_ID: "preview-d1-id",
  TURNSTILE_SITE_KEY: "site-key",
  RATE_LIMIT_NAMESPACE_ID: "41004",
  ACCESS_AUD: "access-audience",
  ACCESS_TEAM_DOMAIN: "https://team.cloudflareaccess.com",
  ADMIN_EMAIL: "admin@example.com",
};

async function render(
  environment: "preview" | "production",
  variables: Record<string, string | undefined>,
) {
  const directory = await mkdtemp(join(tmpdir(), "wrangler-render-"));
  const source = join(directory, "build", "server", "wrangler.json");
  const output = join(
    directory,
    "build",
    "server",
    ".wrangler.generated.jsonc",
  );

  await mkdir(join(directory, "build", "server"), { recursive: true });
  await writeFile(
    source,
    JSON.stringify({
      name: "framework-generated-worker",
      main: "./index.js",
      assets: { directory: "../client" },
      compatibility_date: "2026-08-10",
      r2_buckets: [{ binding: "MEDIA", bucket_name: "kamelkyp-media-local" }],
      vars: {
        DECK_PREVIEW: "on",
        STUDIO_DEV_OWNER_EMAIL: "leaked@example.com",
      },
    }),
  );

  const result = spawnSync(process.execPath, [renderer, environment], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: {
      ...process.env,
      DECK_PREVIEW: undefined,
      ...variables,
      WRANGLER_SOURCE_CONFIG: source,
      WRANGLER_OUTPUT_CONFIG: output,
    },
  });

  return {
    ...result,
    directory,
    output,
    async readOutput() {
      return JSON.parse(await readFile(output, "utf8"));
    },
  };
}

describe("cloud project configuration", () => {
  it("keeps SSR enabled and the Worker entry explicit", async () => {
    const routerConfig = await readFile("react-router.config.ts", "utf8");
    const wranglerConfig = JSON.parse(
      await readFile("wrangler.base.jsonc", "utf8"),
    );

    expect(routerConfig).toContain("ssr: true");
    expect(wranglerConfig.main).toBe("./workers/app.ts");
    expect(wranglerConfig.compatibility_flags).toContain("nodejs_compat");
  });

  it("keeps resource identifiers and secrets out of the committed base config", async () => {
    const source = await readFile("wrangler.base.jsonc", "utf8");

    expect(source).not.toContain("database_id");
    expect(source.toLowerCase()).not.toContain("api_token");
    expect(source.toLowerCase()).not.toContain("hmac");
    expect(source.toLowerCase()).not.toContain("secret");
  });

  it("renders preview configuration from the generated SSR Worker artifact", async () => {
    const result = await render("preview", {
      ...required,
      PR_NUMBER: "42",
      DECK_PREVIEW: "on",
      WORKERS_DEV_SUBDOMAIN: "example-workers",
    });

    try {
      expect(result.status).toBe(0);
      const config = await result.readOutput();
      expect(config).toMatchObject({
        name: "kamelkyp-com-pr-42",
        main: "./index.js",
        assets: { directory: "../client" },
        vars: {
          DECK_PREVIEW: "on",
          APP_ORIGIN: "https://kamelkyp-com-pr-42.example-workers.workers.dev",
        },
      });
      expect(config.placement).toEqual({ region: "aws:ap-southeast-1" });
      expect(config.d1_databases).toEqual([
        expect.objectContaining({
          binding: "DB",
          database_name: "kamelkyp-preview",
          database_id: "preview-d1-id",
          migrations_dir: "../../migrations",
        }),
      ]);
      expect(config.ratelimits).toEqual([
        {
          name: "SUBMISSION_RATE_LIMITER",
          namespace_id: "41004",
          simple: { limit: 10, period: 60 },
        },
      ]);
      expect(config.secrets).toEqual({
        required: [
          "TURNSTILE_SECRET",
          "APPS_SCRIPT_URL",
          "APPS_SCRIPT_HMAC_SECRET",
          "CSRF_SECRET",
        ],
      });
      expect(JSON.stringify(config)).not.toContain("private-hmac");

      const source = await readFile(renderer, "utf8");
      expect(source).toContain("build/server/wrangler.json");
      expect(source).not.toContain("workers/app.ts");
    } finally {
      await rm(result.directory, { recursive: true, force: true });
    }
  });

  it("renders the production Worker name and origin exactly", async () => {
    const result = await render("production", {
      ...required,
      DECK_PREVIEW: "on",
      APP_ORIGIN: "https://kamelkyp.com",
    });

    try {
      expect(result.status).toBe(0);
      const config = await result.readOutput();
      expect(config.name).toBe("kamelkyp-com");
      expect(config.vars).not.toHaveProperty("DECK_PREVIEW");
      expect(config.vars.APP_ORIGIN).toBe("https://kamelkyp.com");
      // Frankfurter v1 serves only ECB currencies, which exclude TWD.
      expect(config.vars.FX_API_URL).toBe(
        "https://api.frankfurter.dev/v2/rate/TWD/USD",
      );
      expect(config.placement).toEqual({ region: "aws:ap-east-1" });
      expect(config.d1_databases[0]).toMatchObject({
        database_name: "kamelkyp-production",
        migrations_dir: "../../migrations",
      });
      expect(config.routes).toEqual([
        { pattern: "kamelkyp.com", custom_domain: true },
      ]);
    } finally {
      await rm(result.directory, { recursive: true, force: true });
    }
  });

  it("keeps a local-only media bucket in the base config", async () => {
    const wranglerConfig = JSON.parse(
      await readFile("wrangler.base.jsonc", "utf8"),
    );
    expect(wranglerConfig.r2_buckets).toEqual([
      { binding: "MEDIA", bucket_name: "kamelkyp-media-local" },
    ]);
  });

  it("renders the media bucket and media vars when configured", async () => {
    const result = await render("production", {
      ...required,
      APP_ORIGIN: "https://kamelkyp.com",
      R2_MEDIA_BUCKET: "kamelkyp-media",
      MEDIA_PUBLIC_BASE_URL: "https://media.kamelkyp.com",
      MEDIA_CORS_HOSTS: "media.kamelkyp.com,raw.githubusercontent.com",
      IMAGE_TRANSFORMATIONS: "on",
    });

    try {
      expect(result.status).toBe(0);
      const config = await result.readOutput();
      expect(config.r2_buckets).toEqual([
        { binding: "MEDIA", bucket_name: "kamelkyp-media" },
      ]);
      expect(config.vars).toMatchObject({
        MEDIA_PUBLIC_BASE_URL: "https://media.kamelkyp.com",
        MEDIA_CORS_HOSTS: "media.kamelkyp.com,raw.githubusercontent.com",
        IMAGE_TRANSFORMATIONS: "on",
      });
    } finally {
      await rm(result.directory, { recursive: true, force: true });
    }
  });

  it("turns uploads off and never ships the local bucket or a dev owner", async () => {
    const result = await render("preview", {
      ...required,
      PR_NUMBER: "42",
      WORKERS_DEV_SUBDOMAIN: "example-workers",
      R2_MEDIA_BUCKET: undefined,
      MEDIA_PUBLIC_BASE_URL: undefined,
      MEDIA_CORS_HOSTS: undefined,
      IMAGE_TRANSFORMATIONS: undefined,
      STUDIO_DEV_OWNER_EMAIL: "admin@example.com",
    });

    try {
      expect(result.status).toBe(0);
      const config = await result.readOutput();
      expect(config.r2_buckets).toEqual([]);
      expect(config.vars).not.toHaveProperty("DECK_PREVIEW");
      expect(config.vars.IMAGE_TRANSFORMATIONS).toBe("off");
      expect(config.vars).not.toHaveProperty("MEDIA_PUBLIC_BASE_URL");
      expect(JSON.stringify(config)).not.toContain("STUDIO_DEV_OWNER");
      expect(JSON.stringify(config)).not.toContain("kamelkyp-media-local");
    } finally {
      await rm(result.directory, { recursive: true, force: true });
    }
  });

  it("rejects invalid media configuration", async () => {
    for (const [name, value, code] of [
      [
        "MEDIA_PUBLIC_BASE_URL",
        "http://media.example.com",
        "invalid_media_public_base_url",
      ],
      ["R2_MEDIA_BUCKET", "Bad_Bucket", "invalid_r2_media_bucket"],
      ["MEDIA_CORS_HOSTS", "https://x.example", "invalid_media_cors_hosts"],
      ["IMAGE_TRANSFORMATIONS", "yes", "invalid_image_transformations"],
    ] as const) {
      const result = await render("preview", {
        ...required,
        PR_NUMBER: "42",
        WORKERS_DEV_SUBDOMAIN: "example-workers",
        [name]: value,
      });
      try {
        expect(result.status).not.toBe(0);
        expect(result.stderr).toContain(code);
      } finally {
        await rm(result.directory, { recursive: true, force: true });
      }
    }
  });

  it("fails closed when the preview PR number is missing", async () => {
    const result = await render("preview", {
      ...required,
      PR_NUMBER: undefined,
      WORKERS_DEV_SUBDOMAIN: "example-workers",
    });

    try {
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain("missing_pr_number");
    } finally {
      await rm(result.directory, { recursive: true, force: true });
    }
  });

  it("rejects an invalid preview subdomain", async () => {
    const result = await render("preview", {
      ...required,
      PR_NUMBER: "42",
      WORKERS_DEV_SUBDOMAIN: "invalid.example",
    });

    try {
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain("invalid_workers_dev_subdomain");
    } finally {
      await rm(result.directory, { recursive: true, force: true });
    }
  });

  it("fails closed for a missing or invalid Rate Limiting namespace", async () => {
    for (const namespaceId of [undefined, "not-a-number"]) {
      const result = await render("preview", {
        ...required,
        RATE_LIMIT_NAMESPACE_ID: namespaceId,
        PR_NUMBER: "42",
        WORKERS_DEV_SUBDOMAIN: "example-workers",
      });

      try {
        expect(result.status).not.toBe(0);
        expect(result.stderr).toMatch(
          /missing_rate_limit_namespace_id|invalid_rate_limit_namespace_id/,
        );
      } finally {
        await rm(result.directory, { recursive: true, force: true });
      }
    }
  });

  it("keeps the generated deployment config ignored and untracked", async () => {
    const gitignore = await readFile(".gitignore", "utf8");
    const tracked = spawnSync(
      "git",
      ["ls-files", "--error-unmatch", "build/server/.wrangler.generated.jsonc"],
      { cwd: process.cwd(), encoding: "utf8" },
    );

    expect(gitignore).toContain("build/");
    expect(gitignore).toContain(".wrangler.secrets.json");
    expect(tracked.status).not.toBe(0);
  });

  it("keeps deployment expressions executable and check names stable", async () => {
    const ci = await readFile(".github/workflows/ci.yml", "utf8");
    const preview = await readFile(
      ".github/workflows/deploy-preview.yml",
      "utf8",
    );

    expect(ci).toContain("name: ci");
    expect(ci).toMatch(/jobs:\s*\n\s+quality:/);
    expect(ci).toMatch(/\n\s+worker:/);
    expect(preview).toContain("name: preview");
    const steps = preview.split(/\n {6}- /);
    const renderStep = steps.filter((step) => step.includes("DECK_PREVIEW:"));
    expect(renderStep).toHaveLength(1);
    expect(renderStep[0]).toContain('DECK_PREVIEW: "on"');
    expect(renderStep[0]).toContain(
      "run: node scripts/render-wrangler-config.mjs preview",
    );
    expect(
      steps.find((step) => step.includes("run: npm run test:e2e")),
    ).toContain('E2E_DECK: "1"');
    expect(preview).not.toMatch(
      /e2e-fixtures|tests\/fixtures|commission_enabled|term_publications|E2E_LOOPBACK/,
    );
    const production = await readFile(
      ".github/workflows/deploy-production.yml",
      "utf8",
    );
    expect(production).not.toMatch(/DECK_PREVIEW|E2E_DECK/);
    expect(preview).toMatch(/jobs:\s*\n\s+deploy:/);
    expect(preview).not.toContain("\\${");
    expect(preview).not.toMatch(/^ {4}env:\r?\n {6}CLOUDFLARE_API_TOKEN:/m);
    // biome-ignore lint/suspicious/noTemplateCurlyInString: verifies literal GitHub expression syntax
    expect(preview).toContain("${{ secrets.CLOUDFLARE_API_TOKEN }}");
    expect(preview).toContain('"$CLOUDFLARE_API_TOKEN"');
    expect(preview).toContain("$PR_NUMBER.$WORKERS_DEV_SUBDOMAIN");
    expect(preview).toMatch(
      /name: Apply preview migrations[\s\S]*?env:\r?\n\s+CLOUDFLARE_API_TOKEN:/,
    );
    expect(preview).toMatch(
      /name: Deploy preview Worker[\s\S]*?env:\r?\n\s+CLOUDFLARE_API_TOKEN:/,
    );
    expect(ci).toContain("scripts/render-wrangler-config.mjs preview");
    expect(ci).toContain("--config build/server/.wrangler.generated.jsonc");
  });

  it("runs exactly the contract's named worker tests, and they exist", async () => {
    const contract = await readFile(
      ".github/workflows/config-contract.yml",
      "utf8",
    );
    const runner = "npx vitest run --config vitest.worker.config.ts ";
    const runs = contract
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.startsWith("- run: "));
    // `npm run test:worker` appends the `tests/worker` directory, which
    // matches every worker file, so the named files would change nothing.
    expect(runs.filter((run) => run.includes("test:worker"))).toEqual([]);
    const steps = runs.filter((run) => run.includes("tests/worker"));
    expect(steps).toHaveLength(1);
    expect(steps[0]?.startsWith(`- run: ${runner}`)).toBe(true);
    const files = (steps[0] ?? "")
      .slice(`- run: ${runner}`.length)
      .split(/\s+/);
    expect(files).toEqual([
      "tests/worker/migrations.test.ts",
      "tests/worker/public-terms.test.ts",
    ]);
    // Vitest fails only when no filter matches, so a renamed or deleted file
    // would leave the step green: each must exist.
    const sources = await Promise.all(
      files.map((file) => readFile(file, "utf8")),
    );
    // The live term_publications pointer trigger (wp5 §6.2, plan §2.3).
    expect(sources[1]).toContain(
      "rejects a term publication pointer with a mismatched version tuple",
    );
  });

  it("normalizes repository text files to LF for cross-platform checks", async () => {
    const attributes = await readFile(".gitattributes", "utf8");

    expect(attributes).toContain("* text=auto eol=lf");
  });
});
