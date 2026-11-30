import { useRef, useState, useEffect } from "react";
import { panelWindowChannel, type DetachedPanelState, type PanelTab, type PanelToEditor, panelKey, type EditorToPanel } from "../../../../lib/studio/panelChannel";
import { GONE_AFTER_MS, PING_EVERY_MS } from "../../../../lib/studio/previewChannel";
import { platform } from "../../../../platform";
import { moveWindowFrom } from "../../../functions/desktop-title-bar/index";
import { FlutterRunOutput } from "../../../../components/studio/FlutterRunPanel";
import ProblemsPanel from "../../../../components/studio/ProblemsPanel";
import { WindowResizeCorner } from "../window-resize-corner/WindowResizeCorner";

export function DetachedPanel({ projectId }: { projectId: string }) {
  // The desktop window has no title bar of its own: the tabs are its header.
  const frame = platform().windowFrame;
  // Its size, set by the page's corner (the window has no OS frame to drag).
  const controls = platform().windowControls;
  // One per mount (StrictMode mounts twice; a closed channel can't post).
  const channel = useRef<ReturnType<typeof panelWindowChannel>>();
  const [state, setState] = useState<DetachedPanelState>();
  const [tab, setTab] = useState<PanelTab>();

  useEffect(() => {
    const own = panelWindowChannel(projectId);
    channel.current = own;
    let heard = Date.now();
    const post = (message: PanelToEditor) => own.post(message);
    const closeWindow = () => {
      if (platform().windowFrame) void platform().closeWindow(panelKey(projectId)).catch(() => window.close());
      else window.close();
    };
    const stop = own.listen((message: EditorToPanel) => {
      heard = Date.now();
      if (message.type === "state") {
        setState(message.state);
        setTab(message.state.tab);
      } else if (message.type === "ping") post({ from: "panel", type: "pong" });
      else if (message.type === "closing") closeWindow();
    });
    post({ from: "panel", type: "ready" });
    // The editor gone without a word (its window crashed or was killed).
    const watch = window.setInterval(() => {
      if (Date.now() - heard > GONE_AFTER_MS + PING_EVERY_MS) closeWindow();
    }, PING_EVERY_MS);
    const closed = () => post({ from: "panel", type: "closed" });
    window.addEventListener("pagehide", closed);
    return () => {
      window.removeEventListener("pagehide", closed);
      window.clearInterval(watch);
      stop();
      own.close();
      if (channel.current === own) channel.current = undefined;
    };
  }, [projectId]);

  useEffect(() => {
    if (state) document.title = state.project.name + " · Output";
  }, [state?.project.name]);

  if (!state || !tab)
    return (
      <div className={"studio-panel-window" + (controls ? " is-frameless" : "")}>
        <p className="studio-panel-waiting">Waiting for the editor…</p>
      </div>
    );

  // Put back: the editor shows the panel again (it hears this at once, not
  // when its heartbeat notices the window gone), and this window closes.
  const putBack = () => {
    channel.current?.post({ from: "panel", type: "closed" });
    if (frame) void platform().closeWindow(panelKey(projectId)).catch(() => window.close());
    else window.close();
  };

  return (
    // On the desktop the window is frameless and see-through: this is the
    // panel exactly as it floats in the editor (rounded, its own ✕, no OS
    // frame or menu), its tab bar the grip and the corner resizing it.
    <div className={"studio-panel-window" + (controls ? " is-frameless" : "")}>
      <ProblemsPanel
        tab={tab}
        project={{ ...state.project, source: state.source }}
        analysis={{ diagnostics: state.diagnostics }}
        onReveal={(range) => channel.current?.post({ from: "panel", type: "reveal", from_: range.from, to: range.to })}
        onTab={(next) => {
          setTab(next);
          channel.current?.post({ from: "panel", type: "tab", tab: next });
        }}
        onClose={putBack}
        closeLabel="Put the panel back in the editor"
        windowBar={frame ? { onPointerDown: (event) => moveWindowFrom(event, frame) } : undefined}
        run={platform().flutter ? <FlutterRunOutput project={state.project} /> : undefined}
      />
      {controls && <WindowResizeCorner resizeTo={controls.resizeTo} className="studio-panel-window-resize" />}
    </div>
  );
}
