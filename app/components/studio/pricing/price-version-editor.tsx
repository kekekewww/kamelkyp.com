/**
 * `/studio/services/pricing/:serviceId` (wp2 §4.3, §4.9): CURRENT PRICE,
 * NEW VERSION, CHECK and HISTORY.
 *
 * - The form prefills only from the active rule; fields the service's quote
 *   does not use are shown as text and copied by the server from the
 *   baseline rule. No placeholder ever shows a number.
 * - Publishing is always a deliberate click (no dialog: the Check section is
 *   the review step). Mod+S and Enter in a field submit nothing here, and
 *   leaving never publishes: the leave guard offers Stay or Discard only.
 * - HISTORY sits outside the price form; each "Cancel scheduled change" is
 *   its own small form, confirmed first while the price form has edits
 *   (the form resets after the cancel).
 */
import { useCallback, useEffect, useState } from "react";
import {
  type FetcherWithComponents,
  Link,
  useFetcher,
  useRevalidator,
} from "react-router";
import { LOCALE_NAME } from "../../../lib/cms/localized";
import type {
  PriceEditorData,
  StudioPriceVersion,
} from "../../../lib/cms/repositories/pricing.server";
import type { ValidationIssue } from "../../../lib/cms/types";
import {
  bpsToPercentLabel,
  percentInputToBps,
} from "../../../lib/pricing/percent";
import { ruleActiveAt } from "../../../lib/pricing/price-history";
import {
  formatPriceValue,
  formatTwd,
  isAmountField,
  PRICE_FIELD_LABELS,
  PRICE_UNCHANGED_NOW,
  PRICE_UNCHANGED_SCHEDULED,
  PRICE_VALUE_FIELDS,
  type PriceValues,
  priceChangeWarnings,
  priceInputName,
} from "../../../lib/pricing/sample-quotes";
import { studioDateTime } from "../../../lib/time/studio-display";
import { isoToTaipeiLocal, taipeiLocalToIso } from "../../../lib/time/taipei";
import {
  type ActionData,
  BackupBanner,
  errorFor,
  type FieldErrors,
  fieldErrors,
  LeaveGuard,
  useActionToasts,
} from "../settings/form-kit";
import { StudioPage } from "../shell/studio-page";
import {
  ConfirmDialog,
  EditorLayout,
  EditorSection,
  IntentButton,
  NumberInput,
  StudioForm,
  TextInput,
  useEditorForm,
  useStudioSession,
} from "../ui";
import { PriceHistoryTable } from "./price-history";
import { priceFigure, rateLine, serviceDisplayName } from "./pricing-index";
import { QuoteCheck } from "./quote-check";

const FORM_ID = "price-version-editor";
const SECTION_KEY = "studio:sections:price-version";

const SECTION_LABEL = {
  current: "目前價格",
  new: "新版本",
  check: "檢查",
  history: "歷史紀錄",
} as const;

type Prefill = { values: PriceValues; effectiveAt: string };

/** A prefill belongs to the history it was made from. */
type StoredPrefill = Prefill & { forKey: string };

type PriceActionData = ActionData & { versionId?: string };

function valuesOf(version: PriceValues): PriceValues {
  return {
    baseTwd: version.baseTwd,
    perSongAfterFiveTwd: version.perSongAfterFiveTwd,
    studentDiscountBps: version.studentDiscountBps,
    rushBps: version.rushBps,
    consultationBps: version.consultationBps,
    sourcePrepBps: version.sourcePrepBps,
  };
}

/** The editable values as typed; null while any of them is invalid. */
function readPosted(
  form: HTMLFormElement,
  editable: ReadonlyArray<keyof PriceValues>,
): Partial<PriceValues> | null {
  const data = new FormData(form);
  const posted: Partial<PriceValues> = {};
  for (const field of editable) {
    if (isAmountField(field)) {
      const raw = String(data.get(`${field}:number`) ?? "").trim();
      const value = /^\d{1,15}$/.test(raw) ? Number(raw) : Number.NaN;
      if (!Number.isSafeInteger(value) || (field === "baseTwd" && value < 1)) {
        return null;
      }
      posted[field] = value;
    } else {
      const bps = percentInputToBps(
        String(data.get(priceInputName(field)) ?? ""),
      );
      if (bps === null) return null;
      posted[field] = bps;
    }
  }
  return posted;
}

