// The bar's dropdown (a native select can't be styled, and its list is the
// browser's): a button showing the choice, and its list opening upward, as
// the bar is along the bottom of the window. Arrow keys, Home/End, Enter and
// Escape work as in a native select.
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { MdCheck, MdExpandLess } from "react-icons/md";
import { bothWindows } from "../host/portal";
import { Pop } from "./Pop";

export interface BarOption {
  value: string;
  label: string;
  /** Beside the label, quieter: a size, a route. */
  hint?: string;
  /** Options of one group follow one another, under its heading. */
  group?: string;
}

export function BarSelect({
  label,
  value,
  options,
  onChange,
  icon,
  className = "",
  title,
}: {
  /** The accessible name. */
  label: string;
  value: string;
  options: BarOption[];
  onChange: (value: string) => void;
  icon?: ReactNode;
  className?: string;
  title?: string;
}) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const current = options.find((option) => option.value === value);

  const show = () => {
    setActive(Math.max(0, options.findIndex((option) => option.value === value)));
    setOpen(true);
  };
  const choose = (option: BarOption | undefined) => {
    if (!option) return;
    if (option.value !== value) onChange(option.value);
    setOpen(false);
  };

  // Closes on a press elsewhere (in either window: the page's, in a device,
  // or the one around it), or when the window loses focus to the device.
  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      const path = event.composedPath();
      if (!path.includes(root.current as EventTarget) && !path.includes(list.current as EventTarget)) setOpen(false);
    };
    const away = () => setOpen(false);
    bothWindows.addEventListener("pointerdown", outside, true);
    window.addEventListener("blur", away);
    return () => {
      bothWindows.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("blur", away);
    };
  }, [open]);
  useEffect(() => {
    if (open) list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  const keyDown = (event: KeyboardEvent) => {
    event.stopPropagation();
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(event.key)) {
        event.preventDefault();
        show();
      }
      return;
    }
    if (event.key === "Escape" || event.key === "Tab") {
      if (event.key === "Escape") event.preventDefault();
      setOpen(false);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => (index + (event.key === "ArrowDown" ? 1 : -1) + options.length) % Math.max(1, options.length));
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      setActive(event.key === "Home" ? 0 : options.length - 1);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      choose(options[active]);
    }
  };

  let lastGroup: string | undefined;
  return (
    <div className={"duet-bar-select " + className} ref={root}>
      <button
        type="button"
        className="duet-bar-select-button"
        role="combobox"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        title={title}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={keyDown}
      >
        {icon}
        <span className="duet-bar-select-value">{current?.label ?? value}</span>
        {current?.hint && <small>{current.hint}</small>}
        <MdExpandLess aria-hidden="true" className={"duet-bar-select-chevron" + (open ? " is-open" : "")} />
      </button>
      {open && (
        <Pop anchor={root} className="duet-bar-select-list" ref={list} id={id} role="listbox" aria-label={label} onKeyDown={keyDown}>
          {options.map((option, index) => {
            const heading = option.group !== lastGroup ? option.group : undefined;
            lastGroup = option.group;
            const selected = option.value === value;
            return (
              <div key={option.value} role="presentation">
                {heading && (
                  <div className="duet-bar-select-group" role="presentation">
                    {heading}
                  </div>
                )}
                <div
                  role="option"
                  data-index={index}
                  aria-selected={selected}
                  className={"duet-bar-select-option" + (index === active ? " is-active" : "")}
                  onMouseEnter={() => setActive(index)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(option)}
                >
                  <MdCheck aria-hidden="true" className={selected ? "" : "is-hidden"} />
                  <span>{option.label}</span>
                  {option.hint && <small>{option.hint}</small>}
                </div>
              </div>
            );
          })}
        </Pop>
      )}
    </div>
  );
}
