// "Run on mobile", in the Devices bar: the project's Flutter app, a debug
// build, on a phone plugged into this computer (or an emulator), with
// flutter run --debug (duet dev's mobile.go). Each save after that hot
// reloads it.
import { useEffect, useRef, useState } from "react";
import { MdAndroid, MdPhoneIphone, MdRefresh } from "react-icons/md";
import { mobileDevices, mobileStatus, runOnMobile, stopMobile, type MobileDevice, type MobileStatus } from "../host/channel";
import { Pop } from "./Pop";

export function RunOnMobile() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  // The app's run: followed every second while the menu is open or it's busy, else now and then.
  const [status, setStatus] = useState<MobileStatus>();
  const busy = !!status && status.state !== "idle" && status.state !== "failed";

  useEffect(() => {
    let live = true;
    const look = () =>
      mobileStatus()
        .then((now) => live && setStatus(now))
        .catch(() => {});
    void look();
    const timer = setInterval(look, open || busy ? 1000 : 10000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [open, busy]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      const path = event.composedPath();
      if (!path.includes(root.current as EventTarget) && !path.includes(pop.current as EventTarget)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener("pointerdown", outside, true);
    window.addEventListener("keydown", escape, true);
    return () => {
      window.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("keydown", escape, true);
    };
  }, [open]);

  return (
    <div className="duet-bar-anchor" ref={root}>
      <button
        type="button"
        className={"duet-devices-button duet-bar-mobile" + (busy ? " is-running" : "")}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={busy ? `The app is on ${status!.name}` : "Run the app, a debug build, on a phone or emulator"}
        onClick={() => setOpen((on) => !on)}
      >
        <MdPhoneIphone aria-hidden="true" />
        <span className="duet-bar-mobile-label">{busy ? `On ${status!.name}` : "Run on mobile"}</span>
      </button>
      {open && (
        <Pop anchor={root} ref={pop} className="duet-mobile" role="dialog" aria-label="Run on mobile">
          <AppOnPhone status={status} onStatus={setStatus} />
        </Pop>
      )}
    </div>
  );
}

const STATE_TEXT: Record<MobileStatus["state"], string> = {
  idle: "",
  building: "Building the app…",
  starting: "Starting on the phone… (the first run takes a few minutes)",
  running: "Running. Each save hot reloads it.",
  stopping: "Stopping…",
  failed: "",
};

/** The Flutter app on a connected phone: pick one, run, follow the log, stop. */
function AppOnPhone({ status, onStatus }: { status?: MobileStatus; onStatus(status: MobileStatus): void }) {
  const [devices, setDevices] = useState<MobileDevice[]>();
  const [looking, setLooking] = useState(false);
  const [problem, setProblem] = useState("");
  const [showLog, setShowLog] = useState(false);
  const logEnd = useRef<HTMLDivElement>(null);

  const look = () => {
    setLooking(true);
    setProblem("");
    mobileDevices()
      .then(setDevices)
      .catch((failure: unknown) => setProblem(failure instanceof Error ? failure.message : "Couldn't ask flutter for devices."))
      .finally(() => setLooking(false));
  };
  useEffect(look, []);
  useEffect(() => {
    if (showLog) logEnd.current?.scrollIntoView({ block: "end" });
  }, [showLog, status?.log?.length]);

  const act = (work: Promise<MobileStatus>) => {
    setProblem("");
    work.then(onStatus).catch((failure: unknown) => setProblem(failure instanceof Error ? failure.message : "That didn't work."));
  };

  const state = status?.state ?? "idle";
  const active = state !== "idle" && state !== "failed";

  return (
    <>
      {active ? (
        <div className="duet-mobile-run">
          <p className="duet-mobile-note">
            <strong>{status!.name}</strong>
            <br />
            {STATE_TEXT[state]}
          </p>
          <div className="duet-mobile-actions">
            <button type="button" className="duet-devices-button" onClick={() => act(stopMobile())} disabled={state === "stopping"}>
              Stop
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="duet-mobile-head">
            <span>Phones on this computer</span>
            <button type="button" className="duet-mobile-icon" title="Look again" aria-label="Look for phones again" disabled={looking} onClick={look}>
              <MdRefresh aria-hidden="true" />
            </button>
          </div>
          {devices === undefined ? (
            <p className="duet-mobile-note">{looking ? "Looking for phones…" : ""}</p>
          ) : devices.length === 0 ? (
            <p className="duet-mobile-note">No phone found. Plug one in with USB debugging on (Android), or start an emulator, then look again.</p>
          ) : (
            <div className="duet-mobile-devices">
              {devices.map((device) => (
                <button key={device.id} type="button" className="duet-mobile-device" onClick={() => act(runOnMobile(device))}>
                  {device.platform === "android" ? <MdAndroid aria-hidden="true" /> : <MdPhoneIphone aria-hidden="true" />}
                  <span>
                    {device.name}
                    {device.emulator && <small> emulator</small>}
                  </span>
                  <b>Run</b>
                </button>
              ))}
            </div>
          )}
          {state === "failed" && status?.problem && <p className="duet-mobile-problem">{status.problem}</p>}
        </>
      )}
      {problem && <p className="duet-mobile-problem">{problem}</p>}
      {!!status?.log?.length && (
        <>
          <button type="button" className="duet-mobile-logtoggle" aria-expanded={showLog} onClick={() => setShowLog((on) => !on)}>
            {showLog ? "Hide flutter's log" : "Show flutter's log"}
          </button>
          {showLog && (
            <pre className="duet-mobile-log">
              {status.log?.join("\n")}
              <div ref={logEnd} />
            </pre>
          )}
        </>
      )}
      <p className="duet-mobile-fine">The app is built in .duet/flutter and run as a debug build with flutter run --debug, so Flutter must be installed.</p>
    </>
  );
}
