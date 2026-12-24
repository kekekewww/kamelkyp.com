import { useEffect } from "react";
import { useRevalidator } from "react-router";

const CHANNEL = "kamel-business";
let channel: BroadcastChannel | null = null;
/** One per page: a channel never hears its own messages. */
function open() {
  channel ??= new BroadcastChannel(CHANNEL);
  return channel;
}
/** Tells other tabs and page previews that prices, days, links or email changed. */
export function announcePublished() {
  open().postMessage("published");
}
/** Runs when another tab published one of them. */
export function onPublishedElsewhere(run: () => void) {
  const from = open();
  from.addEventListener("message", run);
  return () => from.removeEventListener("message", run);
}
/** In the page preview: reads them again, without losing the draft or place. */
export function useBusinessRefresh() {
  const { revalidate } = useRevalidator();
  useEffect(() => onPublishedElsewhere(() => void revalidate()), [revalidate]);
}
