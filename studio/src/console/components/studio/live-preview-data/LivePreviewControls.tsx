import { useState } from "react";
import { useLivePreview } from "../../../functions/studio/live-preview-context/index";
import { isSandbox, SANDBOX_STORES, SANDBOX_URL } from "../../../../lib/sandbox";

export function LivePreviewControls() {
  const live = useLivePreview();
  const [error, setError] = useState("");
  if (!live) return null;
  const { base, id, token } = live.connection;
  const onSandbox = isSandbox(base);
  const pickSandbox = (slug: string) => {
    setError("");
    live.setConnection({ base: SANDBOX_URL, id: slug, token: "" });
    void live
      .connect(SANDBOX_URL, slug, "")
      .catch((failure) => setError(failure instanceof Error ? failure.message : "The sandbox couldn't be reached."));
  };
  return (
    <fieldset className="studio-live-settings">
      <legend>Live storefront data</legend>
      <div className="studio-live-sandbox">
        <p>
          <b>The sandbox</b>: Sunday Kitchen, a made-up business with three stores and a full menu, on a real
          tenant API. Read-only.
        </p>
        <div className="studio-live-actions">
          {SANDBOX_STORES.map((store) => (
            <button
              key={store.slug}
              type="button"
              className="studio-text-button"
              aria-pressed={onSandbox && id === store.slug}
              title={store.note}
              disabled={live.status === "loading"}
              onClick={() => pickSandbox(store.slug)}
            >
              {store.label}
            </button>
          ))}
        </div>
      </div>
      <label>
        Tenant API URL
        <input
          aria-label="Tenant API URL"
          placeholder="https://your-tenant.example"
          value={base}
          onChange={(event) => live.setConnection({ base: event.target.value })}
        />
      </label>
      <label>
        Store ID or slug
        <input
          aria-label="Live store ID"
          value={id}
          onChange={(event) => live.setConnection({ id: event.target.value })}
        />
      </label>
      <label>
        Customer session token (optional, for address search)
        <input
          aria-label="Preview customer session token"
          type="password"
          autoComplete="off"
          value={token}
          onChange={(event) =>
            live.setConnection({ token: event.target.value })
          }
        />
      </label>
      <div className="studio-live-actions">
        <button
          type="button"
          className="studio-text-button"
          disabled={live.status === "loading"}
          onClick={() => {
            setError("");
            void live
              .connect(base, id, token)
              .catch((error) =>
                setError(
                  error instanceof Error ? error.message : "Connection failed.",
                ),
              );
          }}
        >
          Load live data
        </button>
        <button
          type="button"
          className="studio-text-button"
          onClick={() => {
            live.disconnect();
            live.setConnection({ token: "" });
            setError("");
          }}
        >
          Use fixtures
        </button>
      </div>
      <p role="status">
        {live.mode === "fixtures"
          ? "Example data"
          : live.status === "loading"
            ? "Loading catalogue..."
            : live.status === "ready"
              ? (onSandbox ? "Sandbox: " : "Live catalogue: ") + live.store?.name
              : "Live data unavailable"}
      </p>
      {(error || live.error) && (
        <p className="studio-error" role="alert">
          {error || live.error}
        </p>
      )}
      <small>
        Reads store/menu data: the sandbox's, or your own tenant's. Cart and
        checkout stay in preview. Connection details stay in this tab.
      </small>
    </fieldset>
  );
}
