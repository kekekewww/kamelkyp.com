/**
 * Keyboard shortcut help (admin-architecture §4.15), opened with `?`.
 * A non-modal panel: Escape or the close button dismisses it.
 */
import { useEffect, useRef } from "react";

const STUDIO_SHORTCUTS: ReadonlyArray<readonly [string, string]> = [
  ["Mod + S", "儲存"],
  ["Mod + Shift + Enter", "預覽變更（編輯器）"],
  ["/", "移到清單的搜尋欄"],
  ["n", "新增項目（清單頁）"],
  ["g 再按 h p m r w s", "總覽、作品、音樂、獲獎與肯定、文章、服務"],
  ["g 再按 l d o ,", "社群連結、媒體庫、主頁、設定"],
  ["Alt + ↑ / ↓", "移動焦點所在的列（手動排序）"],
  ["在拖曳把手上按 Space / Enter", "拿起或放下一列，拿起後用方向鍵移動"],
  ["Escape", "關閉面板、對話框或選單"],
  ["?", "顯示這份說明"],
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
        {STUDIO_SHORTCUTS.map(([keys, action]) => (
          <div className="studio-shortcuts__row" key={keys}>
            <dt>
              <kbd>{keys}</kbd>
            </dt>
            <dd>{action}</dd>
          </div>
        ))}
      </dl>
      <p className="studio-hint">發布沒有快捷鍵，一定要親手點按。</p>
    </section>
  );
}
