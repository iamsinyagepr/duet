import { useMemo, useRef, useEffect } from "react";
import { type DetachedPreviewState, editorChannel, type LiveSnapshot, type EditorMessage, type PreviewMessage, LIVE_METHODS, GONE_AFTER_MS, PING_EVERY_MS, previewKey } from "../../../../lib/studio/previewChannel";
import type { SourceSelection } from "../../../../lib/studio/sourceTree";
import type { PreviewSettings } from "../../../../lib/studio/types";
import { platform } from "../../../../platform";
import { useLivePreview } from "../../../functions/studio/live-preview-context/index";
import { pendingClose } from "../../../functions/studio/detached-preview-bridge/index";
import { FIRST_WORD_MS } from "../../../constants/studio/detached-preview-bridge/index";

/**
 * The editor's side of a detached preview (DetachedPreview.tsx): mounted while
 * the preview is in its own window, inside the editor's live data provider.
 * It sends the window what to draw whenever that changes, does what the
 * window asks, and closes it when the project closes (this unmounts).
 */
export function DetachedPreviewBridge({
  projectId,
  state,
  onSelect,
  onOpenComponent,
  onNavigate,
  onSettings,
  onInspect,
  onClosed,
}: {
  projectId: string;
  /** Everything but live data, which is read here. */
  state: Omit<DetachedPreviewState, "live">;
  onSelect(selection: SourceSelection): void;
  onOpenComponent(origins: SourceSelection[]): void;
  onNavigate(pageId: string, params?: Record<string, string>): void;
  onSettings(patch: Partial<PreviewSettings>): void;
  onInspect(value: boolean): void;
  /** The window went away (docked, closed, or stopped answering). */
  onClosed(): void;
}) {
  const live = useLivePreview();
  const channel = useMemo(() => editorChannel(projectId), [projectId]);

  const snapshot = useMemo<LiveSnapshot | null>(
    () =>
      live && {
        connection: live.connection,
        mode: live.mode,
        status: live.status,
        error: live.error,
        apiError: live.apiError,
        store: live.store,
        menu: live.menu,
        cuisines: live.cuisines,
        deliveryOptions: live.deliveryOptions,
        products: live.products,
        stores: live.stores,
      },
    [live],
  );
  const full = useMemo<DetachedPreviewState>(() => ({ ...state, live: snapshot }), [state, snapshot]);

  // The latest of everything, for the listener below (set up once).
  const latest = useRef({ full, live, onSelect, onOpenComponent, onNavigate, onSettings, onInspect, onClosed });
  latest.current = { full, live, onSelect, onOpenComponent, onNavigate, onSettings, onInspect, onClosed };

  useEffect(() => {
    channel.post({ from: "editor", type: "state", state: full });
  }, [channel, full]);

  useEffect(() => {
    // Mounted again straight after an unmount (React's StrictMode does this to
    // every effect): that unmount wasn't the end, so its close is cancelled.
    window.clearTimeout(pendingClose.get(projectId));
    pendingClose.delete(projectId);
    const post = (message: EditorMessage) => channel.post(message);
    let answered = Date.now();
    let heard = false;
    const stop = channel.listen((message: PreviewMessage) => {
      const now = latest.current;
      answered = Date.now();
      heard = true;
      switch (message.type) {
        case "ready":
          post({ from: "editor", type: "state", state: now.full });
          break;
        case "select":
          now.onSelect(message.selection);
          break;
        case "open-component":
          now.onOpenComponent(message.origins);
          break;
        case "navigate":
          now.onNavigate(message.pageId, message.params);
          break;
        case "settings":
          now.onSettings(message.patch);
          break;
        case "inspect":
          now.onInspect(message.value);
          break;
        case "call": {
          const method = now.live && LIVE_METHODS.includes(message.method) ? now.live[message.method] : undefined;
          if (typeof method !== "function") {
            post({ from: "editor", type: "result", id: message.id, ok: false, error: "Live data isn't available." });
            break;
          }
          Promise.resolve()
            .then(() => (method as (...args: unknown[]) => unknown).apply(now.live, message.args))
            .then(
              (value) => post({ from: "editor", type: "result", id: message.id, ok: true, value }),
              (error: unknown) =>
                post({ from: "editor", type: "result", id: message.id, ok: false, error: error instanceof Error ? error.message : String(error) }),
            );
          break;
        }
        case "closed":
          now.onClosed();
          break;
      }
    });
    // Still there? A window closed from its title bar may not say so. Until it
    // has said anything at all it's still loading, which can take a while.
    const ping = window.setInterval(() => {
      if (Date.now() - answered > (heard ? GONE_AFTER_MS : FIRST_WORD_MS)) latest.current.onClosed();
      else post({ from: "editor", type: "ping" });
    }, PING_EVERY_MS);
    // Leaving the project, or this editor closing, closes the preview too.
    const close = () => {
      post({ from: "editor", type: "closing" });
      void platform().closeWindow(previewKey(projectId)).catch(() => {});
    };
    window.addEventListener("pagehide", close);
    return () => {
      window.removeEventListener("pagehide", close);
      window.clearInterval(ping);
      stop();
      // On the next tick, unless this mounts again first (see the top).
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

export default DetachedPreviewBridge;
