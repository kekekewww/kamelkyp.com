import { createContext, useContext } from "react";
import type { PageName } from "../../lib/deck/site";
import type { Locale } from "../../lib/i18n/locale";
import type { Files } from "./files";
import type { EditorState, EditorStore } from "./store";

/** Drawer panels. The address hash is `#<name>` or `#<name>/<id>`. */
export const PANELS = [
  "tracks",
  "track",
  "add-tracks",
  "videos",
  "video",
  "projects",
  "project",
  "recognitions",
  "recognition",
  "texts",
  "sections",
  "history",
  "prices",
  "days",
  "footer",
  "email",
  "more",
] as const;
export type PanelName = (typeof PANELS)[number];
export type Panel = { name: PanelName; id?: string };

export type Editor = {
  store: EditorStore;
  state: EditorState;
  files: Files;
  page: PageName;
  /** Language shown in the page. Panels always edit both. */
  lang: Locale;
  /** Opens a panel, or closes the drawer with null. */
  go: (panel: Panel | null) => void;
  /** A short result line. With `undo`, it offers one press to take it back. */
  toast: (text: string, undo?: () => void) => void;
  /** Asks before something that cannot be undone. */
  ask: (question: {
    title: string;
    text: string;
    yes: string;
    run: () => void;
  }) => void;
  /** Opens the list of unpublished changes. */
  review: () => void;
};
export const EditorContext = createContext<Editor | null>(null);
export function useEditor(): Editor {
  const editor = useContext(EditorContext);
  if (!editor) throw new Error("editor_context_missing");
  return editor;
}
