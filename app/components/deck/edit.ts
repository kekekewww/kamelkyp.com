import { createContext, useContext } from "react";

/** True only inside the owner's page editor. Public pages carry no markers. */
export const Editing = createContext(false);
/**
 * `data-edit` names what a click changes: `text:home:works`, `tracks:<id>`,
 * `videos:<id>`, `projects:<id>`, `recognitions:<id>`, `section:home:works`
 * or `link:prices`.
 */
export function useMark() {
  const on = useContext(Editing);
  return (target: string) => (on ? { "data-edit": target } : {});
}

/**
 * Where the page reads files from. The public addresses, unless the owner's
 * preview frame (its own window, never the server) points them to the draft.
 */
export const source: { picture: string; audio: string; token?: string } = {
  picture: "/api/deck/picture/",
  audio: "/api/deck/audio",
};
export function ticketRequest(body: unknown): RequestInit {
  return {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(source.token ? { "X-Studio-CSRF": source.token } : {}),
    },
    body: JSON.stringify(body),
  };
}
