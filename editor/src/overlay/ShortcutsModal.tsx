// The editor's shortcuts, from the button at the top right (or Ctrl+/): each
// one the editor handles (App's onKey, onClick, onDown, onDouble, onMenu,
// CodePanel's save), in the dialog Docs uses.
import type { KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { MdClose } from "react-icons/md";
import { portalRoot } from "../host/portal";

const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const CTRL = mac ? "⌘" : "Ctrl";
const ALT = mac ? "⌥" : "Alt";

interface Shortcut {
  keys: string[];
  does: string;
}

function groups(inDevice: boolean): { title: string; shortcuts: Shortcut[] }[] {
  return [
    {
      title: "Panels",
      shortcuts: [
        { keys: ["E"], does: "Inspect on or off" },
        { keys: ["K"], does: "Ask Claude" },
        { keys: ["C"], does: "Code" },
        { keys: ["T"], does: "Widget tree" },
        inDevice ? { keys: ["P"], does: "Pages" } : { keys: ["D"], does: "Devices" },
        { keys: ["?"], does: "Docs" },
        { keys: [CTRL, "/"], does: "These shortcuts" },
      ],
    },
    {
      title: "On the page",
      shortcuts: [
        { keys: ["Click"], does: "Select a widget (while inspecting)" },
        { keys: [CTRL, "Click"], does: "Select a widget, and start inspecting if you weren't" },
        { keys: ["Shift", "Click"], does: "Add to the selection, or take it out" },
        { keys: [ALT, "Click"], does: "Select the widget it's in" },
        { keys: [CTRL, "Drag"], does: "Move the selected widget" },
        { keys: ["Double-click"], does: "Edit its text in place, or resize it" },
        { keys: ["Right-click"], does: "The widget's menu" },
        { keys: [CTRL, "Right-click"], does: "Its properties" },
        { keys: ["Delete"], does: "Delete what's selected" },
        { keys: ["Esc"], does: "Close the menu or properties, then clear the selection" },
      ],
    },
    {
      title: "Changes",
      shortcuts: [
        { keys: [CTRL, "Z"], does: "Undo" },
        { keys: [CTRL, "Shift", "Z"], does: "Redo" },
        { keys: [CTRL, "Y"], does: "Redo" },
      ],
    },
    {
      title: "Code and Claude",
      shortcuts: [
        { keys: [CTRL, "S"], does: "Save the file in the code editor" },
        { keys: ["Middle-click"], does: "Close a code tab" },
        { keys: ["Enter"], does: "Send a request to Claude" },
        { keys: ["Shift", "Enter"], does: "A new line in a request" },
      ],
    },
  ];
}

export function ShortcutsModal({ onClose, inDevice }: { onClose(): void; inDevice: boolean }) {
  const keyDown = (event: KeyboardEvent) => {
    // Keys typed here are the dialog's, not the page's shortcuts.
    event.stopPropagation();
    if (event.key === "Escape" || ((event.ctrlKey || event.metaKey) && event.key === "/")) {
      event.preventDefault();
      onClose();
    }
  };
  return createPortal(
    <div
      className="duet-pages-layer"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="duet-pages duet-shortcuts" role="dialog" aria-modal="true" aria-label="Shortcuts" tabIndex={-1} onKeyDown={keyDown} ref={(box) => box?.focus()}>
        <header className="duet-pages-head">
          <strong className="duet-data-title">Shortcuts</strong>
          <span className="duet-code-spacer" />
          <button type="button" className="duet-pages-close" aria-label="Close" title="Close (Esc)" onClick={onClose}>
            <MdClose aria-hidden="true" />
          </button>
        </header>
        <div className="duet-shortcuts-body">
          {groups(inDevice).map((group) => (
            <section key={group.title}>
              <h3>{group.title}</h3>
              <dl>
                {group.shortcuts.map((shortcut) => (
                  <div key={shortcut.keys.join("+") + shortcut.does}>
                    <dt>
                      {shortcut.keys.map((key, index) => (
                        <kbd key={index}>{key}</kbd>
                      ))}
                    </dt>
                    <dd>{shortcut.does}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </div>
    </div>,
    portalRoot(),
  );
}
