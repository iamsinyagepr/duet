import { MdClose } from "react-icons/md";
import { isValidElement, useContext, useId, useState, useRef, useEffect } from "react";
import { fileProblem, isFileValue, type InputValue } from "../../../../lib/studio/formRuntime";

/** A file's size in words: 120 KB, 1.4 MB. */
function fileSize(bytes: number): string {
  return bytes < 1024 * 1024 ? Math.ceil(bytes / 1024) + " KB" : (bytes / (1024 * 1024)).toFixed(1) + " MB";
}

/** A chosen file as a FileInput's value: its bytes in base64. */
function readFile(file: File): Promise<InputValue> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result ?? "");
      resolve({ name: file.name, type: file.type, size: file.size, data: url.slice(url.indexOf(",") + 1) });
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
import type { FieldProps } from "../../../../components/studio/SourceInputs";
import { FormContext } from "../../../constants/studio/source-inputs/index";

/** A RadioGroup's options, from its SelectOption elements (<option>s). */
function radioOptions(options: React.ReactNode): { value: string; label: string; disabled: boolean }[] {
  const out: { value: string; label: string; disabled: boolean }[] = [];
  const walk = (node: React.ReactNode) => {
    if (Array.isArray(node)) node.forEach(walk);
    else if (isValidElement(node)) {
      const given = node.props as { value?: unknown; children?: React.ReactNode; disabled?: boolean };
      if (node.type === "option") out.push({ value: String(given.value ?? ""), label: String(given.children ?? given.value ?? ""), disabled: !!given.disabled });
      else walk(given.children);
    }
  };
  walk(options);
  return out;
}

