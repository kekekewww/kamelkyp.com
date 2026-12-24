// Run after the build: the AAC encoder is served from public asset paths, so its
// licence texts have to be served with it.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export const NOTICE = "third-party-licenses.txt";
const REQUIRED = [
  "mediabunny 1.66.8",
  "@mediabunny/aac-encoder 1.66.8",
  "FFmpeg",
  "Mozilla Public License Version 2.0",
  "GNU LESSER GENERAL PUBLIC LICENSE",
  "https://github.com/Vanilagy/mediabunny/",
  "https://github.com/FFmpeg/FFmpeg/",
];

/** What is wrong with a built client folder; empty when nothing is. */
export function missingNotices(client) {
  const assets = join(client, "assets");
  const ships = readdirSync(assets).some(
    (name) =>
      name.endsWith(".js") &&
      (name.startsWith("mediabunny-aac-encoder") ||
        readFileSync(join(assets, name), "utf8").includes(
          "@mediabunny/aac-encoder:workerUrl",
        )),
  );
  if (!ships) return [];
  const file = join(client, NOTICE);
  if (!existsSync(file)) return [`${NOTICE} is missing`];
  const text = readFileSync(file, "utf8");
  return REQUIRED.filter((part) => !text.includes(part)).map(
    (part) => `${NOTICE} does not mention "${part}"`,
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const problems = missingNotices("build/client");
  if (problems.length) {
    console.error(
      `The build ships the AAC encoder without its licences:\n- ${problems.join("\n- ")}`,
    );
    process.exit(1);
  }
}