function pickEditable(
  values: PriceValues | null,
  editable: ReadonlyArray<keyof PriceValues>,
): Partial<PriceValues> | null {
  if (!values) return null;
  return Object.fromEntries(editable.map((field) => [field, values[field]]));
}

function same(a: PriceValues, b: PriceValues): boolean {
  return PRICE_VALUE_FIELDS.every((field) => a[field] === b[field]);
}

/**
 * Enter in a field would submit the form through its only submit button,
 * Publish. Publishing is always a deliberate click (R18), so it does not.
 */
function blockImplicitSubmit(event: React.KeyboardEvent<HTMLFormElement>) {
  if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
  if (event.target instanceof HTMLInputElement) event.preventDefault();
}

/** Latest publish time, else the active rule's time (backup freshness). */
// A scheduled version taking effect changes the form's defaults without a new
// publish, so the active version's effective time counts as a change too:
// otherwise the editor keeps the old clean baseline and reports the
// remounted form as unsaved.
function lastChange(data: PriceEditorData): string | null {
  let latest: string | null = data.service.active?.effectiveFrom ?? null;
  for (const version of data.history) {
    if (
      version.publishedAt &&
      (!latest || Date.parse(version.publishedAt) > Date.parse(latest))
    ) {
      latest = version.publishedAt;
    }
  }
  return latest;
}

function CurrentPrice({ data }: { data: PriceEditorData }) {
  const { service } = data;
  const active = service.active;
  return (
    <div className="studio-price-plate">
      <p className="studio-price-plate__label">生效中的價格</p>
      {active ? (
        <>
          <p className="studio-price-plate__figure">
            {priceFigure(service, active)}
          </p>
          <p className="studio-pricing-row__rates">
            {rateLine(service, active)}
          </p>
          <p className="studio-hint">
            {`${studioDateTime(active.effectiveFrom)}（台北時間）起生效 · 版本 `}
            <code>{active.id}</code>
          </p>
        </>
      ) : (
        <p className="studio-price-plate__figure studio-price-plate__figure--missing">
          沒有生效中的價格
        </p>
      )}
      {service.next ? (
        <p className="studio-hint">
          {`已排程：${priceFigure(service, service.next)}，${studioDateTime(service.next.effectiveFrom)}（台北時間）起生效。`}
        </p>
      ) : null}
    </div>
  );
}

