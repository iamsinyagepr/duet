import { type ReactNode } from "react";
import { type InputValue } from "../../../../lib/studio/formRuntime";
import { type StateStore } from "../../../../components/studio/sourceState";
import { useSourceState } from "../../../functions/studio/source-state/index";

export function DefinitionState({
  defaults,
  children,
}: {
  defaults: Record<string, InputValue>;
  children: (store: StateStore) => ReactNode;
}) {
  return children(useSourceState(defaults));
}
