import { createContext } from "react";
import type { DuetMessages } from "../../../../lib/studio/duetMessages";

/** The project's messages (t("key")) and its own language, for the preview. */
export const PreviewMessagesContext = createContext<{ messages?: DuetMessages; language?: string }>({});
