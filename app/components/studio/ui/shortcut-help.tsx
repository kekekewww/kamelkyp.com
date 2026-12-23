/**
 * Keyboard shortcut help (admin-architecture §4.15), opened with `?`.
 * A non-modal panel: Escape or the close button dismisses it.
 */
import { useEffect, useRef } from "react";

/** `keys`, then (for a two-step shortcut) "再按" and `next`; key cells hold key names only. */
type Shortcut = { keys: string; next?: string; action: string };

const STUDIO_SHORTCUTS: readonly Shortcut[] = [
  { keys: "Mod + S", action: "儲存" },
  { keys: "Mod + Shift + Enter", action: "預覽變更（編輯器）" },
  { keys: "/", action: "移到清單的搜尋欄" },
  { keys: "n", action: "新增項目（清單頁）" },
  {
    keys: "g",
    next: "h p m r w s",
    action: "總覽、作品、音樂、獲獎與肯定、文章、服務",
  },
  { keys: "g", next: "l d o ,", action: "社群連結、媒體庫、主頁、設定" },
  { keys: "Alt + ↑ / ↓", action: "移動焦點所在的列（手動排序）" },
  {
    keys: "Space / Enter",
    action: "在拖曳把手上：拿起或放下一列，拿起後用方向鍵移動",
  },
  { keys: "Escape", action: "關閉面板、對話框或選單" },
  { keys: "?", action: "顯示這份說明" },
];

export function ShortcutHelp({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <section
      className="studio-shortcuts"
      role="dialog"
      aria-modal="false"
      aria-labelledby="studio-shortcuts-title"
    >
      <header className="studio-shortcuts__head">
        <h2 className="studio-section-label" id="studio-shortcuts-title">
          鍵盤快捷鍵
        </h2>
        <button
          ref={closeRef}
          type="button"
          className="studio-btn studio-btn--ghost studio-btn--compact"
          onClick={onClose}
        >
          關閉
        </button>
      </header>
      <dl className="studio-shortcuts__list">
        {STUDIO_SHORTCUTS.map(({ keys, next, action }) => (
          <div className="studio-shortcuts__row" key={`${keys} ${next ?? ""}`}>
            <dt>
              <kbd>{keys}</kbd>
              {next ? (
                <>
                  {" 再按 "}
                  <kbd>{next}</kbd>
                </>
              ) : null}
            </dt>
            <dd>{action}</dd>
          </div>
        ))}
      </dl>
      <p className="studio-hint">發布沒有快捷鍵，一定要親手點按。</p>
    </section>
  );
}
