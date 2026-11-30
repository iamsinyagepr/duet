import { createContext } from "react";
import type { Flow } from "../../../../components/studio/storefrontFlow";

export const StorefrontFlowContext = createContext<Flow | null>(null);
