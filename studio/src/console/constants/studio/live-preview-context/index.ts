import { createContext } from "react";
import type { LiveData } from "../../../../components/studio/livePreviewContext";

export const LivePreviewContext = createContext<LiveData | null>(null);
