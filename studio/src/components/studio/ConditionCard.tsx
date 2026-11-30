/** Data a condition can test: a binding in scope and its type. */
export interface ConditionData {
  ref: string;
  /** boolean, number, string… as the bindings describe it. */
  type: string;
}

export { default } from "../../console/components/studio/condition-card/ConditionCard";

export { plainValue } from "../../console/functions/studio/condition-card/index";
export { SCREENS } from "../../console/constants/studio/condition-card/index";
