import { type InputValue } from "../../lib/studio/formRuntime";

export interface StateStore {
  key: symbol;
  values: Record<string, InputValue>;
  set(name: string, value: InputValue): boolean;
  reset(): void;
}

export { useSourceState } from "../../console/functions/studio/source-state/index";
export { stateStoreKey, formControllerKey } from "../../console/constants/studio/source-state/index";
