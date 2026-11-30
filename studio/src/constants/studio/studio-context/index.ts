import { createContext } from "react";
import type { StudioContextValue } from "../../../components/studio/studioContext";

export const StudioContext = createContext<StudioContextValue | null>(null);
