import { useRef, useState, useEffect, useMemo } from "react";
import { MdDragIndicator, MdRemove, MdClose, MdViewSidebar, MdCropSquare } from "react-icons/md";
import { previewAddress } from "../../../../lib/studio/previewRoute";
import { analyzeComponents, analyzeLib } from "../../../../lib/studio/languageService";
import { sourcePreviewAdapter } from "../../../../lib/studio/previewAdapter";
import { previewChannel, type DetachedPreviewState, type PreviewMessage, GONE_AFTER_MS, previewKey, PING_EVERY_MS, type LiveMethod, LIVE_METHODS } from "../../../../lib/studio/previewChannel";
import { componentReferences } from "../../../../lib/studio/projectComponents";
import { setActiveProjectConfig } from "../../../../lib/studio/projectConfig";
import { platform } from "../../../../platform";
import { type LiveData } from "../../../../components/studio/livePreviewContext";
import { LivePreviewContext } from "../../../constants/studio/live-preview-context/index";
import { PreviewPane } from "../../../../components/studio/PreviewPane";
import PreviewToolbar from "../../../../components/studio/PreviewToolbar";
import { StorefrontPreviewProvider } from "../../../../components/studio/StorefrontPreview";
import type { Outgoing } from "../../../../components/studio/DetachedPreview";
import { WindowResizeCorner } from "../window-resize-corner/WindowResizeCorner";

/**
 * A project's preview in its own window (src/lib/studio/previewChannel.ts).
 * It draws what the editor sends, works out the same analysis the editor
 * would, and hands anything the person does back to the editor: the editor
 * stays the one place the project changes.
 */
