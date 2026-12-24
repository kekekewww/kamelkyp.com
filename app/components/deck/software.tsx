import { useState } from "react";
import type { DeckData } from "../../lib/deck/public.server";
import type { Site } from "../../lib/deck/schema";
import { useMail } from "./business-mail";
import { useMark } from "./edit";
import { picture, Video } from "./video";

function Project({
  project,
  data,
  index,
}: {
  project: Site["software"]["projects"][number];
  data: DeckData;
  index: number;
}) {
  const mark = useMark();
  const { site, lang } = data;
  const main = index === 0;
  const Title = main ? "h2" : "h3";
  const { screenIds, title, actions } = project;
  const video = site.home.videos.find(
    (v) => v.placement === "software" && screenIds.includes(v.id),
  );
  const solo = index === site.software.projects.length - 1 && index % 2 === 1;
  return (
    <article
      className={
        main ? "feat" : solo ? "w solo" : index % 4 <= 1 ? "w wide" : "w"
      }
      id={"project-" + project.id}
      {...mark(`projects:${project.id}`)}
    >
      {screenIds.length > 0 && (
        <div className="pic">
          {video ? (
            <Video lang={lang} video={video} />
          ) : screenIds.length > 1 ? (
            <div className="phones">
              {screenIds.map((id) => (
                <img
                  key={id}
                  alt={title[lang]}
                  loading="lazy"
                  src={picture(id)}
                />
              ))}
            </div>
          ) : (
            <img alt={title[lang]} src={picture(screenIds[0])} />
          )}
        </div>
      )}
      <div className="tx">
        <div>
          <Title>{title[lang]}</Title>
          <p className="say">{project.description[lang]}</p>
        </div>
        {actions.map((action) => (
          <a
            className={main ? "btn main" : "btn"}
            key={action.url}
            href={action.url}
            target="_blank"
            rel="noreferrer"
          >
            {action.label[lang]} ↗
          </a>
        ))}
      </div>
    </article>
  );
}
/** An award's rank or work on the page: English falls back to Chinese. */
const awardText = (
  text: { zh: string; en: string } | undefined,
  lang: DeckData["lang"],
) => text?.[lang].trim() || (lang === "en" ? text?.zh.trim() : "");
function Honors({ site, lang }: DeckData) {
  const mark = useMark();
  const { recognitions, text } = site.software;
  // Once one award has a picture, the others keep its space to stay aligned.
  const pictured = recognitions.some((r) => r.kind === "award" && r.coverId);
  const years = [...new Set(recognitions.map((r) => r.date.slice(0, 4)))]
    .sort()
    .reverse();
  return (
    <section
      className="honors in"
      id="honors"
      {...mark("section:software:honors")}
    >
      <h2 {...mark("text:software:honors")}>
        {text.honors?.[lang] ||
          (lang === "en" ? "Awards and talks" : "得獎與發表")}
      </h2>
      {years.map((year) => (
        <div className="yr" key={year}>
          <h3 className="num">{year}</h3>
          <div className="hgs">
            {(["award", "publication", "press"] as const).map((kind) => {
              const entries = recognitions.filter(
                (r) => r.kind === kind && r.date.startsWith(year),
              );
              if (!entries.length) return null;
              const thumbs = kind === "award" && pictured;
              return (
                <ul
                  key={kind}
                  className={
                    "hg " +
                    (kind === "publication" ? "talk" : kind) +
                    (thumbs ? " pictured" : "")
                  }
                >
                  {entries.map((r) => {
                    const label = r.title[lang],
                      description =
                        kind === "award"
                          ? awardText(r.description, lang)
                          : r.description?.[lang],
                      rank = kind === "award" && awardText(r.rank, lang);
                    // An award shows its rank and work without a click.
                    const open = kind === "award" || !description;
                    const link = r.url ? (
                      <a
                        className="txt"
                        href={r.url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {!open ? (lang === "en" ? "Source" : "來源") : label} ↗
                      </a>
                    ) : null;
                    return (
                      <li key={r.id} {...mark(`recognitions:${r.id}`)}>
                        {thumbs &&
                          (r.coverId ? (
                            <img
                              className="ht"
                              src={picture(r.coverId)}
                              width="160"
                              height="90"
                              loading="lazy"
                              alt={label}
                            />
                          ) : (
                            <i className="ht" />
                          ))}
                        <div>
                          {rank && <strong className="rk">{rank}</strong>}
                          {!open ? (
                            <details>
                              <summary>{label}</summary>
                              <p>
                                {description} {link}
                              </p>
                            </details>
                          ) : (
                            link || <b className="txt">{label}</b>
                          )}
                          {open && description && (
                            <p className="sub">{description}</p>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              );
            })}
          </div>
        </div>
      ))}
    </section>
  );
}
export function Software({ data, order }: { data: DeckData; order: string[] }) {
  const mark = useMark();
  const { lang, site } = data;
  const { text, projects } = site.software;
  const en = lang === "en";
  const [message, setMessage] = useState("");
  const mail = useMail();
  const asks = [
    ["web", "互動網頁", "Interactive web"],
    ["app", "電腦程式與外掛", "Desktop & plug-ins"],
    ["mobile", "手機 App", "Mobile apps"],
    ["site", "網站", "Websites"],
  ];
  return (
    <>
      {order.map((key) => {
        switch (key) {
          case "hero":
            return (
              <section
                key={key}
                className="hero in"
                {...mark("section:software:hero")}
              >
                <h1 {...mark("text:software:hero")}>
                  {text.hero?.[lang] ||
                    (en
                      ? "Kamel builds software for sound"
                      : "Kamel 做跟聲音有關的軟體")}
                </h1>
                {projects[0] && (
                  <Project data={data} project={projects[0]} index={0} />
                )}
              </section>
            );
          case "works":
            return (
              <section
                key={key}
                className="works in"
                id="works"
                {...mark("section:software:works")}
              >
                <h2 className="sr">{en ? "More work" : "其他作品"}</h2>
                <div className="grid">
                  {projects
                    .slice(order.includes("hero") ? 1 : 0)
                    .map((project, i) => (
                      <Project
                        key={project.id}
                        project={project}
                        data={data}
                        index={i + 1}
                      />
                    ))}
                </div>
              </section>
            );
          case "asks":
            return (
              <section
                key={key}
                className="asks"
                id="asks"
                {...mark("section:software:asks")}
              >
                <div className="in">
                  <h2 {...mark("text:software:asks")}>
                    {text.asks?.[lang] || (en ? "For hire" : "接案")}
                  </h2>
                  <ul>
                    {asks.map(([id, zh, english]) => {
                      const item = projects.find(
                        (p) => p.id === text[id + "Project"]?.[lang],
                      );
                      const screen = item?.screenIds[0];
                      const heading = (
                        <h3 {...mark(`text:software:${id}`)}>
                          {text[id]?.[lang] || (en ? english : zh)}
                        </h3>
                      );
                      return (
                        <li key={id}>
                          {item && screen ? (
                            <a href={"#project-" + item.id}>
                              <img
                                src={picture(screen)}
                                loading="lazy"
                                alt=""
                              />
                              <span className="go">{heading} ↗</span>
                            </a>
                          ) : (
                            <div>{heading}</div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </section>
            );
          case "honors":
            return <Honors key={key} {...data} />;
          case "contact":
            return (
              <section
                key={key}
                className="contact"
                id="contact"
                {...mark("section:software:contact")}
              >
                <div className="in">
                  <a
                    className="btn main"
                    href={"mailto:" + mail}
                    {...mark("text:software:contact")}
                  >
                    {text.contact?.[lang] ||
                      (en ? "Email Kamel" : "寫信給 Kamel")}
                  </a>
                  <button
                    type="button"
                    className="mail"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(mail);
                        setMessage(en ? "Copied" : "已複製");
                      } catch {
                        setMessage(
                          en ? "Select the address to copy" : "請選取信箱複製",
                        );
                      }
                    }}
                  >
                    {mail}
                  </button>
                  <p id="said" role="status">
                    {message}
                  </p>
                </div>
              </section>
            );
          default:
            return null;
        }
      })}
    </>
  );
}
