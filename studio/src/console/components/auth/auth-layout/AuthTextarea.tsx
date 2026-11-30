import { type TextareaHTMLAttributes, useId } from "react";
import { fieldLabelClass, fieldInputClass } from "../../../../components/ui";
import { useValidity } from "../../../functions/auth/auth-layout/index";
import { FieldNote } from "./FieldNote";

export function AuthTextarea({
  label,
  onFocus,
  onChange,
  onInvalid,
  className = "",
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string }) {
  const id = useId();
  const validity = useValidity();
  return (
    <div>
      <label htmlFor={id} className={fieldLabelClass}>
        {label}
      </label>
      <textarea
        {...props}
        {...validity.bind<HTMLTextAreaElement>({ onFocus, onChange, onInvalid })}
        id={id}
        aria-invalid={validity.showError || undefined}
        aria-describedby={validity.showError ? id + "-note" : undefined}
        className={`${fieldInputClass} ${validity.className} ${className}`}
      />
      <FieldNote id={id + "-note"} error={validity.message} />
    </div>
  );
}
