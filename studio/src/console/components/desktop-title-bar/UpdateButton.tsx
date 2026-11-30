import { useEffect, useState } from "react";
import { platform } from "../../../platform";

/**
 * "Restart to update", once a newer desktop app has downloaded in the
 * background (platform updates: src-tauri/src/updates.rs). Nothing until
 * then, and nothing on the web.
 */
export function UpdateButton() {
  const updates = platform().updates;
  const [version, setVersion] = useState<string | null>(null);
  const [restarting, setRestarting] = useState(false);
  useEffect(() => {
    if (!updates) return;
    let stop: (() => void) | undefined;
    let gone = false;
    void updates.ready().then((ready) => !gone && ready && setVersion(ready));
    void updates.onReady((ready) => setVersion(ready)).then((unsubscribe) => {
      if (gone) unsubscribe();
      else stop = unsubscribe;
    });
    return () => {
      gone = true;
      stop?.();
    };
  }, [updates]);
  if (!updates || !version) return null;
  return (
    <button
      type="button"
      className="desktop-titlebar-update"
      title={`Version ${version} is ready: restart to use it`}
      disabled={restarting}
      onClick={() => {
        setRestarting(true);
        updates.apply().catch(() => setRestarting(false));
      }}
    >
      {restarting ? "Restarting…" : "Restart to update"}
    </button>
  );
}
