import { useEffect, useRef, useState } from "react";
import type { Site } from "../../lib/deck/schema";
import { useMark } from "./edit";

export type ContactProps = {
  lang: "zh" | "en";
  days: Record<string, string>;
  text: Site["home"]["text"];
};

// The CMS also accepts free text. Do not guess a range from unrelated numbers.
export function dayRange({ days, lang }: Pick<ContactProps, "days" | "lang">) {
  const bounds: number[] = [];
  for (const id of [
    "vocal_mix",
    "full_mix",
    "simple_transition",
    "edit_transition",
  ]) {
    const range = days[id]
      ?.trim()
      .match(
        /^(\d+)(?:\s*[–—~～-]\s*(\d+))?\s*(?:個?工作日|business days?|working days?)$/i,
      );
    if (!range) return null;
    bounds.push(Number(range[1]), Number(range[2] ?? range[1]));
  }
  const min = Math.min(...bounds);
  const max = Math.max(...bounds);
  const value =
    min === max ? min : lang === "zh" ? `${min}～${max}` : `${min}–${max}`;
  return lang === "zh"
    ? `${value} 個工作日`
    : `${value} business day${max === 1 ? "" : "s"}`;
}

const wires = [
  [
    "#B98B5A",
    "#E2BB8C",
    "M147.5 62C187.5 185 402.5 185 442.5 62",
    "M54 58C8 92 8 140 54 174",
  ],
  [
    "#DCD7CA",
    "#FFFFFF",
    "M442.5 62C482.5 201 697.5 201 737.5 62",
    "M54 174C100 208 100 256 54 290",
  ],
  [
    "#7F8E96",
    "#B9C5CB",
    "M737.5 62C777.5 185 992.5 185 1032.5 62",
    "M54 290C8 324 8 372 54 406",
  ],
];

function Cables({ tall }: { tall: boolean }) {
  const prefix = tall ? "vertical" : "horizontal";
  const plugs = [0, 1, 2, 3].map((i) =>
    tall ? `translate(54 ${58 + i * 116})` : `translate(${147.5 + i * 295} 62)`,
  );
  return (
    <svg
      aria-hidden="true"
      className={tall ? "tall" : "flat"}
      viewBox={tall ? "0 0 104 464" : "0 0 1180 196"}
    >
      <defs>
        <linearGradient id={`${prefix}-nut`} x2="1" y2="1">
          <stop stopColor="#F2F2EF" />
          <stop offset=".55" stopColor="#94928E" />
          <stop offset="1" stopColor="#55524F" />
        </linearGradient>
        <linearGradient id={`${prefix}-plug`} x2="1" y2="1">
          <stop stopColor="#6a594d" />
          <stop offset="1" stopColor="#1d1612" />
        </linearGradient>
        <filter
          id={`${prefix}-blur`}
          x="-50%"
          y="-50%"
          width="200%"
          height="200%"
        >
          <feGaussianBlur stdDeviation="4" />
        </filter>
      </defs>
      {plugs.map((pos) => (
        <g key={pos} transform={pos}>
          <circle cx="2" cy="2" r="34" fill="#4a3d34" />
          <circle r="33.5" fill="#15100d" />
          <path
            d="M-13 -23h26l13.5 23-13.5 23h-26l-13.5-23z"
            fill={`url(#${prefix}-nut)`}
            stroke="#2a2522"
          />
          <circle r="15" fill="#0b0807" />
        </g>
      ))}
      {wires.map(([color, shine, h, v]) => {
        const d = tall ? v : h;
        return (
          <g key={color} className="wire">
            <path
              className="sh"
              pathLength="1"
              d={d}
              stroke="#000"
              strokeOpacity=".5"
              strokeWidth="11"
              transform="translate(4 6)"
              filter={`url(#${prefix}-blur)`}
            />
            <path
              className="m"
              pathLength="1"
              d={d}
              stroke={color}
              strokeWidth="13"
            />
            <path
              className="h"
              pathLength="1"
              d={d}
              stroke={shine}
              strokeWidth="3"
              transform="translate(-2.2 -2.8)"
            />
          </g>
        );
      })}
      {plugs.map((pos) => (
        <g key={pos} transform={pos}>
          <circle
            cx="3"
            cy="4"
            r="16"
            opacity=".5"
            filter={`url(#${prefix}-blur)`}
          />
          <circle r="17" fill={`url(#${prefix}-plug)`} stroke="#0d0a08" />
          <circle r="8.5" fill="#17110e" />
          <circle cx=".8" cy=".8" r="8.5" fill="none" stroke="#7b6a5d" />
        </g>
      ))}
    </svg>
  );
}

export function Process(props: ContactProps) {
  const mark = useMark();
  const { lang, text } = props;
  const range = dayRange(props);
  const rack = useRef<HTMLDivElement>(null);
  const [pending, setPending] = useState(false);
  useEffect(() => {
    if (
      !rack.current ||
      typeof IntersectionObserver === "undefined" ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setPending(false);
          observer.disconnect();
        }
      },
      { threshold: 0.35 },
    );
    setPending(true);
    observer.observe(rack.current);
    return () => observer.disconnect();
  }, []);
  return (
    <section
      className="process"
      id="process"
      aria-labelledby="h-proc"
      {...mark("section:home:process")}
    >
      <h2 id="h-proc" {...mark("text:home:processTitle")}>
        {text.processTitle?.[lang] || (lang === "zh" ? "流程" : "Steps")}
      </h2>
      <div ref={rack} className={pending ? "rack connecting" : "rack in"}>
        <ol id="steps">
          {[
            ["brief", "需求告知", "Brief"],
            ["quote", "報價與確認", "Quote and confirm"],
            ["production", "製作", "Production"],
            ["delivery", "交付與修改", "Delivery and revisions"],
          ].map(([key, zh, en]) => (
            <li key={key}>
              <h3 {...mark(`text:home:${key}`)}>
                {text[key]?.[lang] || (lang === "zh" ? zh : en)}
              </h3>
              {key === "production" && range && <p className="days">{range}</p>}
            </li>
          ))}
        </ol>
        <div id="cables" aria-hidden="true">
          <Cables tall={false} />
          <Cables tall />
        </div>
      </div>
    </section>
  );
}
