import { useState } from "react";
import { MdCheckCircleOutline, MdErrorOutline, MdHourglassEmpty, MdInfoOutline, MdRefresh } from "react-icons/md";
import { usePreviewData } from "../../../../lib/studio/previewDataStatus";
import { refreshPreviewData, type PreviewDataEntry } from "../../../../lib/studio/previewImports";
import type { StudioPage } from "../../../../lib/studio/types";

const SOURCE_LABEL: Record<PreviewDataEntry["source"], string> = {
  live: "Live",
  sample: "Sample",
  none: "Not loaded",
};

/** A short look at what came back: its shape, not all of it. */
function shapeOf(value: unknown): string {
  if (value === undefined) return "";
  if (value === null) return "null";
  if (Array.isArray(value)) return `a list of ${value.length}`;
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (Array.isArray(record.data)) return `a page of ${record.data.length} (data)`;
    const keys = Object.keys(record);
    return `{ ${keys.slice(0, 6).join(", ")}${keys.length > 6 ? `, … ${keys.length - 6} more` : ""} }`;
  }
  return JSON.stringify(value).slice(0, 80);
}

/** How long ago it was fetched: "just now", "4 min ago". */
function ago(at: number): string {
  const minutes = Math.floor((Date.now() - at) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  return `${Math.floor(minutes / 60)} h ago`;
}

/**
 * The Data tab: what the page in the preview fetched and where everything it
 * shows comes from. Each of its Data: live from the API, a sample, or not
 * loaded (and why), with the request it made and how long it took. Nothing
 * stands in silently: a sample says it's one, a failure says what failed.
 */
export function DataPanel({ page }: { page?: StudioPage }) {
  const status = usePreviewData();
  const [open, setOpen] = useState<string>();
  if (!page) return <p><MdInfoOutline /> Open a page to see its data.</p>;
  const declared = page.data ?? [];
  const current = status.pageId === page.id ? status.entries : [];
  return (
    <div className="studio-data-panel">
      <p className="studio-data-builtins">
        <MdInfoOutline />
        {status.builtIns.source === "live"
          ? <>The store, products, cart and other built-ins are live, from <code>{status.builtIns.base}</code>.</>
          : <>The store, products, cart and other built-ins are samples: the preview isn't connected to a live API.</>}
      </p>
      {declared.length > 0 && (
        <div className="studio-data-refresh">
          <small>Live data is kept between saves: the preview asks again only when a request changes.</small>
          <button type="button" className="studio-text-button" onClick={refreshPreviewData} title="Fetch the page's data again">
            <MdRefresh aria-hidden="true" /> Refresh data
          </button>
        </div>
      )}
      {declared.length === 0 ? (
        <p>
          <MdInfoOutline /> {page.name} fetches nothing of its own. Add <code>usingServer(dish&lt;Product&gt;(src: Tenant.…))</code> to its
          Page; the Data button above the code goes there.
        </p>
      ) : (
        <ul aria-label={`What ${page.name} fetches`}>
          {declared.map((item) => {
            const entry = current.find((e) => e.name === item.name);
            const state = entry?.state ?? "loading";
            const Icon = state === "failed" ? MdErrorOutline : state === "loading" ? MdHourglassEmpty : MdCheckCircleOutline;
            const expanded = open === item.name;
            return (
              <li key={item.name} className={"studio-data-entry is-" + state + (entry ? " is-" + entry.source : "")}>
                <button type="button" aria-expanded={expanded} onClick={() => setOpen(expanded ? undefined : item.name)}>
                  <Icon aria-hidden="true" />
                  <strong>{item.name}</strong>
                  <code>{entry?.declared ?? (item.source === "tenant" ? `Tenant.${item.resource}` : "Http")}</code>
                  <span className="studio-data-badge">{state === "loading" ? "Loading" : SOURCE_LABEL[entry?.source ?? "none"]}</span>
                  {entry?.cachedAt !== undefined && state !== "loading" ? (
                    <small title={new Date(entry.cachedAt).toLocaleString()}>cached, {ago(entry.cachedAt)}</small>
                  ) : (
                    entry?.ms !== undefined && state !== "loading" && <small>{entry.ms} ms</small>
                  )}
                </button>
                {(entry?.detail || state === "failed") && <p className="studio-data-detail">{entry?.detail ?? "It didn't load."}</p>}
                {expanded && (
                  <dl>
                    {entry?.request && (
                      <>
                        <dt>Asked</dt>
                        <dd><code>{entry.request}</code></dd>
                      </>
                    )}
                    {entry?.value !== undefined && (
                      <>
                        <dt>Got</dt>
                        <dd><code>{shapeOf(entry.value)}</code></dd>
                      </>
                    )}
                    <dt>Read as</dt>
                    <dd><code>{item.name}.…</code>{item.select ? <> (the answer's <code>{item.select}</code>)</> : null}</dd>
                  </dl>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
