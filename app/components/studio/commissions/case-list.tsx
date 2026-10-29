/**
 * Cases, newest first: status and service filters (GET, legacy parameter
 * names), the rows, and cursor pagination. The filter form carries no
 * cursor, so changing a filter always returns to the newest page.
 */
import { useEffect, useRef, useState } from "react";
import { Form, Link } from "react-router";
import {
  CASE_STATUS_LABELS,
  CASE_STATUSES,
  type CaseStatus,
  type CommissionsModel,
  commissionQueryHref,
} from "../../../lib/cms/schemas/commission";
import { EmptyState, RowList, Select } from "../ui";
import { CASE_COLUMNS, CaseRow } from "./case-row";
import { serviceOptionLabel } from "./format";

const CASES_HEADING_ID = "commission-cases-heading";

const PHONE = "(max-width: 767px)";

function Filters({ data }: { data: CommissionsModel }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const { query } = data;
  const active = [query.status, query.service].filter(Boolean).length;
  // Controlled, so a navigation updates the same selects instead of
  // replacing them: the one in use keeps focus.
  const [status, setStatus] = useState(query.status ?? "");
  const [service, setService] = useState(query.service ?? "");
  useEffect(() => {
    setStatus(query.status ?? "");
  }, [query.status]);
  useEffect(() => {
    setService(query.service ?? "");
  }, [query.service]);

  // Open on wide screens; folded into a disclosure on phones.
  useEffect(() => {
    const details = ref.current;
    if (!details) return;
    const media = window.matchMedia(PHONE);
    const apply = () => {
      details.open = !media.matches;
    };
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, []);

  const submitOnChange =
    (set: (value: string) => void) =>
    (event: React.ChangeEvent<HTMLSelectElement>) => {
      set(event.currentTarget.value);
      event.currentTarget.form?.requestSubmit();
    };

  return (
    <details className="commissions-filters" ref={ref} open>
      <summary className="commissions-filters__toggle">
        {active ? `篩選 · ${active}` : "篩選"}
      </summary>
      <Form
        method="get"
        action="/studio/commissions"
        role="search"
        aria-label="篩選案件"
        className="commissions-filters__form"
        preventScrollReset
      >
        <Select
          name="status"
          label="狀態"
          placeholder="全部"
          value={status}
          options={CASE_STATUSES.map((option) => ({
            value: option,
            label: CASE_STATUS_LABELS[option],
          }))}
          onChange={submitOnChange(setStatus)}
        />
        <Select
          name="service"
          label="服務"
          placeholder="全部"
          value={service}
          options={data.services.map((option) => ({
            value: option.id,
            label: serviceOptionLabel(option),
          }))}
          onChange={submitOnChange(setService)}
        />
        <button
          type="submit"
          className="studio-btn studio-btn--ghost studio-btn--compact"
        >
          套用
        </button>
        {active ? (
          <Link className="studio-link" to="/studio/commissions">
            清除篩選
          </Link>
        ) : null}
      </Form>
    </details>
  );
}

export function CaseList({
  data,
  busyCaseIds,
  onStatus,
  headingRef,
}: {
  data: CommissionsModel;
  /** Cases whose status change is in flight or waiting. */
  busyCaseIds: ReadonlySet<string>;
  onStatus: (caseId: string, status: CaseStatus) => void;
  headingRef: React.Ref<HTMLHeadingElement>;
}) {
  const { query } = data;
  const filtered = Boolean(query.status || query.service);

  // An older page can be empty (its last cases were removed meanwhile):
  // newer cases exist, so neither "no commissions" nor "no matches".
  const empty = query.cursor ? (
    <EmptyState
      title="沒有更早的案件"
      body="前一頁之後已沒有更早的案件。請回到最新的案件。"
    />
  ) : filtered ? (
    <EmptyState
      title="沒有符合篩選條件的案件"
      body="請換個狀態或服務，或顯示所有案件。"
      action={
        <Link
          className="studio-btn studio-btn--secondary"
          to="/studio/commissions"
        >
          清除篩選
        </Link>
      }
    />
  ) : (
    <EmptyState
      title="還沒有委託"
      body="有人送出委託表單後，案件會顯示在這裡。"
    />
  );

  return (
    <section className="commissions-cases" aria-labelledby={CASES_HEADING_ID}>
      <h2
        className="commissions-heading"
        id={CASES_HEADING_ID}
        tabIndex={-1}
        ref={headingRef}
      >
        案件
      </h2>
      <Filters data={data} />
      {data.cursorRejected ? (
        <p className="commissions-notice" role="status">
          這個分頁連結已失效。目前顯示最新的案件。
        </p>
      ) : null}
      <RowList
        label="案件"
        rows={data.cases}
        empty={empty}
        head={
          <>
            <span>{CASE_COLUMNS.id}</span>
            <span>{CASE_COLUMNS.submitted}</span>
            <span>{CASE_COLUMNS.service}</span>
            <span>{CASE_COLUMNS.price}</span>
            <span>{CASE_COLUMNS.status}</span>
          </>
        }
        renderRow={(row) => (
          <CaseRow
            key={row.caseId}
            row={row}
            services={data.services}
            now={data.now}
            busy={busyCaseIds.has(row.caseId)}
            onStatus={onStatus}
          />
        )}
      />
      {query.cursor || data.nextCursor ? (
        <nav className="commissions-pages" aria-label="案件分頁">
          {query.cursor ? (
            <Link
              className="studio-btn studio-btn--secondary studio-btn--compact"
              to={commissionQueryHref({
                status: query.status,
                service: query.service,
              })}
            >
              最新的案件
            </Link>
          ) : null}
          {data.nextCursor ? (
            <Link
              className="studio-btn studio-btn--secondary studio-btn--compact"
              to={commissionQueryHref({ ...query, cursor: data.nextCursor })}
            >
              更早的案件
            </Link>
          ) : null}
        </nav>
      ) : null}
    </section>
  );
}
