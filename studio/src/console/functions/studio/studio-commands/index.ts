import { useRef, useEffect } from "react";
import type { StudioCommand } from "../../../../lib/studio/shortcuts";
import { EVENT } from "../../../constants/studio/studio-commands/index";

export function emitStudioCommand(command: StudioCommand) {
  window.dispatchEvent(new CustomEvent<StudioCommand>(EVENT, { detail: command }));
}

/** Run [handler] when [command] is asked for, while this part is mounted. */
export function useStudioCommand(command: StudioCommand | StudioCommand[], handler: (command: StudioCommand) => void) {
  const latest = useRef(handler);
  latest.current = handler;
  const key = Array.isArray(command) ? command.join(",") : command;
  useEffect(() => {
    const wanted = new Set(key.split(","));
    const listen = (event: Event) => {
      const detail = (event as CustomEvent<StudioCommand>).detail;
      if (wanted.has(detail)) latest.current(detail);
    };
    window.addEventListener(EVENT, listen);
    return () => window.removeEventListener(EVENT, listen);
  }, [key]);
}
