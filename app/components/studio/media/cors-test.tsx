/**
 * "Test CORS" (content-architecture §4.6): loads the audio's metadata in an
 * `<audio crossorigin="anonymous">`. Success means the host sends the CORS
 * header, so it can be added to `MEDIA_CORS_HOSTS` and the public player may
 * analyse it. Nothing plays: only metadata is requested.
 */
import { useEffect, useRef, useState } from "react";

type Result = "idle" | "testing" | "ok" | "failed";

const TIMEOUT_MS = 10_000;

export function CorsTest({ url, host }: { url: string; host: string }) {
  const [result, setResult] = useState<Result>("idle");
  const cleanup = useRef<(() => void) | null>(null);

  useEffect(() => () => cleanup.current?.(), []);

  const run = () => {
    cleanup.current?.();
    setResult("testing");
    const audio = new Audio();
    audio.crossOrigin = "anonymous";
    audio.preload = "metadata";
    const timer = window.setTimeout(() => finish("failed"), TIMEOUT_MS);
    const finish = (outcome: Result) => {
      window.clearTimeout(timer);
      audio.onloadedmetadata = null;
      audio.onerror = null;
      audio.removeAttribute("src");
      audio.load();
      cleanup.current = null;
      setResult(outcome);
    };
    cleanup.current = () => finish("idle");
    audio.onloadedmetadata = () => finish("ok");
    audio.onerror = () => finish("failed");
    audio.src = url;
  };

  return (
    <div className="studio-cors-test">
      <button
        type="button"
        className="studio-btn studio-btn--secondary studio-btn--compact"
        aria-busy={result === "testing" || undefined}
        disabled={result === "testing"}
        onClick={run}
      >
        {result === "testing" ? "測試中…" : "測試 CORS"}
      </button>
      <p className="studio-hint" role="status">
        {result === "ok"
          ? `${host} 有傳送 CORS 標頭。把它加入 MEDIA_CORS_HOSTS，就能在那裡開啟音訊分析。`
          : result === "failed"
            ? `${host} 沒有回傳 CORS 標頭（或檔案沒有載入）。在儲存空間設定好 CORS 規則前，請維持關閉分析。`
            : result === "testing"
              ? "正在以 CORS 載入檔案的中繼資料…"
              : "檢查這個檔案的主機是否允許音訊分析。"}
      </p>
    </div>
  );
}
