import { createContext } from "react";
import type { FormContextValue } from "../../../../components/studio/SourceInputs";

export const FormContext = createContext<FormContextValue | null>(null);
