/**
 * The legal-review confirmation (wp2 §4.5, §4.9; plan 06): a native
 * checkbox, never pre-checked, never stored and never part of the form's
 * dirty state or backup. The server re-checks it on every publish.
 */
import { forwardRef, useId } from "react";

export const LegalReview = forwardRef<
  HTMLInputElement,
  { error?: string | null; onChange?: () => void }
>(function LegalReview({ error, onChange }, ref) {
  const id = useId();
  const noteId = `${id}-note`;
  const errorId = `${id}-error`;
  return (
    <div className="studio-legal-review" data-invalid={error ? "" : undefined}>
      <div className="studio-check">
        <input
          ref={ref}
          id={id}
          type="checkbox"
          name="legalReviewConfirmed"
          value="on"
          aria-describedby={error ? `${noteId} ${errorId}` : noteId}
          aria-invalid={error ? true : undefined}
          onChange={onChange}
        />
        <label htmlFor={id}>已由合格的法律專業人士審閱此版本。</label>
      </div>
      <p className="studio-hint" id={noteId}>
        這項確認不能取代專業的法律意見。
      </p>
      {error ? (
        <p className="studio-field__error" id={errorId} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
});