export function DetachedPreview({ projectId }: { projectId: string }) {
  // Made per mount (React may mount, unmount and mount again), since a closed
  // channel can't be posted to.
  const channel = useRef<ReturnType<typeof previewChannel> | null>(null);
  const [state, setState] = useState<DetachedPreviewState | null>(null);
  const [gone, setGone] = useState(false);
  const calls = useRef(new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>());
  const nextCall = useRef(1);

  const send = (message: Outgoing) => channel.current?.post({ ...message, from: "preview" } as PreviewMessage);

  useEffect(() => {
    const open = previewChannel(projectId);
    channel.current = open;
    const post = (message: Outgoing) => open.post({ ...message, from: "preview" } as PreviewMessage);
    // The editor pings while it has this window; if that stops (its tab was
    // closed, it crashed), the window goes too.
    let heard = Date.now();
    const watch = window.setInterval(() => {
      if (Date.now() - heard < GONE_AFTER_MS) return;
      setGone(true);
      void platform().closeWindow(previewKey(projectId));
    }, PING_EVERY_MS);
    const stop = open.listen((message) => {
      heard = Date.now();
      if (message.type === "state") setState(message.state);
      else if (message.type === "ping") post({ type: "pong" });
      else if (message.type === "closing") {
        setGone(true);
        void platform().closeWindow(previewKey(projectId));
      } else if (message.type === "result") {
        const call = calls.current.get(message.id);
        calls.current.delete(message.id);
        if (message.ok) call?.resolve(message.value);
        else call?.reject(new Error(message.error));
      }
    });
    // Ask for the project now (and again after a reload).
    post({ type: "ready" });
    // Closing this window (or reloading it) tells the editor, which shows its
    // own preview again. If this never arrives, its pings go unanswered.
    const leaving = () => post({ type: "closed" });
    window.addEventListener("pagehide", leaving);
    return () => {
      window.clearInterval(watch);
      window.removeEventListener("pagehide", leaving);
      stop();
      open.close();
      if (channel.current === open) channel.current = null;
    };
  }, [projectId]);

  useEffect(() => {
    if (state) document.title = `${state.projectName} · Preview`;
  }, [state?.projectName]);

  // Live storefront data: its values from the editor, its functions run there.
  const live = useMemo<LiveData | null>(() => {
    if (!state?.live) return null;
    const call =
      (method: LiveMethod) =>
      (...args: unknown[]) =>
        new Promise((resolve, reject) => {
          const id = nextCall.current++;
          calls.current.set(id, { resolve, reject });
          channel.current?.post({ from: "preview", type: "call", id, method, args });
        });
    const functions = Object.fromEntries(LIVE_METHODS.map((method) => [method, call(method)]));
    return { ...(state.live as object), ...functions } as unknown as LiveData;
  }, [state?.live]);

  // The same analysis the editor runs (StudioWorkspace), from the same sources.
  const registry = useMemo(() => {
    setActiveProjectConfig(state?.config);
    return componentReferences(state?.componentSources);
  }, [state?.componentSources, state?.config]);
  const lib = useMemo(() => analyzeLib(state?.libSource), [state?.libSource]);
  const analysis = useMemo(
    () => (state ? sourcePreviewAdapter.analyze(state.previewSource, registry, undefined, {}, lib) : null),
    [state?.previewSource, registry, lib],
  );
  const shellAnalysis = useMemo(
    () => (state?.shellSource ? sourcePreviewAdapter.analyze(state.shellSource, registry, undefined, {}, lib) : undefined),
    [state?.shellSource, registry, lib],
  );
  const components = useMemo(() => analyzeComponents(state?.componentSources, lib), [state?.componentSources, lib]);

  if (gone) return <p className="studio-detached-message">The project was closed.</p>;
  if (!state || !analysis) {
    return (
      <p className="studio-detached-message" role="status">
        Waiting for the editor… Keep the project open in Studio.
      </p>
    );
  }

  // Desktop: a frameless, see-through window, so the page draws the frame's
  // parts itself: the grip moves it, then minimize, close and a resize corner.
  const frame = platform().windowControls;
  const dock = () => {
    send({ type: "closed" });
    void platform().closeWindow(previewKey(projectId));
  };

  return (
    <div className={"studio-detached-preview" + (frame ? " is-frameless is-browser" : "")}>
      <div
        className="studio-preview-float-bar"
        // Desktop: double-clicking the bar fills the screen, as a browser's does.
        onDoubleClick={(event) => {
          if (frame && !(event.target as Element).closest("button, select, input, a, [role=switch]")) void frame.toggleMaximize();
        }}
        // Desktop: the bar's empty space moves the window, not only its grip.
        onPointerDown={(event) => {
          if (!frame || event.button !== 0 || event.detail > 1) return;
          if ((event.target as Element).closest("button, select, input, a, [role=switch]")) return;
          void frame.startMoving();
        }}
      >
        <PreviewToolbar
          settings={state.settings}
          inspect={state.selectElements}
          onInspectChange={(value) => send({ type: "inspect", value })}
          onChange={(patch) => send({ type: "settings", patch })}
          leading={
            frame && (
              <button
                type="button"
                className="studio-icon-button studio-preview-grip"
                aria-label="Move preview"
                title="Drag to move the preview"
                onPointerDown={(event) => {
                  if (event.button === 0) void frame.startMoving();
                }}
              >
                <MdDragIndicator />
              </button>
            )
          }
          trailing={
            frame && (
              <>
                <button type="button" className="studio-icon-button" aria-label="Minimize preview" title="Minimize" onClick={() => void frame.minimize()}>
                  <MdRemove />
                </button>
                <button
                  type="button"
                  className="studio-icon-button"
                  aria-label="Maximize preview"
                  title="Fill the screen, or back to its size (or double-click the bar)"
                  onClick={() => void frame.toggleMaximize()}
                >
                  <MdCropSquare />
                </button>
                <button type="button" className="studio-icon-button" aria-label="Close the preview window" title="Close (the preview goes back into the editor)" onClick={dock}>
                  <MdClose />
                </button>
              </>
            )
          }
        >
          <button
            type="button"
            className="studio-icon-button"
            aria-label="Dock the preview back in the editor"
            title="Back into the editor"
            onClick={dock}
          >
            <MdViewSidebar />
          </button>
        </PreviewToolbar>
      </div>
      <div className="studio-preview-pane">
        <LivePreviewContext.Provider value={live}>
          <StorefrontPreviewProvider
            navigate={(pageId, params) => send({ type: "navigate", pageId, params })}
            currentPage={state.currentPage}
            pages={state.pages}
            routeParams={state.routeParams}
            enabled={!!state.pages}
          >
            <PreviewPane
              documentId={state.documentId}
              pageData={state.pages?.find((page) => page.id === state.documentId)?.data}
              selectedSource={state.selectedSource}
              selectElements={state.selectElements}
              onSelectSource={(selection) => send({ type: "select", selection })}
              onOpenComponentAt={(origins) => send({ type: "open-component", origins })}
              analysis={analysis}
              shellAnalysis={shellAnalysis}
              settings={state.settings}
              pageKey={state.pageKey}
              components={components}
              componentVariants={state.componentVariants}
              config={state.config}
              // Desktop: the window is the browser, sized as you make it: no
              // device frame, the page's address in a browser bar.
              frameless={!!frame}
              browser={frame ? true : undefined}
              address={previewAddress(state.pages?.find((page) => page.id === state.currentPage?.id) ?? state.currentPage, state.routeParams)}
            />
          </StorefrontPreviewProvider>
        </LivePreviewContext.Provider>
      </div>
      {frame && <WindowResizeCorner resizeTo={frame.resizeTo} />}
    </div>
  );
}

export default DetachedPreview;
