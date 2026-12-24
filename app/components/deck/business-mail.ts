import { createContext, useContext } from "react";
import { DEFAULT_EMAIL } from "../../lib/cms/business-panel";

/** The contact address of the page. Error pages have no data: the default. */
export const Mail = createContext(DEFAULT_EMAIL);
export const useMail = () => useContext(Mail);
