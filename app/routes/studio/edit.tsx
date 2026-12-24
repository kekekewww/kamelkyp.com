/**
 * The page editor (`/studio/edit`): the owner's own site, changed by pressing
 * what should change. Drafts save by themselves; visitors see a change after
 * it is released (docs/deck-editor.md). The older Studio stays as it was.
 */
import { useEffect, useState } from "react";
import { useLoaderData } from "react-router";
import businessStyles from "../../components/editor/business-panel.css?url";
import styles from "../../components/editor/editor.css?url";
import musicStyles from "../../components/editor/music-panels.css?url";
import { PageEditor } from "../../components/editor/shell";
import softwareStyles from "../../components/editor/software-panels.css?url";
import { withOwner } from "../../lib/cms/studio/auth.server";
import {
  analysisFor,
  history,
  readDraft,
  readLive,
} from "../../lib/deck/store.server";

export const links = () =>
  [styles, musicStyles, softwareStyles, businessStyles].map((href) => ({
    rel: "stylesheet",
    href,
  }));
export const meta = () => [{ title: "改網頁 — KAMEL STUDIO" }];
export const loader = withOwner(async ({ db }) => {
  const draft = await readDraft(db);
  return {
    ...draft,
    live: await readLive(db),
    analysis: await analysisFor(db, draft.site),
    versions: await history(db),
  };
});
/** The editor owns its state after the first load. */
export const shouldRevalidate = () => false;

export default function Edit() {
  const initial = useLoaderData<typeof loader>();
  // The draft in this tab, uploads and the page frame exist in the browser only.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return ready ? (
    <PageEditor initial={initial} />
  ) : (
    <p className="k-wait">載入中…</p>
  );
}
