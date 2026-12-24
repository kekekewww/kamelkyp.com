import { describe, expect, it } from "vitest";
import { buildSecurityHeaders } from "../../app/lib/security/headers.server";

const common =
  "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self' 'nonce-N' https://challenges.cloudflare.com; ";

const expected = {
  public: `${common}frame-src https://www.youtube-nocookie.com https://www.instagram.com https://drive.google.com https://challenges.cloudflare.com; connect-src 'self' https://challenges.cloudflare.com; media-src 'self' https:; img-src 'self' https: data:; font-src 'self'; style-src 'self'`,
  studio: `${common}frame-src 'self' https://www.youtube-nocookie.com https://www.instagram.com https://drive.google.com; connect-src 'self' https://challenges.cloudflare.com; media-src 'self' https: blob:; img-src 'self' https: data: blob:; font-src 'self'; style-src 'self'`,
};

describe.each(["public", "studio"] as const)("%s CSP", (surface) => {
  it.each(["production", "preview"] as const)("is unchanged (%s)", (mode) => {
    const csp =
      buildSecurityHeaders({ nonce: "N", mode, surface }).get(
        "Content-Security-Policy",
      ) ?? "";
    expect(csp).toBe(expected[surface]);
    const script = csp.split("; ").find((d) => d.startsWith("script-src "));
    expect(script).toBe(
      "script-src 'self' 'nonce-N' https://challenges.cloudflare.com",
    );
    expect(script).not.toMatch(/unsafe-eval|wasm-unsafe-eval|blob:/);
    expect(csp).not.toContain("worker-src");
  });
});
