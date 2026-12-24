import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

// Fixtures publish synthetic documents and must stay on local D1.
export const E2E_DATABASE = "kamelkyp-preview";

/** Applied in this order; the first failure stops the seeding. */
export const SEED_FILES = [
  "tests/fixtures/media-e2e.sql",
  "tests/fixtures/cms-e2e.sql",
  "tests/fixtures/fx-e2e.sql",
  "tests/fixtures/terms-e2e.sql",
];

/** All are applied, even after one fails. */
export const CLEANUP_FILES = [
  "tests/fixtures/cms-e2e-cleanup.sql",
  "tests/fixtures/media-e2e-cleanup.sql",
  "tests/fixtures/fx-e2e-cleanup.sql",
  "tests/fixtures/terms-e2e-cleanup.sql",
];

const wranglerCli = "node_modules/wrangler/bin/wrangler.js";

export function executeFixture(file, target, env = process.env) {
  if (
    !target.includes("--local") ||
    target.some((arg) => arg.startsWith("--remote"))
  )
    throw new Error("local_fixtures_only");
  const result = spawnSync(
    process.execPath,
    [wranglerCli, "d1", "execute", E2E_DATABASE, ...target, "--file", file],
    { cwd: process.cwd(), env, stdio: "inherit" },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`e2e_fixture_failed ${file}`);
}

export function seedFixtures(target, env) {
  for (const file of SEED_FILES) executeFixture(file, target, env);
}

/** Returns the cleanup files that failed. */
export function cleanupFixtures(target, env) {
  const failed = [];
  for (const file of CLEANUP_FILES) {
    try {
      executeFixture(file, target, env);
    } catch {
      failed.push(file);
    }
  }
  return failed;
}

// Local fixture CLI.
// Wrangler defaults to the local D1, so the target is always explicit.
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [command, ...target] = process.argv.slice(2);
  if (
    !["seed", "cleanup"].includes(command) ||
    !target.includes("--local") ||
    target.some((arg) => arg.startsWith("--remote"))
  ) {
    console.error(
      "usage: node scripts/e2e-fixtures.mjs <seed|cleanup> --local --config <file>",
    );
    process.exit(2);
  }
  if (command === "seed") {
    seedFixtures(target);
  } else {
    const failed = cleanupFixtures(target);
    if (failed.length > 0) {
      // The next seed removes these leftovers, but the failure stays visible.
      console.error(`e2e fixture cleanup failed: ${failed.join(", ")}`);
      process.exit(1);
    }
  }
}
