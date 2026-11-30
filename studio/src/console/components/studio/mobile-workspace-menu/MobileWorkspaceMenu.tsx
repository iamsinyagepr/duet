import { createPortal } from "react-dom";
import { type RefObject, useState, useRef, useId, useLayoutEffect, useEffect } from "react";
import { MdMoreVert } from "react-icons/md";
import type { MobileWorkspaceAction } from "../../../../components/studio/MobileWorkspaceMenu";

export function MobileWorkspaceMenu({
  actions,
  triggerRef,
}: {
  actions: MobileWorkspaceAction[];
  triggerRef: RefObject<HTMLButtonElement>;
}) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({
    top: 0,
    left: 12,
    maxHeight: 400,
  });
  const menuRef = useRef<HTMLDivElement>(null);
  const id = useId();
  function close(restoreFocus = false) {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  }
  useLayoutEffect(() => {
    if (!open) return;
    function place() {
      const anchor = triggerRef.current?.getBoundingClientRect();
      if (!anchor) return;
      const width = Math.min(280, innerWidth - 24);
      setPosition({
        top: anchor.bottom + 8,
        left: Math.max(
          12,
          Math.min(anchor.right - width, innerWidth - width - 12),
        ),
        maxHeight: Math.max(80, innerHeight - anchor.bottom - 24),
      });
    }
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open, triggerRef]);
  useEffect(() => {
    if (!open) return;
    menuRef.current
      ?.querySelector<HTMLButtonElement>("button:not(:disabled)")
      ?.focus();
    const outside = (event: PointerEvent) => {
      if (
        !menuRef.current?.contains(event.target as Node) &&
        !triggerRef.current?.contains(event.target as Node)
      )
        setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open, triggerRef]);
  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="studio-mobile-actions-trigger"
        aria-label="Project actions"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        Actions <MdMoreVert aria-hidden="true" />
      </button>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            id={id}
            role="menu"
            aria-label="Project actions"
            className="studio-mobile-actions-menu"
            style={position}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                close(true);
              } else if (event.key === "Tab") close(true);
              else if (
                ["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)
              ) {
                event.preventDefault();
                const items = [
                  ...event.currentTarget.querySelectorAll<HTMLButtonElement>(
                    "button:not(:disabled)",
                  ),
                ];
                const current = items.indexOf(
                  document.activeElement as HTMLButtonElement,
                );
                const next =
                  event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? items.length - 1
                      : (current +
                          (event.key === "ArrowDown" ? 1 : -1) +
                          items.length) %
                        items.length;
                items[next]?.focus();
              }
            }}
          >
            {actions.map((action) => (
              <button
                key={action.label}
                type="button"
                role={
                  action.checked === undefined ? "menuitem" : "menuitemradio"
                }
                aria-checked={action.checked}
                disabled={action.disabled}
                onClick={() => {
                  close(true);
                  action.onSelect();
                }}
              >
                {action.icon}
                <span>{action.label}</span>
                {action.checked && <small aria-hidden="true">✓</small>}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}

export default MobileWorkspaceMenu;
