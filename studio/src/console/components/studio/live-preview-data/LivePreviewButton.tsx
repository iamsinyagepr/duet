import { MdCloudSync } from "react-icons/md";
import { StudioDialog } from "../../../../components/studio/StudioChrome";
import { useState } from "react";
import { useLivePreview } from "../../../functions/studio/live-preview-context/index";
import { LivePreviewControls } from "./LivePreviewControls";

export function LivePreviewButton({
  open: controlledOpen,
  onOpenChange,
  hideTrigger = false,
}: {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  hideTrigger?: boolean;
} = {}) {
  const [localOpen, setLocalOpen] = useState(false);
  const open = controlledOpen ?? localOpen;
  const setOpen = (next: boolean) =>
    controlledOpen === undefined ? setLocalOpen(next) : onOpenChange?.(next);
  const live = useLivePreview();
  return (
    <>
      {!hideTrigger && (
        <button
          type="button"
          className={`studio-preview-settings-button${live?.status === "ready" ? " is-connected" : ""}`}
          aria-label="Live storefront data"
          title="Configure live storefront data"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen(true)}
        >
          <MdCloudSync aria-hidden="true" />
        </button>
      )}
      {open && (
        <StudioDialog
          title="Live storefront data"
          description="Configure the storefront connection used by this preview."
          onClose={() => setOpen(false)}
        >
          <LivePreviewControls />
        </StudioDialog>
      )}
    </>
  );
}
