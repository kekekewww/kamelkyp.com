import { test } from "@playwright/test";
import { expectOwnerGate } from "./helpers/owner-gate";

// Publication and cleanup probes belong exclusively to the legacy local suite.
test("Studio mutations are refused without an owner identity", async ({
  request,
}) => {
  const upload = await request.put("/api/studio/media/x/content", {
    data: "not a file",
    headers: { "Content-Type": "application/octet-stream" },
    maxRedirects: 0,
  });
  await expectOwnerGate(upload, "upload");

  const price = await request.post("/studio/services/pricing/full_mix", {
    form: { intent: "publish-price-version", "baseTwd:number": "1" },
    maxRedirects: 0,
  });
  await expectOwnerGate(price);

  const terms = await request.post("/studio/services/terms/common/zh", {
    form: { intent: "publish-term-version", legalReviewConfirmed: "on" },
    maxRedirects: 0,
  });
  await expectOwnerGate(terms);

  const register = await request.post("/api/studio/media-register", {
    data: { url: "https://example.com/a.jpg" },
    maxRedirects: 0,
  });
  await expectOwnerGate(register, "media-register");

  const footer = await request.post("/studio/settings/footer", {
    form: { intent: "reorder", ids: "[]" },
    maxRedirects: 0,
  });
  await expectOwnerGate(footer);

  const status = await request.post("/studio/commissions/status", {
    form: { caseId: "x", status: "accepted" },
    maxRedirects: 0,
  });
  await expectOwnerGate(status, "commission status");

  const student = await request.post("/studio/commissions/student-discount", {
    form: { intent: "accept-student-price", caseId: "KAM-20261001-E2E0000003" },
    maxRedirects: 0,
  });
  await expectOwnerGate(student, "student discount");

  const cleanup = await request.post("/studio/commissions/cleanup", {
    form: {
      intent: "confirm-cleanup",
      caseId: "KAM-20261001-E2E0000004",
      googleRecordsDeleted: "on",
      gmailDeleted: "on",
      otherSensitiveCopiesDeleted: "on",
    },
    maxRedirects: 0,
  });
  await expectOwnerGate(cleanup, "commission cleanup");
});
