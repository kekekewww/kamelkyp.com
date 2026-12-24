import { expect, it } from "vitest";
import {
  gmailLink,
  serviceChoices,
} from "../../app/components/deck/contact-message";
import { destination, previewDeck } from "../../app/lib/deck/gate.server";
import { createTestEnv } from "../helpers/test-env";

it("allows the preview override only on configured PR or loopback origins", () => {
  for (const APP_ORIGIN of [
    "https://kamelkyp.com",
    "https://kamelkyp-com-pr-1.example.workers.dev.invalid",
    "https://example.com",
    "http://localhost.example.com:8787",
  ]) {
    expect(previewDeck(createTestEnv({ APP_ORIGIN, DECK_PREVIEW: "on" }))).toBe(
      false,
    );
  }
  for (const APP_ORIGIN of [
    "http://127.0.0.1:8787",
    "https://kamelkyp-com-pr-1.example.workers.dev",
  ]) {
    expect(previewDeck(createTestEnv({ APP_ORIGIN }))).toBe(false);
    expect(previewDeck(createTestEnv({ APP_ORIGIN, DECK_PREVIEW: "on" }))).toBe(
      true,
    );
  }
});

it("redirects legacy listings and preserves both languages and links to individual pages", () => {
  for (const lang of ["en", "zh"]) {
    const base = "/" + lang;
    for (const [path, target] of [
      ["/works/example", "#works"],
      ["/services/software", "/software"],
      ["/writing/example", ""],
      ["/other", ""],
      ["/about", ""],
      ["/services", "#services"],
      ["/song-transition", "#services"],
      ["/mixing", "#services"],
      ["/commission/mixing", "#contact"],
      ["/commission", "#contact"],
    ])
      expect(destination(base + path)).toBe(base + target);
    for (const path of [
      "/software",
      "/terms",
      "/privacy",
      "/mixing/full",
      "/mixing/vocal",
      "/song-transition/simple",
      "/song-transition/edit",
      "/commission/mixing/full",
      "/unknown",
    ])
      expect(destination(base + path)).toBeNull();
  }
  expect(destination("/studio")).toBeNull();
});

it("selects the appropriate email fields and keeps long messages out of Gmail URLs", () => {
  expect(serviceChoices).toEqual({
    vocal_mix: ["mix", "scope", "vocal"],
    full_mix: ["mix", "scope", "full"],
    simple_transition: ["transition", "way", "simple"],
    edit_transition: ["transition", "way", "edit"],
  });
  const body = "Test & + # ?\n測試";
  const draft = gmailLink("Test", body);
  const url = new URL(draft.href);
  expect(url.origin).toBe("https://mail.google.com");
  expect(url.searchParams.get("to")).toBe("hi@kamelkyp.com");
  expect(url.searchParams.get("body")).toBe(body);
  expect(draft.copyBody).toBe(false);
  const large = gmailLink("Test", body.repeat(800));
  expect(large.copyBody).toBe(true);
  expect(new URL(large.href).searchParams.has("body")).toBe(false);
  expect(new URL(large.href).searchParams.get("su")).toBe("Test");
});
