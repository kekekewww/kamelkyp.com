import { useMemo } from "react";
import { pendingSections, SECTION_NAME } from "./business-edits";
import { useBusiness } from "./business-session";

/**
 * Names of the sections (價格、天數、頁尾連結、聯絡信箱) with changes visitors
 * do not see yet; empty when there are none. Each is published by itself, so
 * they are not part of the page draft's count.
 */
export function usePendingBusiness(): string[] {
  const { state, edits } = useBusiness();
  return useMemo(
    () => pendingSections(state, edits).map((section) => SECTION_NAME[section]),
    [state, edits],
  );
}
