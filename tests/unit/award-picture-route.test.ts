import { expect, it, vi } from "vitest";
import { loader } from "../../app/routes/api/deck-picture";

vi.mock("../../app/lib/cloudflare/context", () => ({ cloudflareContext: {} }));
vi.mock("../../app/lib/deck/gate.server", () => ({ deckEnabled: () => true }));
vi.mock("../../app/lib/deck/store.server", () => ({
  readPublished: () => ({
    home: { videos: [{ coverId: "video" }] },
    software: {
      projects: [{ screenIds: ["project"] }],
      recognitions: [
        { kind: "award", coverId: "prize" },
        { kind: "press", coverId: "other" },
      ],
    },
  }),
}));
vi.mock("../../app/lib/deck/picture.server", () => ({
  sendPicture: (_env: unknown, id: string) => new Response(id),
}));

it.each(["video", "project", "prize"])("serves %s", async (id) => {
  expect(await (await request(id)).text()).toBe(id);
});
it.each(["other", "draft", ""])("rejects %s", async (id) => {
  expect((await request(id)).status).toBe(404);
});
function request(id: string) {
  return loader({
    params: { id },
    context: { get: () => ({ env: { MEDIA: {}, DB: {} } }) },
  } as unknown as Parameters<typeof loader>[0]);
}