function PriceForm({
  data,
  defaults,
  initialMode,
  initialEffectiveAt,
  prefilled,
  fetcher,
  editor,
  errors,
  onPrefill,
}: {
  data: PriceEditorData;
  defaults: PriceValues | null;
  initialMode: "now" | "scheduled";
  initialEffectiveAt: string;
  prefilled: boolean;
  fetcher: FetcherWithComponents<unknown>;
  editor: ReturnType<typeof useEditorForm>;
  errors: FieldErrors;
  onPrefill: (prefill: Prefill) => void;
}) {
  const { service, history, editable } = data;
  const name = serviceDisplayName(service);
  const [mode, setMode] = useState(initialMode);
  const [effectiveAt, setEffectiveAt] = useState(initialEffectiveAt);
  const [posted, setPosted] = useState(() => pickEditable(defaults, editable));
  const pending = fetcher.state !== "idle";

  const sync = useCallback(() => {
    const form = editor.formRef.current;
    if (!form) return;
    const data = new FormData(form);
    setMode(data.get("effectiveMode") === "scheduled" ? "scheduled" : "now");
    setEffectiveAt(String(data.get("effectiveAt") ?? ""));
    setPosted(readPosted(form, editable));
  }, [editor.formRef, editable]);

  const onChange = useCallback(() => {
    editor.onInput();
    sync();
  }, [editor, sync]);

  // A prefilled remount (Replace…, scheduled values, backup) is an edit.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per mount
  useEffect(() => {
    if (prefilled) onChange();
  }, []);

  const instant = mode === "scheduled" ? taipeiLocalToIso(effectiveAt) : null;
  const group = instant
    ? history.find(
        (version) =>
          version.state === "scheduled" &&
          Date.parse(version.effectiveFrom) === Date.parse(instant),
      )
    : undefined;
  const baselineVersion =
    mode === "now"
      ? service.active
      : instant
        ? ruleActiveAt(history, group?.effectiveFrom ?? instant, {
            before: true,
          })
        : service.active;
  const baseline = baselineVersion ? valuesOf(baselineVersion) : null;
  const next = posted && baseline ? { ...baseline, ...posted } : null;

  const warnings: string[] = [];
  if (next && baseline) {
    if (same(next, baseline)) {
      warnings.push(
        mode === "now" ? PRICE_UNCHANGED_NOW : PRICE_UNCHANGED_SCHEDULED,
      );
    }
    for (const warning of priceChangeWarnings(baseline, next, editable)) {
      warnings.push(warning.message);
    }
    for (const field of ["baseTwd", "perSongAfterFiveTwd"] as const) {
      if (!editable.includes(field) || baseline[field] === next[field])
        continue;
      for (const mention of data.termMentions) {
        if (!mention.amounts.includes(baseline[field])) continue;
        warnings.push(
          `「${name}」已發布的${LOCALE_NAME[mention.locale]}條款（v${mention.versionNumber}）提到 ${formatTwd(baseline[field])}。請到「條款」更新。`,
        );
      }
    }
  }
  if (mode === "now" && service.next) {
    warnings.push(
      `已排程的變更（${priceFigure(service, service.next)}，${studioDateTime(service.next.effectiveFrom)} 起）在這次發布後仍會生效。`,
    );
  }
  if (mode === "scheduled" && instant) {
    // History is newest first: the earliest later change is the last one.
    const later = history
      .filter(
        (version) =>
          version.state === "scheduled" &&
          Date.parse(version.effectiveFrom) > Date.parse(instant),
      )
      .at(-1);
    if (later) {
      warnings.push(
        `已排程的變更（${priceFigure(service, later)}，${studioDateTime(later.effectiveFrom)} 起）在這次變更之後仍會生效。`,
      );
    }
  }

  const laterBaseline =
    mode === "scheduled" &&
    baselineVersion &&
    service.active &&
    baselineVersion.id !== service.active.id
      ? baselineVersion
      : null;
  const notes = (
    <>
      {group ? (
        <p className="studio-hint">
          {`這會替換排程於 ${studioDateTime(group.effectiveFrom)} 的變更。`}
        </p>
      ) : null}
      {laterBaseline ? (
        <p className="studio-hint">
          {`在這個時間之前還有一項已排程的變更；檢查會與排程於 ${studioDateTime(laterBaseline.effectiveFrom)} 的數值比較。`}{" "}
          <button
            type="button"
            className="studio-btn studio-btn--ghost studio-btn--compact"
            onClick={() =>
              onPrefill({ values: valuesOf(laterBaseline), effectiveAt })
            }
          >
            {`使用排程於 ${studioDateTime(laterBaseline.effectiveFrom)} 的數值`}
          </button>
        </p>
      ) : null}
    </>
  );

  const carried = PRICE_VALUE_FIELDS.filter(
    (field) => !editable.includes(field),
  );
  const carriedFrom =
    baseline ?? (service.active ? valuesOf(service.active) : null);
  const summary = (() => {
    if (!baseline || !next) return null;
    const base =
      baseline.baseTwd === next.baseTwd
        ? `${PRICE_FIELD_LABELS.baseTwd} ${formatTwd(next.baseTwd)}（不變）`
        : `${PRICE_FIELD_LABELS.baseTwd} ${formatTwd(baseline.baseTwd)} → ${formatTwd(next.baseTwd)}`;
    const when =
      mode === "now"
        ? "立即生效"
        : instant
          ? `${studioDateTime(instant)}（台北時間）生效`
          : "請選擇時間";
    return `${base} · ${when}`;
  })();
  const submitLabel =
    mode === "now"
      ? "立即發布"
      : instant
        ? `排程於 ${studioDateTime(instant)}`
        : "排程";

  return (
    <StudioForm
      id={FORM_ID}
      fetcher={fetcher}
      ref={editor.formRef}
      onInput={onChange}
      onChange={onChange}
      onKeyDown={blockImplicitSubmit}
      className="studio-price-form"
      aria-label={`新價格版本：${name}`}
    >
      <input
        type="hidden"
        name="basedOnVersionId"
        value={service.active?.id ?? ""}
      />
      <input
        type="hidden"
        name="expectedVersionCount"
        value={String(data.versionCount)}
      />
      <EditorSection
        id="current"
        label={SECTION_LABEL.current}
        defaultOpen
        storageKey={SECTION_KEY}
      >
        <CurrentPrice data={data} />
      </EditorSection>

      <EditorSection
        id="new"
        label={SECTION_LABEL.new}
        defaultOpen
        storageKey={SECTION_KEY}
      >
        {errorFor(errors, "values") ? (
          <p className="studio-field__error" role="alert">
            {errorFor(errors, "values")}
          </p>
        ) : null}
        <div className="studio-price-form__values">
          {editable.map((field) =>
            isAmountField(field) ? (
              <NumberInput
                key={field}
                name={field}
                label={`${PRICE_FIELD_LABELS[field]}（NT$）`}
                min={field === "baseTwd" ? 1 : 0}
                step={1}
                defaultValue={defaults ? defaults[field] : null}
                error={errorFor(errors, field)}
              />
            ) : (
              <TextInput
                key={field}
                name={priceInputName(field)}
                label={`${PRICE_FIELD_LABELS[field]}（%）`}
                type="number"
                step="0.01"
                min="0"
                max="100"
                inputMode="decimal"
                defaultValue={
                  defaults ? bpsToPercentLabel(defaults[field]) : ""
                }
                error={errorFor(errors, priceInputName(field))}
              />
            ),
          )}
        </div>
        {carried.length > 0 && carriedFrom ? (
          <dl className="studio-price-form__carried">
            <dt>這項服務不使用，沿用原值：</dt>
            {carried.map((field) => (
              <dd key={field}>
                {PRICE_FIELD_LABELS[field]}{" "}
                {formatPriceValue(field, carriedFrom[field])}
              </dd>
            ))}
          </dl>
        ) : null}
        <fieldset className="studio-price-form__effective">
          <legend className="studio-field__label">生效時間</legend>
          <label className="studio-price-form__mode">
            <input
              type="radio"
              name="effectiveMode"
              value="now"
              defaultChecked={initialMode === "now"}
            />
            立即
          </label>
          <label className="studio-price-form__mode">
            <input
              type="radio"
              name="effectiveMode"
              value="scheduled"
              defaultChecked={initialMode === "scheduled"}
            />
            指定時間
          </label>
          <div hidden={mode !== "scheduled"}>
            <TextInput
              name="effectiveAt"
              label="日期與時間（台北時間，UTC+8）"
              type="datetime-local"
              defaultValue={initialEffectiveAt}
              hint="至少要在 5 分鐘之後。價格不會回溯生效。"
              error={errorFor(errors, "effectiveAt")}
            />
          </div>
        </fieldset>
      </EditorSection>

      <EditorSection
        id="check"
        label={SECTION_LABEL.check}
        defaultOpen
        storageKey={SECTION_KEY}
      >
        <QuoteCheck
          serviceId={service.serviceId}
          baseline={baseline}
          next={next}
          warnings={warnings}
          notes={notes}
        />
      </EditorSection>

      <div className="studio-kit-footer studio-price-form__footer">
        {summary ? (
          <p className="studio-price-form__summary">{summary}</p>
        ) : null}
        <IntentButton
          intent="publish-price-version"
          variant="primary"
          compact
          pending={pending}
          pendingLabel="發布中…"
        >
          {submitLabel}
        </IntentButton>
      </div>
      <div className="studio-price-form__notes">
        <p className="studio-hint">
          新的委託從生效時間起使用這個版本報價。已送出的案件會保留鎖定的價格。已經開啟表單的訪客，在重新載入頁面前仍會看到舊的金額，並以送出當下生效的價格計費。把變更排在離峰時段可以避免這種情況。
        </p>
        <p className="studio-hint">
          請到「
          <Link className="studio-link" to="/studio/services/terms">
            條款
          </Link>
          」檢查與價格相關的文字。
        </p>
      </div>
    </StudioForm>
  );
}

