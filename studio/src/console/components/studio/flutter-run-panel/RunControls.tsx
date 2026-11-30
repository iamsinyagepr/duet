import { useState, useEffect } from "react";
import { MdStop, MdPlayArrow, MdRefresh, MdTerminal } from "react-icons/md";
import { useFlutterRun, useFlutterTarget, useFoundDevices, stopFlutterRun, startFlutterRun, reloadFlutterRun, findDevicesOnOpen } from "../../../../lib/studio/flutterRuns";
import type { StudioProject } from "../../../../lib/studio/types";
import { useFlutterInstances, readRemembered } from "../../../functions/studio/flutter-connect-step/index";
import { Select } from '../../../../components/Select';
import { useFlutterStatus, active, projectFiles } from "../../../functions/studio/flutter-run-panel/index";
import { DEVICE_NAMES, PHASE_TEXT } from "../../../constants/studio/flutter-run-panel/index";

export function RunControls({ project, onOutput }: { project: StudioProject; onOutput(): void }) {
  const run = useFlutterRun(project.id);
  const [target, setTarget] = useFlutterTarget(project.id);
  const found = useFoundDevices();
  const status = useFlutterStatus();
  // Read when Run is pressed: the Run tab may have changed it since.
  const { ready } = useFlutterInstances();
  const chosenInstance = () => {
    const item = ready.find(({ instance }) => instance.id === readRemembered(project.id))?.instance;
    return item?.url ? { id: item.id, url: item.url } : undefined;
  };
  const [busy, setBusy] = useState(false);
  const device = target.device ?? run.device ?? status?.devices[0];
  // A phone already plugged in shows up beside Run as the project opens.
  useEffect(() => {
    void findDevicesOnOpen(project.id);
  }, [project.id]);
  const running = active(run.phase);

  async function act(work: () => Promise<void>) {
    setBusy(true);
    try {
      await work();
    } catch {
      // The output panel shows what went wrong (the run's own log).
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="studio-run-controls" role="group" aria-label="Run on this computer">
      <Select look="studio"
        aria-label="Run on"
        title="The device the app runs on"
        value={device ?? ""}
        disabled={!status?.found || running || busy}
        onChange={(event) => setTarget({ device: event.target.value })}
      >
        {status?.devices.map((id) => (
          <option key={id} value={id}>
            {DEVICE_NAMES[id] ?? id}
          </option>
        ))}
        {found.map((item) => (
          <option key={item.id} value={item.id}>
            {item.name}
          </option>
        ))}
      </Select>
      {running ? (
        <button type="button" className="studio-run-button is-stop" aria-label="Stop" title="Stop the app" disabled={busy} onClick={() => void act(() => stopFlutterRun(project.id))}>
          <MdStop aria-hidden="true" />
        </button>
      ) : (
        <button
          type="button"
          className="studio-run-button"
          aria-label="Run on this computer"
          title={status && !status.found ? "Flutter isn't installed (see the Run output)" : "Run the app on the chosen device, with your Flutter SDK"}
          disabled={!status || busy || !device}
          onClick={() => {
            onOutput();
            if (!status?.found) return;
            const instance = chosenInstance();
            void act(async () => startFlutterRun(project.id, await projectFiles(project, instance), device!, instance));
          }}
        >
          <MdPlayArrow aria-hidden="true" />
          <span>Run</span>
        </button>
      )}
      {running && (
        <button
          type="button"
          className="studio-icon-button"
          aria-label="Hot reload"
          title="Hot reload now"
          disabled={busy || run.phase !== "ready"}
          onClick={() => void act(async () => reloadFlutterRun(project.id, await projectFiles(project, run.instance), "r"))}
        >
          <MdRefresh aria-hidden="true" />
        </button>
      )}
      <button type="button" className="studio-icon-button" aria-label="Run output" title={PHASE_TEXT[run.phase]} onClick={onOutput}>
        <MdTerminal aria-hidden="true" />
        <i className="studio-run-dot" data-phase={run.phase} aria-hidden="true" />
      </button>
    </div>
  );
}
