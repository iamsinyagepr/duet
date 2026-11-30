import { useState, useRef, useEffect } from "react";
import { MdPhoneAndroid, MdOutlineFolderOpen, MdTune, MdExpandMore, MdStorage, MdSync } from "react-icons/md";
import { useFlutterRun, useFlutterTarget, findDevices } from "../../../../lib/studio/flutterRuns";
import type { StudioProject } from "../../../../lib/studio/types";
import { bareUrl } from "../../../../lib/instances";
import { platform } from "../../../../platform";
import StudioContextMenu, { type MenuItem } from "../../../../components/studio/StudioContextMenu";
import { useFlutterStatus, useRunInstance, active } from "../../../functions/studio/flutter-run-panel/index";
import { PHASE_TEXT } from "../../../constants/studio/flutter-run-panel/index";

/** The output panel's Run tab: the data and devices, live updates, and the log. */
export function FlutterRunOutput({ project }: { project: StudioProject }) {
  const run = useFlutterRun(project.id);
  const [target, setTarget] = useFlutterTarget(project.id);
  const status = useFlutterStatus();
  const { ready, instance, choose } = useRunInstance(project.id);
  const [searching, setSearching] = useState(false);
  const [note, setNote] = useState("");
  const [menu, setMenu] = useState<{ x: number; y: number }>();
  const log = useRef<HTMLPreElement>(null);
  const following = useRef(true);

  // The log follows new output, unless it's been scrolled back to read.
  useEffect(() => {
    if (following.current && log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [run.lines.length]);

  if (status && !status.found)
    return (
      <div role="alert" className="studio-run-output">
        <p>
          <strong>Flutter isn't installed, or isn't on PATH.</strong> Install the Flutter SDK, add its <code>bin</code> folder to
          PATH, then restart the app.{" "}
          <button type="button" className="underline" onClick={() => void platform().openExternal("https://docs.flutter.dev/get-started/install")}>
            How to install Flutter
          </button>
        </p>
      </div>
    );

  const exitedBadly = run.phase === "ended" && run.exit && !run.exit.stopped && run.exit.code !== 0;
  const busy = active(run.phase);
  const search = () => {
    setSearching(true);
    setNote("");
    void findDevices()
      .then((devices) => {
        if (devices.length) setTarget({ device: devices[0].id });
        setNote(
          devices.length
            ? `Found ${devices.length} Android ${devices.length === 1 ? "device" : "devices"}: pick it beside Run.`
            : "No Android device found. Connect a phone by USB with USB debugging on, or start an emulator.",
        );
      })
      .catch((problem) => setNote(problem instanceof Error ? problem.message : String(problem)))
      .finally(() => setSearching(false));
  };
  const live = target.live !== false;
  // Everything the run can be set to, in one menu: which data, devices, live
  // updates and the project's folder.
  const items: MenuItem[] = [
    {
      section: "Data",
      label: "Sample data",
      icon: <MdStorage />,
      hint: instance ? undefined : "✓",
      disabled: busy,
      title: busy ? "Stop the app to change its data" : undefined,
      onSelect: () => choose(""),
    },
    ...ready.map(({ business, instance: item }) => ({
      label: `${item.name} · ${business.name}`,
      icon: <MdStorage />,
      hint: instance?.id === item.id ? "✓" : bareUrl(item.url!),
      disabled: busy,
      title: busy ? "Stop the app to change its data" : bareUrl(item.url!),
      onSelect: () => choose(item.id),
    })),
    {
      section: "Device",
      label: searching ? "Searching…" : "Find Android devices",
      icon: <MdPhoneAndroid />,
      disabled: searching || busy,
      title: "Look for Android phones connected by USB (with USB debugging on) and running emulators",
      onSelect: search,
    },
    {
      section: "While running",
      label: "Update the app as I edit",
      icon: <MdSync />,
      hint: live ? "On" : "Off",
      onSelect: () => setTarget({ live: !live }),
    },
    {
      label: "Open project folder",
      icon: <MdOutlineFolderOpen />,
      disabled: !run.folder,
      title: run.folder ?? "Run the project once to create its folder",
      onSelect: () => void platform().flutter?.openFolder(project.id),
    },
  ];
  return (
    <div className="studio-run-output">
      <div className="studio-run-head">
        <p role="status" className="studio-run-status">
          {exitedBadly
            ? `flutter ${run.exit!.step} ended with exit code ${run.exit!.code ?? "unknown"}. See the output below.`
            : PHASE_TEXT[run.phase]}
          {run.phase === "ready" && run.reloadedAt && ` Last update ${new Date(run.reloadedAt).toLocaleTimeString()}.`}
          {run.instance && ` Talking to ${bareUrl(run.instance.url)}.`}
        </p>
        <button
          type="button"
          className="studio-run-menu-button"
          aria-haspopup="menu"
          aria-expanded={Boolean(menu)}
          title="Data, devices, live updates and folder"
          onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            setMenu({ x: Math.max(8, box.right - 260), y: box.bottom + 6 });
          }}
        >
          <MdTune aria-hidden="true" />
          <span>
            {searching
              ? "Searching…"
              : instance
                ? (ready.find(({ instance: item }) => item.id === instance.id)?.instance.name ?? bareUrl(instance.url))
                : "Sample data"}
          </span>
          <MdExpandMore aria-hidden="true" />
        </button>
        {menu && <StudioContextMenu label="Run options" x={menu.x} y={menu.y} items={items} onClose={() => setMenu(undefined)} />}
      </div>
      {note && <p className="studio-run-status studio-run-note">{note}</p>}
      <pre
        ref={log}
        role="log"
        aria-label="Flutter output"
        tabIndex={0}
        className="studio-flutter-log"
        onScroll={(event) => {
          const element = event.currentTarget;
          following.current = element.scrollHeight - element.scrollTop - element.clientHeight < 24;
        }}
      >
        {run.lines.length
          ? run.lines.map((entry, index) => (
              <span key={index} className={"is-" + entry.stream}>
                {entry.line + "\n"}
              </span>
            ))
          : "Choose a device beside Run in the editor's toolbar, then Run. Output from flutter shows here."}
      </pre>
    </div>
  );
}
