import type { MusicPlayer } from "./music-player";

// Moving between the site's pages loads a new document. The tab keeps the song
// and its position in between. It is never played without another press.
const key = "kamel-song";

export function keepSong(player: MusicPlayer) {
  try {
    const saved = player.snapshot();
    if (saved) sessionStorage.setItem(key, JSON.stringify(saved));
  } catch {
    // Blocked storage only means the song starts over.
  }
}

/** Back and forward, or a link from this site. A reload starts over. */
function returning() {
  const [entry] = performance.getEntriesByType(
    "navigation",
  ) as PerformanceNavigationTiming[];
  if (entry?.type === "back_forward") return true;
  return (
    entry?.type === "navigate" &&
    document.referrer.startsWith(`${location.origin}/`)
  );
}

export function takeSong(player: MusicPlayer) {
  try {
    const saved = sessionStorage.getItem(key);
    sessionStorage.removeItem(key);
    if (saved && returning()) player.restore(JSON.parse(saved));
  } catch {
    // Blocked storage only means the song starts over.
  }
}
