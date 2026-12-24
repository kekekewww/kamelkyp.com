const ticks = Array.from({ length: 11 }, (_, i) => i);

export function MeterFace({
  angle,
  shadow = false,
}: {
  angle: number;
  shadow?: boolean;
}) {
  return (
    <svg viewBox="0 0 160 94" aria-hidden="true">
      <g fill="none">
        <path
          d="M32.5 52.2A66 66 0 0 1 102.6 36"
          stroke="#2b2520"
          strokeWidth="1.6"
        />
        <path
          d="M102.6 36A66 66 0 0 1 127.5 52.2"
          stroke="#A8321E"
          strokeWidth="4"
        />
        {ticks.map((i) => (
          <path
            key={i}
            d={i % 2 ? "M80 32v-4" : "M80 32v-8"}
            transform={`rotate(${-46 + 9.2 * i} 80 98)`}
            stroke={i > 7 ? "#A8321E" : "#2b2520"}
            strokeWidth={i % 2 ? 1.4 : 2.2}
          />
        ))}
      </g>
      <g className="needle" transform={`rotate(${angle} 80 98)`}>
        {shadow && (
          <path
            d="M83 100 82 31"
            stroke="#3c2d1e"
            opacity=".3"
            strokeWidth="2"
          />
        )}
        <path d="M80 98V28" stroke="#17120e" strokeWidth="1.8" />
      </g>
      <circle cx="80" cy="98" r="15" fill="#241C17" />
    </svg>
  );
}
