/**
 * "Copy URL" for an asset's public address (brief §18). Uses the Clipboard
 * API; when it is unavailable the address stays selectable in the field
 * next to it and the toast says so.
 */
import { useToast } from "../ui/toast";

export function CopyUrlButton({
  url,
  label = "複製 URL",
  compact = true,
}: {
  url: string;
  label?: string;
  compact?: boolean;
}) {
  const toast = useToast();
  return (
    <button
      type="button"
      className={`studio-btn studio-btn--ghost${compact ? " studio-btn--compact" : ""}`}
      data-copy={url}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(url);
          toast.show({ message: "已複製 URL" });
        } catch {
          toast.show({
            tone: "error",
            message: "這裡無法複製。請選取網址後自行複製。",
          });
        }
      }}
    >
      {label}
    </button>
  );
}
