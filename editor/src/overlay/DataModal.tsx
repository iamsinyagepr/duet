// "Add data", from the editor's bar: the business's lists (the tenant API's
// presets), another API's (Http), or a data file of the project's (File),
// each added to the page's data, with a list showing it if asked. A custom
// source reads as Json (any field) unless a type says what it is: the
// project's own (types.duet) complete and check as the API's do.
import { useMemo, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { MdClose, MdCloudQueue, MdDescription, MdStorefront } from "react-icons/md";
import { portalRoot } from "../host/portal";
import { BarSelect } from "./BarSelect";
import { DATA_LISTS, type DataList } from "./dataLists";

/** A custom import, as the modal says it: App writes it into the page. */
export interface CustomData {
  name: string;
  kind: "http" | "file";
  /** Http: the address. */
  url?: string;
  /** File: the data file's path, and its JSON when it's a new one. */
  file?: string;
  newFile?: string;
  /** A dotted path to the part the page reads (data, results). */
  select?: string;
  /** Its type: Json, one of the API's, or the project's; a list when list. */
  type: string;
  list: boolean;
  /** Fetched by the browser once the page shows (usingClient), not on the server. */
  client: boolean;
  /** Add a list (or a text) showing it, too. */
  show: boolean;
}

type Tab = "business" | "http" | "file";

const NAME = /^[a-z][A-Za-z0-9]{0,39}$/;
const SELECT = /^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)*$/;
const SAMPLE = `[
  { "name": "Kota", "price_cents": 4500 },
  { "name": "Chips", "price_cents": 2500 }
]
`;

