import { useState } from "react";
import { type Site, SiteSchema } from "../../lib/deck/schema";
import { emptySite } from "../../lib/deck/site";
import { parseMediaUrl } from "../../lib/media/parse-media-url";
import { useEditor } from "./context";
import {
  Bilingual,
  Chip,
  Field,
  FileButton,
  Icon,
  ItemFoot,
  ItemList,
  newId,
  useItem,
} from "./ui";

type Project = Site["software"]["projects"][number];
type Video = Site["home"]["videos"][number];
type Clip = Pick<Video, "source" | "sourceId" | "durationMs">;
type Text = { zh: string; en: string };
type Link = Project["actions"][number];

const MAX_LINKS = 8;
const MAX_SCREENS = 40;
const PICTURES = "image/jpeg,image/png,image/webp,image/avif,image/gif";
const blank = (): Text => ({ zh: "", en: "" });
const filled = (text: Text) => !!(text.zh.trim() || text.en.trim());
/** For new items only: missing English shows the Chinese. */
export const fallback = (text: Text): Text => ({
  zh: text.zh.trim(),
  en: text.en.trim() || text.zh.trim(),
});
export const isHttps = (value: string) =>
  /^https:\/\//i.test(value) && URL.canParse(value);
export const addressWarn = (value: string) =>
  value.trim() && !isHttps(value.trim())
    ? "網址要用 https:// 開頭的完整網址。"
    : undefined;

