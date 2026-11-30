import { useState } from "react";
import type * as React from "react";
import type { Control } from "../../../../components/auth/AuthLayout";

/**
 * A field's outline from the browser's own validity (required, type, length):
 * plain until the field has had focus once, then the error colour while it's
 * invalid and the accent once it's valid. Submitting with fields never visited
 * marks them too (the control's `invalid` event).
 */
export function useValidity() {
  const [touched, setTouched] = useState(false);
  const [state, setState] = useState({ valid: true, message: "" });
  const read = (element: Control) => setState({ valid: element.validity.valid, message: element.validationMessage });
  const touch = (element: Control) => {
    setTouched(true);
    read(element);
  };
  const showError = touched && !state.valid;
  return {
    showError,
    message: showError ? state.message : undefined,
    className: !touched
      ? "border-hairline focus:border-accent focus:ring-accent/10"
      : state.valid
        ? "border-accent focus:ring-accent/10"
        : "border-danger focus:ring-danger/10",
    /** Spread on the control, after its own handlers are passed in. */
    bind: <E extends Control>(own: {
      onFocus?: (event: React.FocusEvent<E>) => void;
      onChange?: (event: React.ChangeEvent<E>) => void;
      onInvalid?: (event: React.FormEvent<E>) => void;
    }) => ({
      onFocus: (event: React.FocusEvent<E>) => {
        touch(event.currentTarget);
        own.onFocus?.(event);
      },
      onChange: (event: React.ChangeEvent<E>) => {
        read(event.currentTarget);
        own.onChange?.(event);
      },
      onInvalid: (event: React.FormEvent<E>) => {
        // The reason is already under the field; the browser's own bubble
        // would say it twice. Focus moves to the first field to fix instead.
        event.preventDefault();
        const element = event.currentTarget;
        touch(element);
        if (element.form?.querySelector(":invalid") === element) element.focus();
        own.onInvalid?.(event);
      },
    }),
  };
}
