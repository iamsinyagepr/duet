import { type SelectHTMLAttributes, useId } from "react";
import { fieldLabelClass, fieldInputClass } from "../../../../components/ui";
import { Select } from '../../../../components/Select';
import { useValidity } from "../../../functions/auth/auth-layout/index";
import { FieldNote } from "./FieldNote";

/** A native select (the form's own validation, a phone's own picker) as a field. */
export function AuthSelect({
  label,
  onFocus,
  onChange,
  onInvalid,
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & { label: string }) {
  const id = useId();
  const validity = useValidity();
  return (
    <div>
      <label htmlFor={id} className={fieldLabelClass}>
        {label}
      </label>
      <Select
        {...props}
        {...validity.bind<HTMLSelectElement>({ onFocus, onChange, onInvalid })}
        id={id}
        aria-invalid={validity.showError || undefined}
        aria-describedby={validity.showError ? id + "-note" : undefined}
        className={`${fieldInputClass} ${validity.className}`}
      >
        {children}
      </Select>
      <FieldNote id={id + "-note"} error={validity.message} />
    </div>
  );
}
