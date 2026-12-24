import { z } from "zod";
import { isServiceId, type ServiceId } from "../services/service-id";

const PriceInputSchema = z.object({
  baseTwd: z.number().int().positive(),
  perSongAfterFiveTwd: z.number().int().nonnegative(),
  studentDiscountBps: z.number().int().min(0).max(10000),
  rushBps: z.number().int().min(0).max(10000),
  consultationBps: z.number().int().min(0).max(10000),
  sourcePrepBps: z.number().int().min(0).max(10000),
  effectiveFrom: z.iso.datetime(),
});

type PublishAction = "publish" | "replace" | "cancel";

interface AdminPriceVersion {
  id: string;
  serviceId: ServiceId;
  baseTwd: number;
  perSongAfterFiveTwd: number;
  studentDiscountBps: number;
  rushBps: number;
  consultationBps: number;
  sourcePrepBps: number;
  effectiveFrom: string;
}

interface PriceVersionInput {
  serviceId: ServiceId;
  baseTwd: number;
  perSongAfterFiveTwd: number;
  studentDiscountBps: number;
  rushBps: number;
  consultationBps: number;
  sourcePrepBps: number;
  effectiveFrom: string;
  /** Publish time; breaks ties between versions at the same effective time. */
  publishedAt?: string;
  /** `replace` / `cancel` supersede a scheduled version at the same time. */
  action?: PublishAction;
  replacesVersionId?: string | null;
  /**
   * Concurrency token: insert only while the service has exactly this many
   * versions (checked inside the batch); otherwise nothing is inserted and
   * `price_history_changed` is thrown.
   */
  expectedVersionCount?: number;
}

export async function publishPriceVersion({
  db,
  ...input
}: PriceVersionInput & { db: D1Database }): Promise<AdminPriceVersion> {
  const [version] = await publishPriceVersions(db, [input]);
  if (!version) throw new Error("invalid_publish_action");
  return version;
}

/** Versions of different services, inserted together or not at all. */
export async function publishPriceVersions(
  db: D1Database,
  inputs: readonly PriceVersionInput[],
): Promise<AdminPriceVersion[]> {
  const versions = inputs.map((input) => {
    if (!isServiceId(input.serviceId)) throw new Error("invalid_service_id");
    const values = PriceInputSchema.parse(input);
    const action = input.action ?? "publish";
    const replacesVersionId = input.replacesVersionId ?? null;
    if ((action === "publish") !== (replacesVersionId === null)) {
      throw new Error("invalid_publish_action");
    }
    return {
      version: {
        id: crypto.randomUUID() as string,
        serviceId: input.serviceId,
        ...values,
      },
      publishedAt: input.publishedAt ?? new Date().toISOString(),
      action,
      replacesVersionId,
    };
  });
  const first = versions[0]?.version.id;
  if (!first) return [];
  const expected = JSON.stringify(
    Object.fromEntries(
      inputs.flatMap(({ serviceId, expectedVersionCount }) =>
        expectedVersionCount === undefined
          ? []
          : [[serviceId, expectedVersionCount]],
      ),
    ),
  );
  // One batch (a D1 transaction). The first insert checks every count, the
  // others follow it; publish metadata follows its version.
  const results = await db.batch(
    versions.flatMap(({ version, publishedAt, action, replacesVersionId }) => [
      db
        .prepare(
          "INSERT INTO price_versions (id, service_id, base_twd, per_song_after_five_twd, " +
            "student_discount_bps, rush_bps, consultation_bps, source_prep_bps, effective_from) " +
            "SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9 WHERE " +
            (version.id === first
              ? "NOT EXISTS (SELECT 1 FROM json_each(?10) e WHERE e.value <> " +
                "(SELECT COUNT(*) FROM price_versions v WHERE v.service_id = e.key))"
              : "EXISTS (SELECT 1 FROM price_versions WHERE id = ?10)"),
        )
        .bind(
          version.id,
          version.serviceId,
          version.baseTwd,
          version.perSongAfterFiveTwd,
          version.studentDiscountBps,
          version.rushBps,
          version.consultationBps,
          version.sourcePrepBps,
          version.effectiveFrom,
          version.id === first ? expected : first,
        ),
      db
        .prepare(
          "INSERT INTO price_version_publications " +
            "(version_id, published_at, action, replaces_version_id) " +
            "SELECT ?1, ?2, ?3, ?4 WHERE EXISTS (SELECT 1 FROM price_versions WHERE id = ?1)",
        )
        .bind(version.id, publishedAt, action, replacesVersionId),
    ]),
  );
  if (!results[0]?.meta.changes) throw new Error("price_history_changed");
  return versions.map(({ version }) => version);
}
