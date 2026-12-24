import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { expect, it } from "vitest";
import { DeckPage } from "../../app/components/deck/page";
import type { DeckData } from "../../app/lib/deck/public.server";
import { SiteSchema } from "../../app/lib/deck/schema";

const song = {
  id: "demo-song",
  title: { zh: "合成曲", en: "Demo" },
  afterId: "demo-audio",
  comparison: "none",
};
it.each([
  ["empty", [], false],
  ["stopped", [{ ...song, playable: false }], false],
  ["title", [{ ...song, source: "title", afterId: null }], false],
  ["available", [song], true],
] as const)(
  "shows the machine only with playable audio: %s",
  (_, tracks, show) => {
    const data: DeckData = {
      lang: "zh",
      analysis: {},
      services: [],
      terms: null,
      privacy: null,
      fx: null,
      email: "demo@example.invalid",
      site: SiteSchema.parse({
        schema_version: 1,
        home: { tracks },
        software: {},
      }),
    };
    const Stub = createRoutesStub([
      { path: "*", Component: () => <DeckPage data={data} social={[]} /> },
    ]);
    const html = renderToStaticMarkup(<Stub initialEntries={["/zh"]} />);
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html.includes('id="machine"')).toBe(show);
    if (!show) expect(html).not.toContain('href="#machine"');
    if (tracks.length) expect(html).toContain("合成曲");
  },
);
