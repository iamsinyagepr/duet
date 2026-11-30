import { SHORTCUTS, type Shortcut } from "../../../../lib/studio/shortcuts";
import { StudioDialog } from "../../../../components/studio/StudioChrome";
import { GROUPS, mac } from "../../../constants/studio/shortcuts-drawer/index";
import { Keys } from "./Keys";

/** Every Studio shortcut, from the same list the key handler uses (or another editor's list, in its own groups). */
export function ShortcutsDrawer({
  onClose,
  shortcuts = SHORTCUTS,
  groups = GROUPS,
}: {
  onClose: () => void;
  shortcuts?: Shortcut<string>[];
  groups?: Shortcut["group"][];
}) {
  return (
    <StudioDialog
      title="Keyboard shortcuts"
      description={mac ? "⌘ is Ctrl on Windows and Linux." : "On a Mac, use ⌘ where it says Ctrl."}
      onClose={onClose}
      className="studio-shortcuts-drawer"
    >
      <div className="studio-shortcuts">
        {groups.map((group) => (
          <section key={group} aria-label={group}>
            <h3>{group}</h3>
            <dl>
              {shortcuts.filter((item) => item.group === group).map((item) => (
                <div key={item.label + item.keys.join("+")} className="studio-shortcut">
                  <dt>
                    {item.label}
                    {item.note && <small>{item.note}</small>}
                  </dt>
                  <dd>
                    <Keys keys={item.keys} />
                    {item.alternative && (
                      <>
                        <span className="studio-shortcut-or">or</span>
                        <Keys keys={item.alternative} />
                      </>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </StudioDialog>
  );
}

export default ShortcutsDrawer;
