// Packages: what the project uses, and the official packages to add, with
// Install, Uninstall and Update a click each (duet dev's pkgui.go runs them,
// as duet add, duet remove and duet install --update do). Nothing comes with
// Duet on its own: a project has a package only once it's installed here.
import { useEffect, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { MdCheck, MdClose, MdDeleteOutline, MdExtension, MdRefresh, MdSettings, MdUpgrade } from "react-icons/md";
import { changePackage, getPackages, packageUpdates, type CatalogPackage, type InstalledPackage } from "../host/channel";
import { portalRoot } from "../host/portal";

type Tab = "installed" | "browse";

export function PackagesModal({ onClose }: { onClose(): void }) {
  const [tab, setTab] = useState<Tab>("browse");
  const [installed, setInstalled] = useState<InstalledPackage[]>();
  const [offered, setOffered] = useState<CatalogPackage[]>([]);
  const [updates, setUpdates] = useState<Record<string, string>>();
  const [busy, setBusy] = useState<string>();
  const [confirming, setConfirming] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const [source, setSource] = useState("");
  // The package whose settings are open, and what's typed in them.
  const [setting, setSetting] = useState<string>();
  const [draft, setDraft] = useState<Record<string, string>>({});

  useEffect(() => {
    let live = true;
    getPackages()
      .then(({ installed, catalog }) => {
        if (!live) return;
        setInstalled(installed);
        setOffered(catalog);
        if (installed.length) setTab("installed");
      })
      .catch((error) => live && setProblem(String(error instanceof Error ? error.message : error)));
    // Newer versions: asked of each package's repository, so after the list is up.
    packageUpdates()
      .then((found) => live && setUpdates(found))
      .catch(() => live && setUpdates({}));
    return () => {
      live = false;
    };
  }, []);

  const run = async (key: string, change: Parameters<typeof changePackage>[0]) => {
    setBusy(key);
    setProblem(undefined);
    setConfirming(undefined);
    try {
      setInstalled(await changePackage(change));
      if (change.action === "settings") setSetting(undefined);
      if (change.action === "update") setUpdates((was) => Object.fromEntries(Object.entries(was ?? {}).filter(([name]) => name !== change.name)));
      if (change.action === "add") {
        setSource("");
        setTab("installed");
        // Whether what was just added has a newer version (one was asked for by its own).
        setUpdates(undefined);
        packageUpdates()
          .then(setUpdates)
          .catch(() => setUpdates({}));
      }
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(undefined);
    }
  };

  const keyDown = (event: KeyboardEvent) => {
    // Keys typed here are the dialog's, not the page's shortcuts.
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    }
  };
  const used = new Set((installed ?? []).map((item) => item.name));
  const updatable = Object.keys(updates ?? {}).length;

  return createPortal(
    <div
      className="duet-pages-layer"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div className="duet-pages duet-pkg" role="dialog" aria-modal="true" aria-label="Packages" tabIndex={-1} onKeyDown={keyDown} ref={(box) => box && !box.contains(box.ownerDocument.activeElement) && box.focus()}>
        <header className="duet-pages-head">
          <strong className="duet-data-title">Packages</strong>
          <div className="duet-pkg-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={tab === "installed"} onClick={() => setTab("installed")}>
              Installed{installed?.length ? ` · ${installed.length}` : ""}
              {updatable > 0 && <span className="duet-pkg-dot" title={`${updatable} to update`} />}
            </button>
            <button type="button" role="tab" aria-selected={tab === "browse"} onClick={() => setTab("browse")}>
              Browse
            </button>
          </div>
          <span className="duet-code-spacer" />
          <button type="button" className="duet-pages-close" aria-label="Close" title="Close (Esc)" onClick={onClose}>
            <MdClose aria-hidden="true" />
          </button>
        </header>
        {problem && (
          <p className="duet-pkg-problem" role="alert">
            {problem}
          </p>
        )}
        <div className="duet-pkg-body">
          {!installed ? (
            <p className="duet-pkg-empty">Loading…</p>
          ) : tab === "installed" ? (
            installed.length === 0 ? (
              <p className="duet-pkg-empty">
                No packages yet: nothing is added to a project until you install it. <button type="button" className="duet-pkg-link" onClick={() => setTab("browse")}>Browse packages</button>
              </p>
            ) : (
              <ul className="duet-pkg-list">
                {installed.map((item) => {
                  const newest = updates?.[item.name];
                  const unset = (item.settings ?? []).filter((ask) => ask.required && !item.values?.[ask.name]);
                  return (
                    <li key={item.name} className={"duet-pkg-row" + (setting === item.name ? " is-setting" : "")}>
                      <MdExtension className="duet-pkg-icon" aria-hidden="true" />
                      <div className="duet-pkg-text">
                        <strong>
                          {item.name}
                          {item.version && <small>v{item.version.replace(/^v/, "")}</small>}
                        </strong>
                        {item.description && <span>{item.description}</span>}
                        {item.module && (item.triggers?.length || item.actions?.length) ? (
                          <span className="duet-pkg-hooks">
                            {item.triggers?.map((name) => (
                              <code key={"t" + name} title="A trigger: On(trigger: …, do: …)">
                                On {item.module}.{name}
                              </code>
                            ))}
                            {item.actions?.map((name) => (
                              <code key={"a" + name} title="An action: onTap: …()">
                                {item.module}.{name}()
                              </code>
                            ))}
                          </span>
                        ) : null}
                        <code title={item.commit ? `commit ${item.commit}` : undefined}>{item.source}</code>
                        {item.problem && <em>{item.problem}</em>}
                        {unset.length > 0 && setting !== item.name && <em>Needs setting up: {unset.map((ask) => ask.label).join(", ")}.</em>}
                      </div>
                      <div className="duet-pkg-actions">
                        {!!item.settings?.length && (
                          <button
                            type="button"
                            className={unset.length ? "is-primary" : undefined}
                            disabled={!!busy}
                            aria-expanded={setting === item.name}
                            onClick={() => {
                              setSetting(setting === item.name ? undefined : item.name);
                              setDraft({ ...item.values });
                            }}
                          >
                            <MdSettings aria-hidden="true" /> {unset.length ? "Set up" : "Settings"}
                          </button>
                        )}
                        {newest ? (
                          <button type="button" className="is-primary" disabled={!!busy} onClick={() => run(item.name, { action: "update", name: item.name })}>
                            <MdUpgrade aria-hidden="true" /> {busy === item.name ? "Updating…" : `Update to ${newest}`}
                          </button>
                        ) : item.folder ? (
                          <button type="button" disabled={!!busy} title="Copy it from its folder again" onClick={() => run(item.name, { action: "update", name: item.name })}>
                            <MdRefresh aria-hidden="true" /> {busy === item.name ? "Copying…" : "Copy again"}
                          </button>
                        ) : (
                          <span className="duet-pkg-state">{updates ? "Up to date" : "Checking for updates…"}</span>
                        )}
                        {confirming === item.name ? (
                          <button type="button" className="is-danger" disabled={!!busy} onClick={() => run(item.name, { action: "remove", name: item.name })}>
                            {busy === item.name ? "Uninstalling…" : "Yes, uninstall"}
                          </button>
                        ) : (
                          <button type="button" disabled={!!busy} aria-label={`Uninstall ${item.name}`} title="Uninstall" onClick={() => setConfirming(item.name)}>
                            <MdDeleteOutline aria-hidden="true" /> Uninstall
                          </button>
                        )}
                      </div>
                      {setting === item.name && item.settings && (
                        <form
                          className="duet-pkg-settings"
                          onSubmit={(event) => {
                            event.preventDefault();
                            void run(item.name, { action: "settings", name: item.name, values: draft });
                          }}
                        >
                          <p>Saved in duet.json and built into the website and the app: nothing secret goes here.</p>
                          {item.settings.map((ask) => (
                            <label key={ask.name}>
                              <span>
                                {ask.label}
                                {ask.required && <b aria-label="needed"> *</b>}
                              </span>
                              <input
                                value={draft[ask.name] ?? ""}
                                spellCheck={false}
                                onChange={(event) => setDraft((was) => ({ ...was, [ask.name]: event.target.value }))}
                              />
                              {ask.description && <small>{ask.description}</small>}
                            </label>
                          ))}
                          <div>
                            <button type="button" onClick={() => setSetting(undefined)}>
                              Cancel
                            </button>
                            <button type="submit" className="is-primary" disabled={!!busy}>
                              {busy === item.name ? "Saving…" : "Save settings"}
                            </button>
                          </div>
                        </form>
                      )}
                    </li>
                  );
                })}
              </ul>
            )
          ) : (
            <>
              <ul className="duet-pkg-list">
                {offered.map((item) => (
                  <li key={item.name} className="duet-pkg-row">
                    <MdExtension className="duet-pkg-icon" aria-hidden="true" />
                    <div className="duet-pkg-text">
                      <strong>
                        {item.title}
                        {item.category && <small>{item.category}</small>}
                      </strong>
                      <span>{item.description}</span>
                    </div>
                    <div className="duet-pkg-actions">
                      {used.has(item.name) ? (
                        <span className="duet-pkg-state is-done">
                          <MdCheck aria-hidden="true" /> Installed
                        </span>
                      ) : item.comingSoon ? (
                        <span className="duet-pkg-state">Coming soon</span>
                      ) : (
                        <button type="button" className="is-primary" disabled={!!busy} onClick={() => run(item.name, { action: "add", source: item.source })}>
                          {busy === item.name ? "Installing…" : "Install"}
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
              <form
                className="duet-pkg-add"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (source.trim()) void run("__source", { action: "add", source: source.trim() });
                }}
              >
                <label htmlFor="duet-pkg-source">Another package: a git repository (github.com/owner/repo, or @v1.2.0 for a version) or a folder</label>
                <div>
                  <input id="duet-pkg-source" value={source} placeholder="github.com/owner/repo" spellCheck={false} onChange={(event) => setSource(event.target.value)} />
                  <button type="submit" className="is-primary" disabled={!source.trim() || !!busy}>
                    {busy === "__source" ? "Installing…" : "Install"}
                  </button>
                </div>
              </form>
            </>
          )}
        </div>
      </div>
    </div>,
    portalRoot(),
  );
}
