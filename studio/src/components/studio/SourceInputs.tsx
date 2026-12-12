import { type CSSProperties, type ReactNode } from "react";
import { type InputValue, type FieldRules } from "../../lib/studio/formRuntime";


export interface FormResult {
  values: Record<string, InputValue>;
  errors: Record<string, string>;
  valid: boolean;
  submitted: boolean;
}
export interface FormApi {
  id: string;
  submit(): void;
  reset(): void;
}
export interface RegisteredField {
  rules: FieldRules;
  get(): InputValue;
  reset(): void;
  focus(): void;
}
export interface FormContextValue {
  data: FormResult;
  register(name: string, field: RegisteredField): () => void;
  update(name: string, value: InputValue): void;
}
export interface FieldProps {
  sourceAttributes?: Record<string, string | undefined>;
  appearance?: CSSProperties;
  name: string;
  label?: string;
  ariaLabel?: string;
  placeholder?: string;
  helperText?: string;
  kind: "text" | "select" | "checkbox" | "radio" | "file";
  /** A FileInput's: what it takes ("image/*", ".pdf"). */
  accept?: string;
  /** A Switch: a checkbox drawn as a switch. */
  toggle?: boolean;
  /** A Slider's steps. */
  step?: number;
  type: string;
  initial: InputValue;
  value?: InputValue;
  rows?: number;
  clearable?: boolean;
  /** A TextField's prefixIcon/prefixText and suffixIcon/suffixText, drawn. */
  prefix?: ReactNode;
  suffix?: ReactNode;
  /** The suffix as a button (a password's show/hide), and its spoken name. */
  onSuffixTap?(): void;
  suffixLabel?: string;
  rules: FieldRules;
  options?: ReactNode;
  setBound?(value: InputValue): void;
  onChanged?(value: InputValue, name: string): void;
  onSubmitted?(value: InputValue, name: string): void;
}

export { DefinitionState } from "../../console/components/studio/source-inputs/DefinitionState";
export { SourceForm } from "../../console/components/studio/source-inputs/SourceForm";
export { SourceField } from "../../console/components/studio/source-inputs/SourceField";

export { FormContext } from "../../console/constants/studio/source-inputs/index";
