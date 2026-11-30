import { useState, useRef } from "react";
import { type InputValue } from "../../../../lib/studio/formRuntime";
import type { StateStore } from "../../../../components/studio/sourceState";

export function useSourceState(
  defaults: Record<string, InputValue>,
): StateStore {
  const [overrides, setOverrides] = useState<Record<string, InputValue>>({});
  const key = useRef(Symbol("definition"));
  const valuesNow = useRef({ ...defaults, ...overrides });
  valuesNow.current = { ...defaults, ...overrides };
  return {
    key: key.current,
    get values() {
      return valuesNow.current;
    },
    set: (name, value) => {
      if (
        Object.hasOwn(defaults, name) &&
        (value === null || typeof value === typeof defaults[name])
      ) {
        valuesNow.current = { ...valuesNow.current, [name]: value };
        setOverrides((previous) => ({ ...previous, [name]: value }));
        return true;
      }
      return false;
    },
    reset: () => {
      valuesNow.current = { ...defaults };
      setOverrides({});
    },
  };
}
