import { describe, expect, it } from "vitest";
import { findBrandViolations } from "../../app/lib/cms/brand-guard.server";
import { MusicDraftSchema } from "../../app/lib/cms/schemas/music";
import { ProjectDraftSchema } from "../../app/lib/cms/schemas/project";
import { RecognitionDraftSchema } from "../../app/lib/cms/schemas/recognition";
import { ServiceDraftSchema } from "../../app/lib/cms/schemas/service";
import { WritingDraftSchema } from "../../app/lib/cms/schemas/writing";
import {
  type AssetSummary,
  hasBlockingIssues,
  structuralIssues,
  validateForPublish,
} from "../../app/lib/cms/validation";

const text = (zh: string, en = zh) => ({ zh, en });

function completeProject() {
  return ProjectDraftSchema.parse({
    slug: "signal-garden",
    year: 2026,
    primaryCategoryId: "term-a",
    categoryIds: ["term-a"],
    title: text("訊號花園", "Signal Garden"),
    shortDescription: text("摘要", "Summary"),
  });
}

function codes(issues: { code: string; field: string; locale?: string }[]) {
  return issues.map(
    (issue) =>
      `${issue.code}:${issue.field}${issue.locale ? `:${issue.locale}` : ""}`,
  );
}

describe("publish validation", () => {
  it("lists every missing required project field per locale", () => {
    const issues = validateForPublish("project", ProjectDraftSchema.parse({}), {
      todoContent: false,
    });
    expect(hasBlockingIssues(issues)).toBe(true);
    expect(codes(issues)).toEqual(
      expect.arrayContaining([
        "required_locale:title:zh",
        "required_locale:title:en",
        "required:slug",
        "required:year",
        "required:primaryCategoryId",
        "required_locale:shortDescription:zh",
      ]),
    );
  });

  it("accepts a complete project and warns about one-locale optional text", () => {
    const content = completeProject();
    content.story.reflection = text("心得", "");
    const issues = validateForPublish("project", content, {
      todoContent: false,
    });
    expect(hasBlockingIssues(issues)).toBe(false);
    expect(issues).toEqual([
      expect.objectContaining({
        code: "one_locale_only",
        field: "story.reflection",
        severity: "warning",
      }),
    ]);
  });

  it("blocks TODO_CONTENT rows, taken slugs, brand names and oversized snapshots", () => {
    const issues = validateForPublish("project", completeProject(), {
      todoContent: true,
      slugAvailable: false,
      brandViolations: [{ field: "title", locale: "en", term: "DeniedName" }],
      snapshotBytes: 1_600_000,
    });
    expect(codes(issues)).toEqual(
      expect.arrayContaining([
        "todo_content:todoContent",
        "slug_taken:slug",
        "brand_name:title:en",
        "snapshot_too_large:snapshot",
      ]),
    );
  });

  it("checks referenced assets for existence, kind and alt text", () => {
    const content = completeProject();
    content.coverImageId = "img-no-alt";
    content.coverVideoId = "img-as-video";
    content.gallery = [{ assetId: "gone", caption: text("", "") }];
    const assets = new Map<string, AssetSummary>([
      [
        "img-no-alt",
        {
          id: "img-no-alt",
          kind: "image",
          state: "ready",
          alt: text("圖", ""),
        },
      ],
      [
        "img-as-video",
        {
          id: "img-as-video",
          kind: "image",
          state: "ready",
          alt: text("圖", "Image"),
        },
      ],
    ]);
    const issues = validateForPublish("project", content, {
      todoContent: false,
      assets,
    });
    expect(codes(issues)).toEqual(
      expect.arrayContaining([
        "alt_required:coverImageId:en",
        "wrong_asset_kind:coverVideoId",
        "missing_asset:gallery.0.assetId",
      ]),
    );
  });

  it("applies the writing content-or-link rule by platform", () => {
    const base = {
      slug: "notes",
      date: "2026-09-01",
      title: text("筆記", "Notes"),
    };
    const internal = WritingDraftSchema.parse({
      ...base,
      platform: "internal",
    });
    expect(
      codes(validateForPublish("writing", internal, { todoContent: false })),
    ).toEqual(
      expect.arrayContaining([
        "required_locale:content:zh",
        "required_locale:content:en",
      ]),
    );

    const external = WritingDraftSchema.parse({
      ...base,
      platform: "threads",
      externalUrl: "http://threads.example/post",
    });
    expect(
      codes(validateForPublish("writing", external, { todoContent: false })),
    ).toContain("invalid_url:externalUrl");

    const other = WritingDraftSchema.parse({
      ...base,
      platform: "other",
      externalUrl: "https://example.com/post",
    });
    expect(
      codes(validateForPublish("writing", other, { todoContent: false })),
    ).toContain("required:platformLabel");

    const linkOut = WritingDraftSchema.parse({
      ...base,
      platform: "medium",
      externalUrl: "https://medium.com/@kamel/notes",
    });
    expect(
      hasBlockingIssues(
        validateForPublish("writing", linkOut, { todoContent: false }),
      ),
    ).toBe(false);
  });

  it("enforces service price modes and protects commission rows", () => {
    const base = {
      slug: "web",
      groupTermId: "term-group",
      name: text("網站", "Web"),
      description: text("說明", "Description"),
    };
    const fixed = ServiceDraftSchema.parse({ ...base, priceMode: "fixed" });
    expect(
      codes(validateForPublish("service", fixed, { todoContent: false })),
    ).toContain("price_required:priceAmount");

    const quote = ServiceDraftSchema.parse({
      ...base,
      priceMode: "custom_quote",
    });
    expect(
      hasBlockingIssues(
        validateForPublish("service", quote, { todoContent: false }),
      ),
    ).toBe(false);

    const commission = ServiceDraftSchema.parse({
      ...base,
      priceMode: "starting_from",
      priceAmount: 5000,
      currency: "TWD",
    });
    expect(
      codes(
        validateForPublish("service", commission, {
          todoContent: false,
          commissionLinked: true,
        }),
      ),
    ).toContain("price_forbidden:priceAmount");
  });

  it("requires a playable source for music and a showreel-capable one", () => {
    const track = MusicDraftSchema.parse({
      title: text("曲", "Track"),
      artist: text("Kamel"),
      spotifyUrl: "https://open.spotify.com/track/1",
    });
    expect(
      hasBlockingIssues(
        validateForPublish("music", track, { todoContent: false }),
      ),
    ).toBe(false);
    expect(
      codes(
        validateForPublish("music", track, {
          todoContent: false,
          isShowreel: true,
        }),
      ),
    ).toContain("required:audioPreviewId");
    const wrongHost = MusicDraftSchema.parse({
      title: text("曲", "Track"),
      artist: text("Kamel"),
      youtubeUrl: "https://example.com/watch?v=1",
    });
    expect(
      codes(validateForPublish("music", wrongHost, { todoContent: false })),
    ).toContain("invalid_url:youtubeUrl");
  });

  it("names credits as the public pages do: project 參與人員, music 製作人員", () => {
    const nameless = [{ role: text("攝影", "Photography"), name: " " }];
    const project = validateForPublish(
      "project",
      ProjectDraftSchema.parse({ credits: nameless }),
      { todoContent: false },
    );
    expect(
      project.find((issue) => issue.field === "credits.0.name")?.message,
    ).toBe("參與人員姓名為必填。");
    const music = validateForPublish(
      "music",
      MusicDraftSchema.parse({
        title: text("曲", "Track"),
        artist: text("Kamel"),
        spotifyUrl: "https://open.spotify.com/track/1",
        credits: nameless,
      }),
      { todoContent: false },
    );
    expect(
      music.find((issue) => issue.field === "credits.0.name")?.message,
    ).toBe("製作人員姓名為必填。");
  });

  it("words every issue in Chinese for the checklist", () => {
    const messages = (issues: { field: string; message: string }[]) =>
      Object.fromEntries(issues.map((issue) => [issue.field, issue.message]));
    const empty = validateForPublish("project", ProjectDraftSchema.parse({}), {
      todoContent: false,
    });
    expect(empty).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          field: "title",
          locale: "zh",
          message: "中文標題為必填。",
        }),
        expect.objectContaining({
          field: "title",
          locale: "en",
          message: "英文標題為必填。",
        }),
      ]),
    );
    expect(messages(empty)).toMatchObject({
      slug: "網址代稱為必填。",
      year: "年份為必填。",
      primaryCategoryId: "請選擇主要類別。",
    });

    const content = completeProject();
    content.slug = "Bad Slug";
    content.story.reflection = text("心得", "");
    content.coverImageId = "img-no-alt";
    content.coverVideoId = "img-as-video";
    content.gallery = [{ assetId: "gone", caption: text("", "") }];
    const issues = validateForPublish("project", content, {
      todoContent: true,
      slugAvailable: false,
      brandViolations: [{ field: "title", locale: "en", term: "DeniedName" }],
      snapshotBytes: 1_600_000,
      assets: new Map<string, AssetSummary>([
        [
          "img-no-alt",
          {
            id: "img-no-alt",
            kind: "image",
            state: "ready",
            alt: text("圖", ""),
          },
        ],
        [
          "img-as-video",
          {
            id: "img-as-video",
            kind: "image",
            state: "ready",
            alt: text("圖", "Image"),
          },
        ],
      ]),
    });
    const byCode = Object.fromEntries(
      issues.map((issue) => [issue.code, issue.message]),
    );
    expect(byCode).toMatchObject({
      todo_content:
        "這是預先填入的示範內容。請替換文字，再清除 TODO_CONTENT 標記。",
      slug_invalid: "網址代稱只能使用小寫英文字母、數字和連字號。",
      one_locale_only: "心得只有中文版本，不會顯示在英文頁面。",
      alt_required: "發布前請為這張圖片加上英文替代文字。",
      wrong_asset_kind: "請在這裡選擇影片或嵌入內容。",
      missing_asset: "這個媒體檔案已不存在。",
      slug_taken: "已有其他項目使用這個網址代稱。",
      brand_name: "公開文字只能使用 Kamel 品牌，請移除「DeniedName」。",
      snapshot_too_large: "這個項目太大，無法發布。請縮短文字或拆成多個項目。",
    });

    const track = MusicDraftSchema.parse({
      title: text("曲", "Track"),
      artist: text("Kamel"),
      youtubeUrl: "https://example.com/watch?v=1",
    });
    expect(
      messages(validateForPublish("music", track, { todoContent: false })),
    ).toMatchObject({
      youtubeUrl: "請使用 youtube.com 上的 https:// 連結。",
    });
    const silent = MusicDraftSchema.parse({
      title: text("曲", "Track"),
      artist: text("Kamel"),
    });
    expect(validateForPublish("music", silent, { todoContent: false })).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          field: "audioPreviewId",
          message:
            "請加入試聽音訊、完整音訊，或 Spotify、YouTube、SoundCloud 連結。",
        }),
      ]),
    );

    const fixed = ServiceDraftSchema.parse({
      slug: "web",
      groupTermId: "term-group",
      name: text("網站", "Web"),
      description: text("說明", ""),
      priceMode: "fixed",
    });
    expect(
      messages(validateForPublish("service", fixed, { todoContent: false })),
    ).toMatchObject({
      description: "英文說明為必填。",
      priceAmount: "請輸入價格。",
      currency: "請選擇幣別。",
    });
  });

  it("words structural save problems in Chinese", () => {
    expect(
      structuralIssues({
        issues: [
          { path: ["title", "en"], code: "too_big", message: "" },
          { path: ["slug"], code: "custom", message: "slug_invalid" },
          { path: ["year"], code: "invalid_type", message: "" },
        ],
      }).map((issue) => issue.message),
    ).toEqual([
      "這段文字太長。",
      "網址代稱只能使用小寫英文字母、數字和連字號。",
      "這個值無法儲存。",
    ]);
  });

  it("requires year, type and event for recognition", () => {
    const issues = validateForPublish(
      "recognition",
      RecognitionDraftSchema.parse({}),
      { todoContent: false },
    );
    expect(codes(issues)).toEqual(
      expect.arrayContaining([
        "required:year",
        "required:typeTermId",
        "required_locale:event:zh",
      ]),
    );
  });
});

describe("brand guard", () => {
  it("finds personal-name variants in any public text", () => {
    expect(
      findBrandViolations({
        title: { zh: "楊子賢的作品", en: "A work by Kevin Yang" },
        credits: [{ role: { zh: "", en: "" }, name: "kevin" }],
        tools: ["Kevinson Synth", "Yin-Yang"],
      }),
    ).toEqual([
      { field: "title", locale: "zh", term: "楊子賢" },
      { field: "title", locale: "en", term: "Kevin Yang" },
      { field: "credits.0.name", term: "Kevin" },
      { field: "tools.1", term: "Yang" },
    ]);
  });

  it("skips exempt fields", () => {
    expect(
      findBrandViolations(
        { contactEmail: "kevinyaungputra@gmail.com", brandName: "Kamel" },
        { exempt: ["contactEmail"] },
      ),
    ).toEqual([]);
  });
});
