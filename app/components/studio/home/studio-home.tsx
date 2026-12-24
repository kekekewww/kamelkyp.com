/**
 * Studio home (brief §26–27, admin-architecture §4.2): quick actions, then
 * a ledger of what needs attention (the one loud element), recent changes,
 * the content counts, the homepage as curated now and the commission queue.
 * Ruled lists and one table; no charts, no analytics, no card grid.
 */
import { Link } from "react-router";
import type {
  AttentionItem,
  StudioHomeModel,
} from "../../../lib/cms/repositories/studio-home.server";
import { CASE_STATUS_LABELS } from "../../../lib/cms/schemas/commission";
import { studioRelative } from "../../../lib/time/studio-display";
import { SECTION_INFO } from "../homepage/sections-fields";
import { StudioPage } from "../shell/studio-page";
import { StatusBadge } from "../ui";

const QUICK_ACTIONS: ReadonlyArray<{
  label: string;
  to: string;
  external?: boolean;
  group: "create" | "site";
}> = [
  { label: "新增作品", to: "/studio/projects/new", group: "create" },
  { label: "新增音樂", to: "/studio/music/new", group: "create" },
  { label: "新增獲獎與肯定", to: "/studio/recognition/new", group: "create" },
  { label: "新增文章", to: "/studio/writing/new", group: "create" },
  { label: "上傳媒體", to: "/studio/media", group: "site" },
  { label: "編輯主頁", to: "/studio/homepage", group: "site" },
  {
    label: "預覽網站",
    to: "/studio/preview/home?drafts=1",
    external: true,
    group: "site",
  },
];

const SEVERITY_WORD: Record<AttentionItem["severity"], string> = {
  high: "高",
  medium: "中",
  low: "低",
};

const KIND_WORD: Record<StudioHomeModel["recent"][number]["kind"], string> = {
  project: "作品",
  music: "音樂",
  recognition: "獲獎與肯定",
  writing: "文章",
  service: "服務",
  settings: "設定",
  social: "社群連結",
};

function QuickActions() {
  return (
    <nav className="studio-home__actions" aria-label="快速操作">
      {(["create", "site"] as const).map((group) => (
        <ul className="studio-home__action-group" key={group}>
          {QUICK_ACTIONS.filter((action) => action.group === group).map(
            (action) => (
              <li key={action.to}>
                {action.external ? (
                  <a
                    className="studio-btn studio-btn--secondary studio-btn--compact"
                    href={action.to}
                    target="_blank"
                    rel="noopener"
                    aria-label={`${action.label}（在新分頁開啟）`}
                  >
                    {action.label}
                  </a>
                ) : (
                  <Link
                    className="studio-btn studio-btn--secondary studio-btn--compact"
                    to={action.to}
                  >
                    {action.label}
                  </Link>
                )}
              </li>
            ),
          )}
        </ul>
      ))}
    </nav>
  );
}

