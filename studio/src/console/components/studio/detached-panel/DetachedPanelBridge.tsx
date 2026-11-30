import { useMemo, useRef, useEffect } from "react";
import { type DetachedPanelState, type PanelTab, editorPanelChannel, type EditorToPanel, type PanelToEditor, panelKey } from "../../../../lib/studio/panelChannel";
import { GONE_AFTER_MS, PING_EVERY_MS } from "../../../../lib/studio/previewChannel";
import { platform } from "../../../../platform";
import type { SourceRange } from "../../../../components/studio/CdslEditor";
import { pendingClose } from "../../../functions/studio/detached-panel/index";
import { FIRST_WORD_MS } from "../../../constants/studio/detached-panel/index";

/**
 * The editor's side of the output panel in its own window: mounted while the
 * panel is detached. Sends the window what to show whenever it changes, does
 * what the window asks (reveal a problem's source, switch tab), and closes it
 * when the project closes (this unmounts).
 */
export function DetachedPanelBridge({
  projectId,
  state,
  onReveal,
  onTab,
  onClosed,
}: {
  projectId: string;
  state: DetachedPanelState;
  onReveal(range: SourceRange): void;
  onTab(tab: PanelTab): void;
  /** The window went away (put back, closed, or stopped answering). */
  onClosed(): void;
}) {
  const channel = useMemo(() => editorPanelChannel(projectId), [projectId]);
  const latest = useRef({ state, onReveal, onTab, onClosed });
  latest.current = { state, onReveal, onTab, onClosed };

  useEffect(() => {
    channel.post({ from: "editor", type: "state", state });
  }, [channel, state]);

  useEffect(() => {
    // Mounted again straight after an unmount (StrictMode): that wasn't the end.
    window.clearTimeout(pendingClose.get(projectId));
    pendingClose.delete(projectId);
    const post = (message: EditorToPanel) => channel.post(message);
    let answered = Date.now();
    let heard = false;
    const stop = channel.listen((message: PanelToEditor) => {
      answered = Date.now();
      heard = true;
      const now = latest.current;
      switch (message.type) {
        case "ready":
          post({ from: "editor", type: "state", state: now.state });
          break;
        case "reveal":
          now.onReveal({ from: message.from_, to: message.to, nonce: Date.now() });
          break;
        case "tab":
          now.onTab(message.tab);
          break;
        case "closed":
          now.onClosed();
          break;
      }
    });
    // Still there? A window closed from its title bar may not say so.
    const ping = window.setInterval(() => {
      if (Date.now() - answered > (heard ? GONE_AFTER_MS : FIRST_WORD_MS)) latest.current.onClosed();
      else post({ from: "editor", type: "ping" });
    }, PING_EVERY_MS);
    // Leaving the project, or this editor closing, closes the panel too.
    const close = () => {
      post({ from: "editor", type: "closing" });
      void platform().closeWindow(panelKey(projectId)).catch(() => {});
    };
    window.addEventListener("pagehide", close);
    return () => {
      window.removeEventListener("pagehide", close);
      window.clearInterval(ping);
      stop();
      pendingClose.set(
        projectId,
        window.setTimeout(() => {
          pendingClose.delete(projectId);
          close();
          channel.close();
        }, 0),
      );
    };
  }, [channel, projectId]);

  return null;
}
