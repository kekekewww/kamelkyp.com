/**
 * Every address on the redesigned pages follows the confirmed one. Needs the
 * entry copy (footer, service page) and the award copy (software page).
 */
import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { expect, it } from "vitest";
import { DeckError } from "../../app/components/deck/error";
import { DeckPage } from "../../app/components/deck/page";
import type { DeckData } from "../../app/lib/deck/public.server";
import { SiteSchema } from "../../app/lib/deck/schema";

function render(path: string, hideContact = false) {
  const data = {
    lang: "zh",
    analysis: {},
    services: [
      {
        commissionServiceId: "vocal_mix",
        turnaround: "5–7 個工作日",
        price: { amount: 4000 },
        shortDescription: "",
        deliverables: [],
        requirements: [],
        process: [],
        faq: [],
        revisions: "",
      },
    ],
    terms: null,
    privacy: null,
    fx: null,
    email: "new@example.com",
    site: SiteSchema.parse({
      schema_version: 1,
      home: hideContact ? { sections: { contact: false } } : {},
      software: {},
    }),
  } as unknown as DeckData;
  const Stub = createRoutesStub([
    { path: "*", Component: () => <DeckPage data={data} social={[]} /> },
  ]);
  return renderToStaticMarkup(<Stub initialEntries={[`/zh${path}`]} />);
}

it.each([
  ["home", "", false],
  ["software", "/software", false],
  ["service", "/mixing/vocal", false],
  ["service without the contact section", "/mixing/vocal", true],
] as const)("uses one address on the %s page", (_name, path, hidden) => {
  const html = render(path, hidden);
  expect(html).toContain("mailto:new@example.com");
  expect(html).not.toContain("hi@kamelkyp.com");
  if (hidden) expect(html).toContain("mailto:new@example.com?subject=");
});

it("falls back to the default where no page data exists", () => {
  const Stub = createRoutesStub([
    { path: "*", Component: () => <DeckError lang="zh" status={404} /> },
  ]);
  expect(renderToStaticMarkup(<Stub initialEntries={["/zh/x"]} />)).toContain(
    "mailto:hi@kamelkyp.com",
  );
});
