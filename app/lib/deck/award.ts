import type { Site } from "./schema";

/** Whether this library picture is the small picture of an award. */
export const awardCover = (site: Site, id: string) =>
  site.software.recognitions.some(
    (r) => r.kind === "award" && r.coverId === id,
  );