function Attention({ items }: { items: AttentionItem[] }) {
  return (
    <section className="studio-home__block" aria-labelledby="home-attention">
      <h2 className="studio-home__heading" id="home-attention">
        待處理
        <span className="studio-home__count">{items.length}</span>
      </h2>
      {items.length === 0 ? (
        <p className="studio-home__calm">
          目前沒有待處理的事項。上線的內容都已完整並審閱過。
        </p>
      ) : (
        <ol className="studio-attention">
          {items.map((item) => (
            <li
              className="studio-attention__row"
              data-severity={item.severity}
              key={item.key}
            >
              <span className="studio-attention__severity">
                <span className="studio-attention__marker" aria-hidden="true" />
                {SEVERITY_WORD[item.severity]}
              </span>
              <span className="studio-attention__text">
                <span className="studio-attention__title">{item.title}</span>
                {item.detail ? (
                  <span className="studio-attention__detail">
                    {item.detail}
                  </span>
                ) : null}
              </span>
              <Link className="studio-attention__action" to={item.href}>
                {item.action}
              </Link>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function Recent({
  items,
  now,
}: {
  items: StudioHomeModel["recent"];
  now: string;
}) {
  return (
    <section className="studio-home__block" aria-labelledby="home-recent">
      <h2 className="studio-home__heading" id="home-recent">
        最近的變更
      </h2>
      {items.length === 0 ? (
        <p className="studio-home__calm">還沒有任何編輯。</p>
      ) : (
        <ol className="studio-recent">
          {items.map((item) => (
            <li className="studio-recent__row" key={`${item.kind}:${item.id}`}>
              <span className="studio-recent__kind">
                {KIND_WORD[item.kind]}
              </span>
              <Link className="studio-recent__title" to={item.href}>
                {item.label}
              </Link>
              <span className="studio-recent__status">
                {item.status ? <StatusBadge status={item.status} /> : null}
              </span>
              <time className="studio-recent__time" dateTime={item.updatedAt}>
                {studioRelative(item.updatedAt, now)}
              </time>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function CountCell({ value, href }: { value: number; href: string }) {
  return (
    <td className="studio-counts__cell">
      {value > 0 ? (
        <Link className="studio-counts__link" to={href}>
          {value}
        </Link>
      ) : (
        <span className="studio-counts__zero">0</span>
      )}
    </td>
  );
}

function Counts({ rows }: { rows: StudioHomeModel["counts"] }) {
  return (
    <section className="studio-home__block" aria-labelledby="home-content">
      <h2 className="studio-home__heading" id="home-content">
        內容
      </h2>
      <table className="studio-counts">
        <thead>
          <tr>
            <th scope="col">類型</th>
            <th scope="col">已發布</th>
            <th scope="col">草稿</th>
            <th scope="col">已封存</th>
            <th scope="col">示範內容</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.type}>
              <th scope="row">
                <Link className="studio-counts__type" to={row.href}>
                  {row.label}
                </Link>
              </th>
              <CountCell
                value={row.published}
                href={`${row.href}?status=published`}
              />
              <CountCell value={row.draft} href={`${row.href}?status=draft`} />
              <CountCell
                value={row.archived}
                href={`${row.href}?status=archived`}
              />
              <CountCell value={row.todo} href={`${row.href}?status=draft`} />
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Homepage({ summary }: { summary: StudioHomeModel["homepage"] }) {
  const counts = summary.featuredCounts;
  return (
    <section className="studio-home__block" aria-labelledby="home-homepage">
      <h2 className="studio-home__heading" id="home-homepage">
        主頁
      </h2>
      <dl className="studio-home__facts">
        <div className="studio-home__fact">
          <dt>Showreel</dt>
          <dd>
            {summary.showreel ? (
              <>
                <Link to={`/studio/music/${summary.showreel.id}`}>
                  {summary.showreel.label}
                </Link>{" "}
                <StatusBadge status={summary.showreel.status} />
              </>
            ) : (
              <span className="studio-home__none">尚未選擇</span>
            )}
          </dd>
        </div>
        <div className="studio-home__fact">
          <dt>精選作品</dt>
          <dd>
            {summary.featuredProjects.length === 0 ? (
              <span className="studio-home__none">沒有精選作品</span>
            ) : (
              <ol className="studio-home__order">
                {summary.featuredProjects.map((project, index) => (
                  <li
                    key={project.id}
                    data-hidden={
                      index >= summary.featuredProjectLimit ? "" : undefined
                    }
                  >
                    <Link to={`/studio/projects/${project.id}`}>
                      {project.label}
                    </Link>
                    {project.status !== "published" ? (
                      <span className="studio-home__note">尚未上線</span>
                    ) : index >= summary.featuredProjectLimit ? (
                      <span className="studio-home__note">
                        {`超過上限（${summary.featuredProjectLimit} 個）`}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ol>
            )}
          </dd>
        </div>
        <div className="studio-home__fact">
          <dt>其他精選</dt>
          <dd>
            <ul className="studio-home__tally">
              <li>
                <span className="studio-home__figure">{counts.music}</span>{" "}
                首曲目
              </li>
              <li>
                <span className="studio-home__figure">
                  {counts.recognition}
                </span>{" "}
                筆獲獎與肯定
              </li>
              <li>
                <span className="studio-home__figure">{counts.writing}</span>{" "}
                篇文章
              </li>
              <li>
                <span className="studio-home__figure">{counts.service}</span>{" "}
                項服務
              </li>
            </ul>
          </dd>
        </div>
        {summary.sections.hidden.length > 0 ? (
          <div className="studio-home__fact">
            <dt>隱藏的區塊</dt>
            <dd>
              {summary.sections.hidden
                .map((key) => SECTION_INFO[key].label)
                .join("、")}
            </dd>
          </div>
        ) : null}
      </dl>
      <Link className="studio-link" to="/studio/homepage">
        編輯主頁
      </Link>
    </section>
  );
}

function Commissions({ queue }: { queue: StudioHomeModel["commissions"] }) {
  const figures = [
    { label: CASE_STATUS_LABELS.pending_review, value: queue.pendingReview },
    {
      label: CASE_STATUS_LABELS.pending_deposit,
      value: queue.awaitingDeposit,
    },
    { label: CASE_STATUS_LABELS.in_production, value: queue.inProduction },
  ];
  return (
    <section className="studio-home__block" aria-labelledby="home-commissions">
      <h2 className="studio-home__heading" id="home-commissions">
        委託
      </h2>
      <dl className="studio-home__queue">
        {figures.map((figure) => (
          <div className="studio-home__queue-item" key={figure.label}>
            <dt>{figure.label}</dt>
            <dd>{figure.value}</dd>
          </div>
        ))}
      </dl>
      <Link className="studio-link" to="/studio/commissions">
        開啟委託
      </Link>
    </section>
  );
}

export function StudioHome({ model }: { model: StudioHomeModel }) {
  return (
    <StudioPage title="總覽">
      <QuickActions />
      <div className="studio-home">
        <div className="studio-home__main">
          <Attention items={model.attention} />
          <Recent items={model.recent} now={model.now} />
        </div>
        <div className="studio-home__side">
          <Counts rows={model.counts} />
          <Homepage summary={model.homepage} />
          <Commissions queue={model.commissions} />
        </div>
      </div>
      <p>
        <a
          className="studio-link"
          href="/third-party-licenses.txt"
          target="_blank"
          rel="noreferrer"
        >
          第三方授權聲明
        </a>
      </p>
    </StudioPage>
  );
}
