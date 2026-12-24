import { expect, test } from "@playwright/test";
import { expectOwnerGate } from "./helpers/owner-gate";

test("HTML responses use one nonce and the strict approved CSP", async ({
  request,
}) => {
  const first = await request.get("/en");
  const second = await request.get("/en");
  const firstCsp = first.headers()["content-security-policy"] ?? "";
  const secondCsp = second.headers()["content-security-policy"] ?? "";
  const firstNonce = firstCsp.match(/'nonce-([^']+)'/)?.[1];
  const secondNonce = secondCsp.match(/'nonce-([^']+)'/)?.[1];

  expect(first.status()).toBe(200);
  expect(firstNonce).toBeTruthy();
  expect(secondNonce).toBeTruthy();
  expect(firstNonce).not.toBe(secondNonce);
  expect(await first.text()).toContain(`nonce="${firstNonce}"`);
  expect(firstCsp).toContain("frame-ancestors 'none'");
  expect(
    firstCsp
      .match(/frame-src ([^;]+)/)?.[1]
      .split(" ")
      .sort(),
  ).toEqual(
    "https://www.youtube-nocookie.com https://drive.google.com https://www.instagram.com https://challenges.cloudflare.com"
      .split(" ")
      .sort(),
  );
  expect(firstCsp).not.toMatch(/unsafe-inline|unsafe-eval/);
});

test("private workflows and failures are never cached", async ({ request }) => {
  const commission = await request.get("/en/commission/mixing/full");
  const admin = await request.get("/admin", { maxRedirects: 0 });
  const missing = await request.get("/en/not-a-real-page");

  expect(commission.headers()["cache-control"]).toContain("no-store");
  await expectOwnerGate(admin);
  expect(missing.headers()["cache-control"]).toContain("no-store");
  expect(missing.status()).toBe(404);
});