export function DataModal({
  dataFiles,
  projectTypes,
  apiTypes,
  why,
  onPreset,
  onCustom,
  onEditTypes,
  onClose,
}: {
  dataFiles: string[];
  /** The project's own types (types.duet), by name. */
  projectTypes: string[];
  /** The API's types a custom source may be read as. */
  apiTypes: string[];
  /** Why nothing can be added now (no page open), or undefined. */
  why?: string;
  onPreset: (list: DataList) => void;
  onCustom: (data: CustomData) => Promise<boolean>;
  onEditTypes: () => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<Tab>("business");
  const [name, setName] = useState("");
  const [url, setUrl] = useState("https://");
  const [file, setFile] = useState<string>(dataFiles[0] ?? "");
  const [creating, setCreating] = useState(dataFiles.length === 0);
  const [newPath, setNewPath] = useState("");
  const [json, setJson] = useState(SAMPLE);
  const [select, setSelect] = useState("");
  const [type, setType] = useState("Json");
  const [list, setList] = useState(true);
  const [client, setClient] = useState(false);
  const [show, setShow] = useState(true);
  const [busy, setBusy] = useState(false);

  const path = newPath || (name ? `data/${name}.json` : "");
  const jsonProblem = useMemo(() => {
    if (tab !== "file" || !creating) return "";
    try {
      JSON.parse(json);
      return "";
    } catch (error) {
      return error instanceof Error ? error.message : "That isn't valid JSON.";
    }
  }, [tab, creating, json]);

  const problem =
    why ??
    (!NAME.test(name)
      ? "Name it the way the page will read it: a lowercase letter, then letters and digits (dishes, weather)."
      : select && !SELECT.test(select)
        ? "Select is a dotted path into the answer: data, or results.items."
        : tab === "http" && !/^https:\/\/[^/\s]+/.test(url)
          ? "Another API's address starts with https://."
          : tab === "file" && creating && !/^data\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.json$/.test(path)
            ? "A data file is a .json file in data/: data/menu.json."
            : tab === "file" && creating && dataFiles.includes(path)
              ? `${path} is there already: choose it instead.`
              : tab === "file" && creating && jsonProblem
                ? "The JSON has a mistake: " + jsonProblem
                : tab === "file" && !creating && !file
                  ? "Choose a data file, or make a new one."
                  : "");

  const submit = async () => {
    if (problem || tab === "business" || busy) return;
    setBusy(true);
    const done = await onCustom({
      name,
      kind: tab,
      ...(tab === "http" ? { url } : { file: creating ? path : file, ...(creating && { newFile: json }) }),
      ...(select && { select }),
      type,
      list,
      client,
      show,
    });
    setBusy(false);
    if (done) onClose();
  };
  const keyDown = (event: KeyboardEvent) => {
    // Keys typed here are the modal's, not the page's shortcuts.
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    }
  };

  const types = ["Json", ...projectTypes, ...apiTypes];
  return createPortal(
    <div
      className="duet-pages-layer"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="duet-pages duet-data" role="dialog" aria-modal="true" aria-label="Add data" onKeyDown={keyDown}>
        <header className="duet-pages-head">
          <strong className="duet-data-title">Add data</strong>
          <span className="duet-code-spacer" />
          <button type="button" className="duet-pages-close" aria-label="Close" title="Close (Esc)" onClick={onClose}>
            <MdClose aria-hidden="true" />
          </button>
        </header>
        <div className="duet-data-tabs" role="tablist" aria-label="Where the data comes from">
          {(
            [
              ["business", "The business", <MdStorefront key="i" aria-hidden="true" />],
              ["http", "Another API", <MdCloudQueue key="i" aria-hidden="true" />],
              ["file", "A data file", <MdDescription key="i" aria-hidden="true" />],
            ] as const
          ).map(([id, label, icon]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
              {icon}
              {label}
            </button>
          ))}
        </div>

        {tab === "business" ? (
          <div className="duet-data-body">
            <p className="duet-data-note">A list of the business&apos;s own, from its API, with its data imported.</p>
            {why && <p className="duet-data-problem">{why}</p>}
            {DATA_LISTS.map((preset) => (
              <button key={preset.id} type="button" className="duet-data-preset" disabled={!!why} onClick={() => onPreset(preset)}>
                <span>{preset.label}</span>
                <small>{preset.hint}</small>
              </button>
            ))}
          </div>
        ) : (
          <form
            className="duet-data-body"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <label className="duet-data-field">
              <span>Name</span>
              <input autoFocus placeholder={tab === "http" ? "weather" : "dishes"} value={name} onChange={(event) => setName(event.target.value.trim())} />
              <small>The page reads it by this name: {name || "dishes"}.name</small>
            </label>
            {tab === "http" ? (
              <label className="duet-data-field">
                <span>Address</span>
                <input value={url} onChange={(event) => setUrl(event.target.value.trim())} placeholder="https://api.example.com/items" />
                <small>Other parameters can be added in its code: params: [Param(name: …, value: …)].</small>
              </label>
            ) : (
              <div className="duet-data-field">
                <span>File</span>
                <div className="duet-data-files">
                  {dataFiles.map((candidate) => (
                    <button
                      key={candidate}
                      type="button"
                      role="radio"
                      aria-checked={!creating && file === candidate}
                      onClick={() => {
                        setCreating(false);
                        setFile(candidate);
                      }}
                    >
                      {candidate}
                    </button>
                  ))}
                  <button type="button" role="radio" aria-checked={creating} onClick={() => setCreating(true)}>
                    New file…
                  </button>
                </div>
                {creating && (
                  <>
                    <input value={path} onChange={(event) => setNewPath(event.target.value.trim())} placeholder="data/dishes.json" aria-label="New file's path" />
                    <textarea className="duet-data-json" spellCheck={false} value={json} onChange={(event) => setJson(event.target.value)} aria-label="Its JSON" rows={7} />
                    {jsonProblem && <small className="duet-data-problem">{jsonProblem}</small>}
                  </>
                )}
              </div>
            )}
            <label className="duet-data-field">
              <span>Select</span>
              <input value={select} onChange={(event) => setSelect(event.target.value.trim())} placeholder="(all of it)" />
              <small>The part of the answer the page reads, when it isn&apos;t all of it: data, results.items.</small>
            </label>
            <div className="duet-data-field">
              <span>Type</span>
              <div className="duet-data-row">
                <BarSelect
                  label="Type"
                  value={type}
                  options={types.map((candidate) => ({
                    value: candidate,
                    label: candidate === "Json" ? "Json (any shape)" : candidate,
                    group: candidate === "Json" ? undefined : projectTypes.includes(candidate) ? "This project's (types.duet)" : "The API's",
                  }))}
                  onChange={setType}
                />
                <label className="duet-data-check">
                  <input type="checkbox" checked={list} onChange={(event) => setList(event.target.checked)} /> A list of them
                </label>
              </div>
              <small>
                With a type, the code completes its fields and checks them.{" "}
                <button type="button" className="duet-data-link" onClick={onEditTypes}>
                  {projectTypes.length ? "Edit types.duet" : "Declare a type in types.duet"}
                </button>
              </small>
            </div>
            <label className="duet-data-check">
              <input type="checkbox" checked={client} onChange={(event) => setClient(event.target.checked)} /> Fetch it in the browser, once the page shows
              (usingClient)
            </label>
            <label className="duet-data-check">
              <input type="checkbox" checked={show} onChange={(event) => setShow(event.target.checked)} /> Show it on the page too
            </label>
            {problem && name && <p className="duet-data-problem">{problem}</p>}
            <footer className="duet-data-foot">
              <button type="button" className="duet-devices-button" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="duet-data-add" disabled={!!problem || busy}>
                {busy ? "Adding…" : "Add data"}
              </button>
            </footer>
          </form>
        )}
      </div>
    </div>,
    portalRoot(),
  );
}