export function SourceField(props: FieldProps) {
  const form = useContext(FormContext),
    id = useId();
  const [local, setLocal] = useState(props.initial);
  // A FileInput's problem with the file just chosen, before the form checks it.
  const [fileError, setFileError] = useState<string>();
  const input = useRef<
    HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
  >(null);
  const initial = useRef(props.initial);
  const value = props.setBound ? (props.value ?? null) : local;
  const current = useRef(value);
  current.current = value;
  const latest = useRef(props);
  latest.current = props;
  const change = (next: InputValue, fire = true) => {
    current.current = next;
    if (latest.current.setBound) latest.current.setBound(next);
    else setLocal(next);
    form?.update(props.name, next);
    if (fire) latest.current.onChanged?.(next, props.name);
  };
  const signature = JSON.stringify(props.rules);
  useEffect(
    () =>
      form?.register(props.name, {
        rules: latest.current.rules,
        get: () => current.current,
        reset: () => change(initial.current, false),
        focus: () => input.current?.focus(),
      }),
    [form?.register, props.name, signature],
  );
  useEffect(() => {
    form?.update(props.name, value);
  }, [form?.update, props.name, value]);
  const error = form?.data.errors[props.name] ?? fileError,
    describedBy =
      [props.helperText ? id + "-help" : "", error ? id + "-error" : ""]
        .filter(Boolean)
        .join(" ") || undefined;
  const shared = {
    id,
    name: props.name,
    disabled: props.rules.disabled,
    required: props.rules.required,
    "aria-label": props.ariaLabel || (props.label ? undefined : props.name),
    "aria-invalid": !!error,
    "aria-describedby": describedBy,
  };
  const textValue = value === null || isFileValue(value) ? "" : String(value);
  return (
    <div
      {...props.sourceAttributes}
      style={props.appearance}
      className={
        "source-field" +
        (props.kind === "checkbox" ? " source-field-checkbox" : "") +
        (props.toggle ? " source-field-switch" : "")
      }
    >
      {props.kind !== "checkbox" && props.label && (
        <label htmlFor={id}>
          {props.label}
          {props.rules.required ? " *" : ""}
        </label>
      )}
      {props.kind === "checkbox" ? (
        <label htmlFor={id}>
          <input
            {...shared}
            ref={input as React.RefObject<HTMLInputElement>}
            type="checkbox"
            role={props.toggle ? "switch" : undefined}
            checked={!!value}
            onChange={(event) => change(event.target.checked)}
          />
          {props.label && (
            <span>
              {props.label}
              {props.rules.required ? " *" : ""}
            </span>
          )}
        </label>
      ) : props.kind === "file" ? (
        <div className="source-file">
          <input
            {...shared}
            ref={input as React.RefObject<HTMLInputElement>}
            type="file"
            accept={props.accept}
            onChange={(event) => {
              const chosen = event.target.files?.[0];
              event.target.value = "";
              if (!chosen) return;
              // Too big: not read at all, and it says so.
              const max = props.rules.maxSize ?? 5;
              if (chosen.size > max * 1024 * 1024) {
                setFileError(fileProblem({ name: chosen.name, type: chosen.type, size: chosen.size, data: "" }, props.rules.label, "", max));
                return;
              }
              void readFile(chosen).then((next) => {
                setFileError(isFileValue(next) ? fileProblem(next, props.rules.label, props.rules.accept, props.rules.maxSize) : undefined);
                change(next);
              });
            }}
          />
          {isFileValue(value) && (
            <span className="source-file-chosen">
              {value.name} · {fileSize(value.size)}
              {!props.rules.disabled && (
                <button
                  type="button"
                  aria-label="Remove the file"
                  onClick={() => {
                    setFileError(undefined);
                    change(null);
                  }}
                >
                  <MdClose aria-hidden="true" />
                </button>
              )}
            </span>
          )}
        </div>
      ) : props.kind === "radio" ? (
        <div className="source-radios" role="radiogroup" aria-label={props.ariaLabel || props.label}>
          {radioOptions(props.options).map((option) => (
            <label key={option.value}>
              <input
                type="radio"
                name={id}
                value={option.value}
                checked={textValue === option.value}
                disabled={props.rules.disabled || option.disabled}
                onChange={() => change(option.value)}
              />
              <span>{option.label}</span>
            </label>
          ))}
        </div>
      ) : props.type === "range" ? (
        <div className="source-slider">
          <input
            {...shared}
            ref={input as React.RefObject<HTMLInputElement>}
            type="range"
            min={props.rules.min ?? 0}
            max={props.rules.max ?? 100}
            step={props.step && props.step > 0 ? props.step : "any"}
            value={typeof value === "number" ? value : (props.rules.min ?? 0)}
            onChange={(event) => change(Number(event.target.value))}
          />
          <output htmlFor={id}>{typeof value === "number" ? value : (props.rules.min ?? 0)}</output>
        </div>
      ) : props.kind === "select" ? (
        <select
          {...shared}
          ref={input as React.RefObject<HTMLSelectElement>}
          value={textValue}
          onChange={(event) => change(event.target.value)}
        >
          <option value="">{props.placeholder ?? "Choose an option"}</option>
          {props.options}
        </select>
      ) : (
        <div className={"source-field-control" + (props.prefix ? " has-prefix" : "") + (props.suffix ? " has-suffix" : "")}>
          {props.prefix && (
            <span className="source-field-affix is-before" aria-hidden="true">
              {props.prefix}
            </span>
          )}
          {props.rows && props.rows > 1 ? (
            <textarea
              {...shared}
              ref={input as React.RefObject<HTMLTextAreaElement>}
              rows={props.rows}
              placeholder={props.placeholder}
              value={textValue}
              minLength={props.rules.minLength}
              maxLength={props.rules.maxLength}
              onChange={(event) => change(event.target.value)}
            />
          ) : (
            <input
              {...shared}
              ref={input as React.RefObject<HTMLInputElement>}
              type={props.type}
              placeholder={props.placeholder}
              value={textValue}
              minLength={props.rules.minLength}
              maxLength={props.rules.maxLength}
              min={props.rules.min}
              max={props.rules.max}
              step={props.type === "number" ? "any" : undefined}
              onChange={(event) =>
                change(
                  props.type === "number"
                    ? event.target.value === ""
                      ? null
                      : Number.isFinite(event.target.valueAsNumber)
                        ? event.target.valueAsNumber
                        : null
                    : event.target.value,
                )
              }
              onKeyDown={(event) => {
                if (
                  event.key === "Enter" &&
                  !event.nativeEvent.isComposing &&
                  props.onSubmitted
                ) {
                  event.preventDefault();
                  props.onSubmitted(current.current, props.name);
                }
              }}
            />
          )}
          {props.suffix &&
            (props.onSuffixTap ? (
              <button
                type="button"
                className="source-field-affix is-after is-button"
                aria-label={props.suffixLabel}
                disabled={props.rules.disabled}
                onClick={props.onSuffixTap}
              >
                {props.suffix}
              </button>
            ) : (
              <span className="source-field-affix is-after" aria-hidden="true">
                {props.suffix}
              </span>
            ))}
          {props.clearable && textValue && !props.rules.disabled && (
            <button
              type="button"
              aria-label={
                "Clear " + (props.label ?? props.ariaLabel ?? props.name)
              }
              onClick={() => {
                change(props.type === "number" ? null : "");
                input.current?.focus();
              }}
            >
              <MdClose aria-hidden="true" />
            </button>
          )}
        </div>
      )}
      {props.helperText && <small id={id + "-help"}>{props.helperText}</small>}
      {error && (
        <small id={id + "-error"} className="source-field-error" role="alert">
          {error}
        </small>
      )}
    </div>
  );
}
