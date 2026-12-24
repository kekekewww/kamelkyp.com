import type { Site } from "../../lib/deck/schema";
import type { PageName } from "../../lib/deck/site";
import type { Analysis } from "../deck/music-controls";

/** Between the editor and its page frame. Same origin and same window only. */
export type ToFrame =
  | {
      type: "site";
      site: Site;
      analysis: Analysis;
      marks: Record<string, string>;
    }
  | { type: "show"; target: string | null }
  | { type: "scroll"; y: number }
  /** Bring a part of the page into view, unless it already is. */
  | { type: "reveal"; to: string; also?: string };
export type FromFrame =
  | { type: "ready" }
  | { type: "scroll"; y: number }
  /** Something on the page was pressed: a `data-edit` target. */
  | { type: "pick"; target: string }
  | { type: "text"; target: string; value: string }
  | { type: "do"; action: string }
  | { type: "goto"; page: PageName }
  | { type: "key"; key: "undo" | "escape" | "find" };

export function post(to: Window, message: ToFrame | FromFrame) {
  to.postMessage({ kamelEditor: message }, window.location.origin);
}
export function listen<T>(
  from: () => Window | null,
  run: (message: T) => void,
) {
  const receive = (event: MessageEvent) => {
    if (event.origin !== window.location.origin || event.source !== from())
      return;
    const message = (event.data as { kamelEditor?: T } | null)?.kamelEditor;
    if (message) run(message);
  };
  window.addEventListener("message", receive);
  return () => window.removeEventListener("message", receive);
}