export function PriceVersionEditor({ data }: { data: PriceEditorData }) {
  const { service, history, versionCount } = data;
  const name = serviceDisplayName(service);
  const fetcher = useFetcher<PriceActionData>();
  const cancelFetcher = useFetcher<ActionData>();
  const revalidator = useRevalidator();
  const { csrfToken } = useStudioSession();
  const editor = useEditorForm({
    type: "price-version",
    id: service.serviceId,
    updatedAt: lastChange(data),
    fetcher: fetcher as FetcherWithComponents<unknown>,
    saveIntent: null,
  });
  useActionToasts(fetcher as FetcherWithComponents<unknown>);
  useActionToasts(cancelFetcher as FetcherWithComponents<unknown>);

  const [stored, setStored] = useState<StoredPrefill | null>(null);
  const [prefillCount, setPrefillCount] = useState(0);
  const [confirmPrefill, setConfirmPrefill] = useState<Prefill | null>(null);
  const [confirmCancel, setConfirmCancel] = useState<StudioPriceVersion | null>(
    null,
  );
  // 409 results whose "Reload" was clicked (fetcher data outlives a reload).
  const [dismissed, setDismissed] = useState<ReadonlySet<unknown>>(
    () => new Set(),
  );
  // The form remounts (and resets) whenever the history changes.
  const baseKey = `${service.active?.id ?? "none"}:${service.next?.id ?? "none"}:${versionCount}`;
  // A publish or cancel changes the history: an older prefill no longer applies.
  const prefill = stored?.forKey === baseKey ? stored : null;

  const applyPrefill = useCallback(
    (next: Prefill) => {
      setStored({ ...next, forKey: baseKey });
      setPrefillCount((count) => count + 1);
    },
    [baseKey],
  );
  const requestPrefill = useCallback(
    (next: Prefill) => {
      if (editor.dirty) setConfirmPrefill(next);
      else applyPrefill(next);
    },
    [editor.dirty, applyPrefill],
  );

  const result = fetcher.state === "idle" ? fetcher.data : null;
  const cancelResult =
    cancelFetcher.state === "idle" ? cancelFetcher.data : null;
  const errors = fieldErrors(
    result && result.ok === false ? (result.issues as ValidationIssue[]) : [],
  );
  // A publish or a cancel answered 409: the history changed since loading.
  const staleResult = [result, cancelResult].find(
    (item) =>
      item?.ok === false &&
      item.code === "stale_revision" &&
      !dismissed.has(item),
  );
  const stale = staleResult?.message ?? null;
  const reload = () => {
    setDismissed(
      (previous) =>
        new Set([...previous, result, cancelResult].filter(Boolean)),
    );
    revalidator.revalidate();
  };

  /** The cancel form's own submission, after the owner confirmed it. */
  const submitCancel = (version: StudioPriceVersion) => {
    const formData = new FormData();
    formData.set("csrfToken", csrfToken);
    formData.set("intent", "cancel-scheduled");
    formData.set("versionId", version.id);
    formData.set("expectedVersionCount", String(versionCount));
    cancelFetcher.submit(formData, { method: "post" });
  };

  const defaults =
    prefill?.values ?? (service.active ? valuesOf(service.active) : null);

  return (
    <StudioPage
      title={`${name} · 價格`}
      breadcrumb={<Link to="/studio/services/pricing">價格</Link>}
      actions={
        <a
          className="studio-btn studio-btn--ghost studio-btn--compact"
          href={`/zh${service.livePath}`}
          target="_blank"
          rel="noopener"
        >
          查看正式網站
        </a>
      }
    >
      {stale ? (
        <div className="studio-kit-error" role="alert">
          {stale}{" "}
          <button
            type="button"
            className="studio-btn studio-btn--secondary studio-btn--compact"
            onClick={reload}
          >
            重新載入
          </button>
        </div>
      ) : null}
      {editor.backup ? (
        <BackupBanner
          savedAt={editor.backup.savedAt}
          onRestore={() => {
            editor.restoreBackup();
          }}
          onDiscard={editor.discardBackup}
        />
      ) : null}
      <EditorLayout
        sections={[
          { id: "current", label: SECTION_LABEL.current },
          {
            id: "new",
            label: SECTION_LABEL.new,
            issues: errors.size || undefined,
          },
          { id: "check", label: SECTION_LABEL.check },
          { id: "history", label: SECTION_LABEL.history },
        ]}
      >
        <PriceForm
          key={`${baseKey}:${prefillCount}`}
          data={data}
          defaults={defaults}
          initialMode={prefill ? "scheduled" : "now"}
          initialEffectiveAt={prefill?.effectiveAt ?? ""}
          prefilled={prefill !== null}
          fetcher={fetcher as FetcherWithComponents<unknown>}
          editor={editor}
          errors={errors}
          onPrefill={requestPrefill}
        />
        <EditorSection
          id="history"
          label={SECTION_LABEL.history}
          defaultOpen
          storageKey={SECTION_KEY}
        >
          <PriceHistoryTable
            name={name}
            history={history}
            versionCount={versionCount}
            cancelFetcher={cancelFetcher as FetcherWithComponents<unknown>}
            onCancelClick={(event, version) => {
              // A cancel resets the price form: confirm while it has edits.
              if (!editor.dirty) return;
              event.preventDefault();
              setConfirmCancel(version);
            }}
            onReplace={(version: StudioPriceVersion) =>
              requestPrefill({
                values: valuesOf(version),
                effectiveAt: isoToTaipeiLocal(version.effectiveFrom),
              })
            }
          />
        </EditorSection>
      </EditorLayout>
      <ConfirmDialog
        open={confirmPrefill !== null}
        title="要替換編輯器的內容嗎？"
        onClose={() => setConfirmPrefill(null)}
        actions={
          <>
            <button
              type="button"
              className="studio-btn studio-btn--ghost studio-btn--compact"
              onClick={() => setConfirmPrefill(null)}
            >
              繼續編輯
            </button>
            <button
              type="button"
              className="studio-btn studio-btn--danger studio-btn--compact"
              onClick={() => {
                if (confirmPrefill) applyPrefill(confirmPrefill);
                setConfirmPrefill(null);
              }}
            >
              替換
            </button>
          </>
        }
      >
        <p>尚未儲存的編輯會遺失。</p>
      </ConfirmDialog>
      <ConfirmDialog
        open={confirmCancel !== null}
        title="要取消已排程的變更嗎？"
        tone="danger"
        onClose={() => setConfirmCancel(null)}
        actions={
          <>
            <button
              type="button"
              className="studio-btn studio-btn--ghost studio-btn--compact"
              onClick={() => setConfirmCancel(null)}
            >
              繼續編輯
            </button>
            <button
              type="button"
              className="studio-btn studio-btn--danger studio-btn--compact"
              onClick={() => {
                if (confirmCancel) submitCancel(confirmCancel);
                setConfirmCancel(null);
              }}
            >
              取消這項變更
            </button>
          </>
        }
      >
        <p>
          {confirmCancel
            ? `${studioDateTime(confirmCancel.effectiveFrom)} 的變更將不會生效。`
            : null}
          {`「${SECTION_LABEL.new}」中尚未儲存的數值會遺失。`}
        </p>
      </ConfirmDialog>
      <LeaveGuard blocker={editor.blocker} />
    </StudioPage>
  );
}
