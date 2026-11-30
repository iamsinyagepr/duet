import { type ReactNode, useRef, useState, useCallback, useEffect } from "react";
import { type InputValue, validateField } from "../../../../lib/studio/formRuntime";
import type { FormResult, FormApi, RegisteredField } from "../../../../components/studio/SourceInputs";
import { FormContext } from "../../../constants/studio/source-inputs/index";

export function SourceForm({
  sourceAttributes,
  id,
  children,
  onSubmit,
  onReset,
  register,
}: {
  sourceAttributes?: Record<string, string | undefined>;
  id: string;
  children: (data: FormResult, api: FormApi) => ReactNode;
  onSubmit(data: FormResult, api: FormApi): void;
  onReset(data: FormResult, api: FormApi): void;
  register(api: FormApi): () => void;
}) {
  const fields = useRef(new Map<string, RegisteredField>());
  const [values, setValues] = useState<Record<string, InputValue>>({}),
    [errors, setErrors] = useState<Record<string, string>>({}),
    [submitted, setSubmitted] = useState(false);
  const valuesNow = useRef(values);
  valuesNow.current = values;
  const attempted = useRef(false);
  const submitting = useRef(false),
    resetting = useRef(false);
  const update = useCallback((name: string, value: InputValue) => {
    valuesNow.current = { ...valuesNow.current, [name]: value };
    setValues((previous) =>
      previous[name] === value ? previous : { ...previous, [name]: value },
    );
    setSubmitted(false);
    if (attempted.current)
      setErrors((previous) => {
        const next = { ...previous };
        const message = fields.current.get(name)
          ? validateField(value, fields.current.get(name)!.rules)
          : undefined;
        if (message) next[name] = message;
        else delete next[name];
        return next;
      });
  }, []);
  const registerField = useCallback(
    (name: string, field: RegisteredField) => {
      if (fields.current.has(name))
        throw new Error(`Duplicate form field: ${name}`);
      fields.current.set(name, field);
      update(name, field.get());
      return () => {
        fields.current.delete(name);
        setValues((previous) => {
          const next = { ...previous };
          delete next[name];
          return next;
        });
        setErrors((previous) => {
          const next = { ...previous };
          delete next[name];
          return next;
        });
      };
    },
    [update],
  );
  const collect = () => {
    const nextValues: Record<string, InputValue> = {},
      nextErrors: Record<string, string> = {};
    for (const [name, field] of fields.current) {
      if (field.rules.disabled) continue;
      const value = field.get();
      nextValues[name] = value;
      const message = validateField(value, field.rules);
      if (message) nextErrors[name] = message;
    }
    return {
      values: nextValues,
      errors: nextErrors,
      valid: !Object.keys(nextErrors).length,
      submitted: false,
    };
  };
  const data = { ...collect(), values, errors, submitted };
  const api: FormApi = {
    id,
    submit: () => {
      if (submitting.current) return;
      submitting.current = true;
      try {
        attempted.current = true;
        const next = collect();
        setValues(next.values);
        setErrors(next.errors);
        setSubmitted(next.valid);
        if (next.valid) onSubmit({ ...next, submitted: true }, api);
        else fields.current.get(Object.keys(next.errors)[0])?.focus();
      } finally {
        submitting.current = false;
      }
    },
    reset: () => {
      if (resetting.current) return;
      resetting.current = true;
      try {
        for (const field of fields.current.values()) field.reset();
        attempted.current = false;
        setErrors({});
        setSubmitted(false);
        const next = collect();
        setValues(next.values);
        onReset({ ...next, errors: {}, submitted: false }, api);
      } finally {
        resetting.current = false;
      }
    },
  };
  const latest = useRef(api);
  latest.current = api;
  useEffect(
    () =>
      register({
        id,
        submit: () => latest.current.submit(),
        reset: () => latest.current.reset(),
      }),
    [id, register],
  );
  return (
    <form
      {...sourceAttributes}
      className="source-form"
      aria-label={id}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        api.submit();
      }}
      onReset={(event) => {
        event.preventDefault();
        api.reset();
      }}
    >
      <FormContext.Provider value={{ data, register: registerField, update }}>
        {children(data, api)}
      </FormContext.Provider>
    </form>
  );
}