export function AddressInput({
  label,
  value,
  onChange,
  onBlur,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
}) {
  const warn = addressWarn(value);
  return (
    <Field label={label} warn={warn}>
      <input
        type="url"
        inputMode="url"
        autoComplete="off"
        placeholder="https://"
        value={value}
        aria-invalid={!!warn || undefined}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
      />
    </Field>
  );
}
/** An address already in the draft. Only a valid one replaces it. */
export function StoredAddress({
  label,
  value,
  optional = false,
  onValid,
}: {
  label: string;
  value: string;
  optional?: boolean;
  onValid: (value: string) => void;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  const fits = (text: string) => isHttps(text) || (optional && !text);
  return (
    <>
      <AddressInput
        label={label}
        value={typed ?? value}
        onChange={(next) => {
          setTyped(next);
          if (fits(next.trim())) onValid(next.trim());
        }}
        onBlur={() => {
          if (typed !== null && fits(typed.trim())) setTyped(null);
        }}
      />
      {!optional && typed !== null && !typed.trim() && (
        <p className="k-warn">網址要填。</p>
      )}
    </>
  );
}

// ---- Pictures or one video ----------------------------------------------

function youtube(address: string): string | null {
  try {
    const media = parseMediaUrl(address.trim(), {
      startSeconds: null,
      endSeconds: null,
      r2Hosts: new Set(),
    });
    return media.provider === "youtube"
      ? new URL(media.canonicalUrl).searchParams.get("v")
      : null;
  } catch {
    return null;
  }
}

type Upload = { files: File[]; video: boolean; total: number; error?: string };

function Media({
  pictures,
  video,
  onPictures,
  onVideo,
  onBusy,
}: {
  pictures: string[];
  video: Clip | null;
  onPictures: (label: string, next: (ids: string[]) => string[]) => void;
  onVideo: (label: string, clip: Clip | null) => void;
  onBusy?: (busy: boolean) => void;
}) {
  const { files } = useEditor();
  const [upload, setUpload] = useState<Upload | null>(null);
  const [address, setAddress] = useState("");
  const [wrong, setWrong] = useState(false);
  const busy = !!upload && !upload.error;

  async function send(queue: File[], isVideo: boolean, total = queue.length) {
    const rest = [...queue];
    onBusy?.(true);
    try {
      while (rest.length) {
        setUpload({ files: [...rest], video: isVideo, total });
        if (isVideo) {
          const done = await files.video(rest[0]);
          onVideo("放上影片", {
            source: "file",
            sourceId: done.id,
            durationMs: Math.max(1, Math.round(done.durationMs)),
          });
        } else {
          const { id } = await files.picture(rest[0]);
          onPictures("加圖片", (ids) => [...ids, id].slice(0, MAX_SCREENS));
        }
        rest.shift();
      }
      setUpload(null);
    } catch (error) {
      setUpload({
        files: rest,
        video: isVideo,
        total,
        error: error instanceof Error ? error.message : "沒有傳上去。",
      });
    } finally {
      onBusy?.(false);
    }
  }
  function paste() {
    const sourceId = youtube(address);
    setWrong(!sourceId);
    if (!sourceId) return;
    onVideo("放上影片", { source: "youtube", sourceId });
    setAddress("");
  }
  function move(at: number, to: number) {
    onPictures("排圖片順序", (ids) => {
      const next = [...ids];
      next.splice(to, 0, ...next.splice(at, 1));
      return next;
    });
  }

  return (
    <fieldset className="k-media">
      <legend>畫面</legend>
      {video ? (
        <div className="k-clip">
          <Icon name="play" />
          {video.source === "youtube" ? (
            <a
              className="k-btn"
              href={`https://www.youtube.com/watch?v=${video.sourceId}`}
              target="_blank"
              rel="noreferrer"
            >
              YouTube 影片 ↗
            </a>
          ) : (
            <span>上傳的影片</span>
          )}
          <button
            type="button"
            className="k-btn"
            onClick={() => onVideo("拿掉影片", null)}
          >
            拿掉影片
          </button>
        </div>
      ) : (
        <>
          {pictures.length > 0 && (
            <ul className="k-shots">
              {pictures.map((id, i) => (
                <li key={id}>
                  <img
                    src={`/api/studio/deck/picture/${encodeURIComponent(id)}`}
                    alt={`第 ${i + 1} 張畫面`}
                    loading="lazy"
                  />
                  <div>
                    <button
                      type="button"
                      className="k-ib"
                      aria-label={`第 ${i + 1} 張往前`}
                      disabled={i === 0}
                      onClick={() => move(i, i - 1)}
                    >
                      ←
                    </button>
                    <button
                      type="button"
                      className="k-ib"
                      aria-label={`第 ${i + 1} 張往後`}
                      disabled={i === pictures.length - 1}
                      onClick={() => move(i, i + 1)}
                    >
                      →
                    </button>
                    <button
                      type="button"
                      className="k-ib"
                      aria-label={`拿掉第 ${i + 1} 張`}
                      onClick={() =>
                        onPictures("拿掉圖片", (ids) =>
                          ids.filter((x) => x !== id),
                        )
                      }
                    >
                      <Icon name="x" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <FileButton
            accept={PICTURES}
            multiple
            disabled={busy || pictures.length >= MAX_SCREENS}
            onFiles={(list) =>
              void send(list.slice(0, MAX_SCREENS - pictures.length), false)
            }
          >
            <Icon name="picture" />
            放圖片
          </FileButton>
          <div className="k-or">
            <Field
              label="或放一支影片：YouTube 連結"
              warn={
                wrong
                  ? "這不是 YouTube 影片的連結。到影片頁面按「分享」，再複製連結。"
                  : undefined
              }
            >
              <input
                type="url"
                inputMode="url"
                autoComplete="off"
                placeholder="https://"
                value={address}
                aria-invalid={wrong || undefined}
                onChange={(event) => {
                  setAddress(event.target.value);
                  setWrong(false);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    paste();
                  }
                }}
              />
            </Field>
            <button
              type="button"
              className="k-btn"
              disabled={busy || !address.trim()}
              onClick={paste}
            >
              放上影片
            </button>
            <FileButton
              accept="video/mp4,video/webm"
              disabled={busy}
              onFiles={(list) => void send(list.slice(0, 1), true)}
            >
              <Icon name="plus" />
              上傳影片
            </FileButton>
          </div>
        </>
      )}
      {busy && (
        <p className="k-hint" role="status">
          {upload.video
            ? "影片上傳中，請稍候…"
            : `上傳中，第 ${upload.total - upload.files.length + 1} 張，共 ${upload.total} 張…`}
        </p>
      )}
      {upload?.error && (
        <div className="k-retry">
          <p className="k-warn" role="alert">
            {upload.error}
          </p>
          <button
            type="button"
            className="k-btn"
            onClick={() =>
              void send(upload.files, upload.video, upload.files.length)
            }
          >
            再試一次
          </button>
          <button
            type="button"
            className="k-btn"
            onClick={() => setUpload(null)}
          >
            不傳了
          </button>
        </div>
      )}
    </fieldset>
  );
}

// ---- Links --------------------------------------------------------------

type Pending = { label: Text; url: string } | null;
const ready = (link: Pending) =>
  !!link && !!link.label.zh.trim() && isHttps(link.url.trim());
const made = (link: NonNullable<Pending>): Link => ({
  label: fallback(link.label),
  url: link.url.trim(),
});

function Links({
  links,
  pending,
  onPending,
  onChange,
}: {
  links: Link[];
  pending: Pending;
  onPending: (pending: Pending) => void;
  onChange: (
    label: string,
    change: (links: Link[]) => void,
    key?: string,
  ) => void;
}) {
  // Rows have no id: a removal remounts them so no typed text moves over.
  const [removed, setRemoved] = useState(0);
  return (
    <fieldset className="k-hrefs">
      <legend>連結</legend>
      {links.map((link, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: links have no id
        <div className="k-href" key={`${removed}-${i}`}>
          <Bilingual
            label={`連結 ${i + 1} 的字`}
            value={link.label}
            required
            onChange={(label) =>
              onChange(
                "改連結的字",
                (all) => {
                  if (all[i]) all[i].label = label;
                },
                `link-label-${i}`,
              )
            }
          />
          <StoredAddress
            label="網址"
            value={link.url}
            onValid={(url) =>
              onChange(
                "改連結網址",
                (all) => {
                  if (all[i]) all[i].url = url;
                },
                `link-url-${i}`,
              )
            }
          />
          <button
            type="button"
            className="k-btn"
            aria-label={`拿掉連結 ${i + 1}`}
            onClick={() => {
              setRemoved(removed + 1);
              onChange("拿掉連結", (all) => {
                all.splice(i, 1);
              });
            }}
          >
            拿掉
          </button>
        </div>
      ))}
      {pending ? (
        <div className="k-href">
          <Bilingual
            label="新連結的字"
            value={pending.label}
            onChange={(label) => onPending({ ...pending, label })}
          />
          <AddressInput
            label="網址"
            value={pending.url}
            onChange={(url) => onPending({ ...pending, url })}
          />
          <div className="k-actions">
            <button
              type="button"
              className="k-btn"
              disabled={!ready(pending)}
              onClick={() => {
                onChange("加連結", (all) => {
                  if (all.length < MAX_LINKS) all.push(made(pending));
                });
                onPending(null);
              }}
            >
              放上去
            </button>
            <button
              type="button"
              className="k-btn"
              onClick={() => onPending(null)}
            >
              不加了
            </button>
          </div>
        </div>
      ) : (
        links.length < MAX_LINKS && (
          <button
            type="button"
            className="k-btn"
            onClick={() => onPending({ label: blank(), url: "" })}
          >
            <Icon name="plus" />
            加連結
          </button>
        )
      )}
    </fieldset>
  );
}

function More({
  role,
  technology,
  onRole,
  onTechnology,
}: {
  role: Text;
  technology: Text;
  onRole: (value: Text) => void;
  onTechnology: (value: Text) => void;
}) {
  return (
    <details className="k-more">
      <summary>更多</summary>
      <p className="k-hint">訪客看不到這兩欄。</p>
      <Bilingual label="角色" value={role} onChange={onRole} />
      <Bilingual label="技術" value={technology} onChange={onTechnology} />
    </details>
  );
}

// ---- Panels -------------------------------------------------------------

const clipOf = (site: Site, screenIds: string[]) =>
  site.home.videos.find(
    (v) => v.placement === "software" && screenIds.includes(v.id),
  );
const inUse = (site: Site, videoId: string) =>
  site.software.projects.some((p) => p.screenIds.includes(videoId)) ||
  site.home.tracks.some((t) => t.videoId === videoId);
const videoRow = (id: string, title: Text, clip: Clip): Video => ({
  id,
  title,
  listed: true,
  source: clip.source,
  sourceId: clip.sourceId,
  placement: "software",
  embed: true,
  coverId: null,
  ...(clip.durationMs ? { durationMs: clip.durationMs } : {}),
});

export function ProjectsPanel() {
  const { state, go } = useEditor();
  const { projects } = state.site.software;
  const main = projects.find((p) => p.listed)?.id;
  return (
    <div className="k-body">
      <button
        type="button"
        className="k-btn add"
        onClick={() => go({ name: "project" })}
      >
        <Icon name="plus" />
        加作品
      </button>
      {projects.length ? (
        <ItemList
          collection="projects"
          items={projects}
          detail={(p) => (p.id === main ? "主打" : null)}
          lead={(p) => {
            const picture = clipOf(state.site, p.screenIds)
              ? undefined
              : p.screenIds[0];
            return (
              <span className="k-thumb" aria-hidden="true">
                {picture ? (
                  <img
                    src={`/api/studio/deck/picture/${encodeURIComponent(picture)}`}
                    alt=""
                    loading="lazy"
                  />
                ) : (
                  <Icon name={p.screenIds.length ? "play" : "picture"} />
                )}
              </span>
            );
          }}
        />
      ) : (
        <p className="k-hint">還沒有作品。</p>
      )}
    </div>
  );
}

export function ProjectPanel({ id }: { id?: string }) {
  return id ? <Existing key={id} id={id} /> : <Add />;
}

function Existing({ id }: { id: string }) {
  const { store, state, go } = useEditor();
  const { item, edit } = useItem("projects", id);
  const [pending, setPending] = useState<Pending>(null);
  if (!item)
    return (
      <div className="k-body">
        <p>找不到這件作品。</p>
        <button
          type="button"
          className="k-btn"
          onClick={() => go({ name: "projects" })}
        >
          回到清單
        </button>
      </div>
    );
  const clip = clipOf(state.site, item.screenIds) ?? null;
  const pictures = item.screenIds.filter(
    (x) => !state.site.home.videos.some((v) => v.id === x),
  );
  /** Uploads finish later, so every change reads the draft as it is then. */
  function change(
    label: string,
    apply: (row: Project, site: Site) => void,
    key?: string,
  ) {
    store.edit(
      label,
      (site) => {
        const row = site.software.projects.find((p) => p.id === id);
        if (row) apply(row, site);
      },
      key && `projects:${id}:${key}`,
    );
  }
  function setVideo(label: string, next: Clip | null) {
    change(label, (row, site) => {
      const old = clipOf(site, row.screenIds);
      if (old) row.screenIds = row.screenIds.filter((x) => x !== old.id);
      if (next) {
        const videoId = newId();
        const title = row.title.zh.trim()
          ? fallback(row.title)
          : { zh: "影片", en: "Video" };
        site.home.videos.push(videoRow(videoId, title, next));
        row.screenIds = [videoId, ...row.screenIds].slice(0, MAX_SCREENS);
      }
      if (old && !inUse(site, old.id))
        site.home.videos = site.home.videos.filter((v) => v.id !== old.id);
    });
  }
  return (
    <>
      <div className="k-body">
        <Bilingual
          label="作品名稱"
          value={item.title}
          required
          onChange={(title) =>
            change(
              "改作品名稱",
              (row, site) => {
                const video = clipOf(site, row.screenIds);
                // The video is labelled with the project's name; keep it so.
                if (
                  video &&
                  title.zh.trim() &&
                  title.en.trim() &&
                  (video.title.zh === row.title.zh.trim() ||
                    video.title.zh === "影片")
                )
                  video.title = fallback(title);
                row.title = title;
              },
              "title",
            )
          }
        />
        <Bilingual
          label="一句話介紹"
          value={item.description}
          onChange={(value) =>
            edit(
              "改作品介紹",
              (row) => {
                row.description = value;
              },
              "description",
            )
          }
        />
        <Media
          pictures={pictures}
          video={clip}
          onPictures={(label, next) =>
            change(label, (row, site) => {
              const isVideo = (x: string) =>
                site.home.videos.some((v) => v.id === x);
              row.screenIds = [
                ...row.screenIds.filter(isVideo),
                ...next(row.screenIds.filter((x) => !isVideo(x))),
              ].slice(0, MAX_SCREENS);
            })
          }
          onVideo={setVideo}
        />
        <Links
          links={item.actions}
          pending={pending}
          onPending={setPending}
          onChange={(label, apply, key) =>
            change(label, (row) => apply(row.actions), key)
          }
        />
        <More
          role={item.role}
          technology={item.technology ?? blank()}
          onRole={(value) =>
            edit(
              "改角色",
              (row) => {
                row.role = value;
              },
              "role",
            )
          }
          onTechnology={(value) =>
            edit(
              "改技術",
              (row) => {
                if (filled(value)) row.technology = value;
                else delete row.technology;
              },
              "technology",
            )
          }
        />
      </div>
      <ItemFoot collection="projects" id={id} />
    </>
  );
}

function Add() {
  const { store, toast, go } = useEditor();
  const [title, setTitle] = useState(blank);
  const [description, setDescription] = useState(blank);
  const [role, setRole] = useState(blank);
  const [technology, setTechnology] = useState(blank);
  const [pictures, setPictures] = useState<string[]>([]);
  const [clip, setClip] = useState<Clip | null>(null);
  const [links, setLinks] = useState<Link[]>([]);
  const [pending, setPending] = useState<Pending>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function add() {
    const started =
      !!pending && (filled(pending.label) || !!pending.url.trim());
    if (started && !ready(pending))
      return setError("新連結還沒填好。填好，或按「不加了」。");
    const actions = [...links];
    if (pending && started) actions.push(made(pending));
    if (actions.some((a) => !a.label.zh.trim() || !a.label.en.trim()))
      return setError("連結的中文和英文都要填。");
    const id = newId();
    const name = fallback(title);
    const video = clip && videoRow(newId(), name, clip);
    const project: Project = {
      id,
      title: name,
      listed: true,
      description: fallback(description),
      role: fallback(role),
      ...(filled(technology) ? { technology: fallback(technology) } : {}),
      screenIds: [...(video ? [video.id] : []), ...pictures].slice(
        0,
        MAX_SCREENS,
      ),
      actions,
    };
    const trial = emptySite();
    trial.software.projects.push(project);
    if (video) trial.home.videos.push(video);
    if (!SiteSchema.safeParse(trial).success)
      return setError("有欄位太長或格式不對，請檢查。");
    store.edit(`加作品「${name.zh}」`, (site) => {
      if (video) site.home.videos.push(video);
      site.software.projects.push(project);
    });
    go({ name: "project", id });
    toast("存好了，只有你看得到。", () => {
      const label = store.undo();
      if (!store.getState().site.software.projects.some((p) => p.id === id))
        go({ name: "projects" });
      if (label) toast(`復原了：${label}。`);
    });
  }
  return (
    <>
      <div className="k-body">
        <Bilingual label="作品名稱" value={title} onChange={setTitle} />
        <Bilingual
          label="一句話介紹"
          value={description}
          onChange={setDescription}
        />
        <p className="k-hint">英文沒填會用中文。</p>
        <Media
          pictures={pictures}
          video={clip}
          onPictures={(_, next) => setPictures(next)}
          onVideo={(_, next) => setClip(next)}
          onBusy={setBusy}
        />
        <Links
          links={links}
          pending={pending}
          onPending={(next) => {
            setPending(next);
            setError("");
          }}
          onChange={(_, apply) =>
            setLinks((old) => {
              const next = structuredClone(old);
              apply(next);
              return next;
            })
          }
        />
        <More
          role={role}
          technology={technology}
          onRole={setRole}
          onTechnology={setTechnology}
        />
        {error && (
          <p className="k-warn" role="alert">
            {error}
          </p>
        )}
      </div>
      <footer className="k-foot">
        <div>
          <Chip seen="draft" />
          {!title.zh.trim() && <small className="k-hint">還缺名稱</small>}
        </div>
        <button
          type="button"
          className="k-btn add"
          disabled={!title.zh.trim() || busy}
          onClick={add}
        >
          先存草稿
        </button>
      </footer>
    </>
  );
}
