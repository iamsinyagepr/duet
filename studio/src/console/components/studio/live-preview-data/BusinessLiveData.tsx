import { useState } from "react";
import { MdSensors } from "react-icons/md";
import { api } from "../../../../api/client";
import type { Business } from "../../../../api/types";
import { previewRead } from "../../../../lib/studio/liveData";
import { isSandbox, SANDBOX_STORE, SANDBOX_URL } from "../../../../lib/sandbox";
import { useLivePreview } from "../../../functions/studio/live-preview-context/index";

/**
 * The preview on a business's own data: its instance (what its released app
 * reads), its first open store. `connect` resolves once it's loaded, or
 * throws a message a person can act on.
 */
export function useBusinessLiveData(business: Business | undefined) {
  const live = useLivePreview();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Connected to something other than the sandbox, and loaded.
  const connected = !!live && live.status === "ready" && !isSandbox(live.connection.base);
  async function connect(): Promise<boolean> {
    if (!live || !business) return false;
    setBusy(true);
    setError("");
    try {
      const instances = await api.instances(business.id);
      const instance = instances.find((item) => item.url && item.state === "ready") ?? instances.find((item) => item.url);
      if (!instance?.url) throw new Error(`${business.name} has no running instance yet, so there's no data of its own to preview.`);
      const stores = await previewRead<{ data?: { id: string; slug?: string }[] }>(
        instance.url,
        "/stores",
        { status: "active", limit: "1" },
        new AbortController().signal,
      );
      const store = stores.data?.[0];
      if (!store) throw new Error(`${business.name} has no open store yet: add one, then preview its menu here.`);
      const id = store.slug || store.id;
      live.setConnection({ base: instance.url, id, token: "" });
      await live.connect(instance.url, id, "");
      return true;
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "The live data couldn't be loaded.");
      return false;
    } finally {
      setBusy(false);
    }
  }
  /** Back to the sandbox's example data. */
  async function disconnect() {
    if (!live) return;
    setError("");
    live.setConnection({ base: SANDBOX_URL, id: SANDBOX_STORE, token: "" });
    await live.connect(SANDBOX_URL, SANDBOX_STORE, "").catch(() => live.disconnect());
  }
  return { available: !!live && !!business, connected, busy, error, connect, disconnect, clearError: () => setError("") };
}

/**
 * The preview header's Live data: pressed, the preview runs on the
 * business's own stores and menu; pressed again, back to the sandbox. A
 * problem (no instance, no store) shows under it until it's pressed again.
 */
export function LiveDataToggle({ business }: { business: Business | undefined }) {
  const data = useBusinessLiveData(business);
  if (!data.available) return null;
  return (
    <span className="studio-live-toggle">
      <button
        type="button"
        className="studio-run-menu-button"
        aria-pressed={data.connected}
        disabled={data.busy}
        title={
          data.connected
            ? `The preview is on ${business!.name}'s own data: click for the sandbox's example data`
            : `Preview with ${business!.name}'s own stores and menu (live data)`
        }
        onClick={() => void (data.connected ? data.disconnect() : data.connect())}
      >
        <MdSensors aria-hidden="true" />
        <span>{data.busy ? "Loading…" : "Live data"}</span>
      </button>
      {data.error && (
        <span role="alert" className="studio-live-toggle-error" onClick={data.clearError}>
          {data.error}
        </span>
      )}
    </span>
  );
}
