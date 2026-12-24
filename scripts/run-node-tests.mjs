import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";

const files = readdirSync("tests")
  .filter((name) => name.endsWith(".test.mjs"))
  .sort()
  .map((name) => `tests/${name}`);
if (!files.length) throw new Error("No Node test files found");
const run = spawnSync(
  process.execPath,
  ["--test", "--test-concurrency=1", "--test-timeout=8000", ...files],
  { stdio: "inherit", timeout: 60000, killSignal: "SIGKILL" },
);
if (run.error) throw run.error;
process.exitCode = run.status ?? 1;
