// Environment: the project's .env, off GitHub (.gitignore names it). Its
// packages' settings (NOTIFICATIONS_API_KEY) and the secrets its website's
// server sends: Http(secret: "STOCK_KEY") reads STOCK_KEY here, in duet dev
// at once, and on Vercel or Cloudflare once Deploy sends them.
import { useEffect, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { MdAdd, MdClose, MdDelete, MdVisibility, MdVisibilityOff } from "react-icons/md";
import { getEnv, setEnv, type EnvVar } from "../host/channel";
import { portalRoot } from "../host/portal";

const validName = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function EnvModal({ onClose }: { onClose(): void }) {
  const [vars, setVars] = useState<EnvVar[]>();
  const [ignored, setIgnored] = useState(true);
  const [shown, setShown] = useState<Record<string, boolean>>({});
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  const [problem, setProblem] = useState<string>();
  const [saving, setSaving] = useState(false);

  const read = () =>
    getEnv()
      .then((now) => {
        setVars(now.vars);
        setIgnored(now.ignored);
        setEdits({});
      })
      .catch((failure: unknown) => setProblem(failure instanceof Error ? failure.message : String(failure)));
  useEffect(() => {
    read();
  }, []);

  const save = (set: Record<string, string>) => {
    setSaving(true);
    setProblem(undefined);
    return setEnv(set)
      .then(read)
      .catch((failure: unknown) => setProblem(failure instanceof Error ? failure.message : String(failure)))
      .finally(() => setSaving(false));
  };

  const add = () => {
    const trimmed = name.trim();
    if (!validName.test(trimmed)) {
      setProblem("A name is letters, digits and _, not starting with a digit: STOCK_KEY.");
      return;
    }
    if (!value) {
      setProblem("Give it a value.");
      return;
    }
    save({ [trimmed]: value }).then(() => {
      setName("");
      setValue("");
    });
  };

  const keyDown = (event: KeyboardEvent) => {
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    }
  };

  const changed = Object.keys(edits).filter((key) => vars?.find((each) => each.name === key)?.value !== edits[key]);

  return createPortal(
    <div
      className="duet-pages-layer"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="duet-pages duet-pkg duet-env" role="dialog" aria-modal="true" aria-label="Environment" tabIndex={-1} onKeyDown={keyDown} ref={(box) => box && !box.contains(box.ownerDocument.activeElement) && box.focus()}>
        <header className="duet-pages-head">
          <strong className="duet-data-title">Environment (.env)</strong>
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
        <div className="duet-pkg-body duet-deploy-body">
          <p className="duet-deploy-intro">
            The project's secrets and package settings, kept in <code>.env</code>, which GitHub never gets{ignored ? "" : " (once the project is in git, .gitignore names it)"}. Call one from the website's server
            with its name: <code>Http(url: …, secret: "STOCK_KEY")</code> sends <code>STOCK_KEY</code>. duet code has a change at once; Deploy sends them to Vercel or Cloudflare.
          </p>
          {!vars ? (
            <p className="duet-pkg-empty">Reading .env…</p>
          ) : (
            <ul className="duet-env-list">
              {vars.map((each) => (
                <li key={each.name}>
                  <div className="duet-env-name">
                    <code>{each.name}</code>
                    {each.package && (
                      <span>
                        {each.package}'s {each.setting}
                      </span>
                    )}
                  </div>
                  <input
                    type={shown[each.name] ? "text" : "password"}
                    value={edits[each.name] ?? each.value}
                    aria-label={each.name}
                    spellCheck={false}
                    autoComplete="off"
                    onChange={(event) => setEdits((all) => ({ ...all, [each.name]: event.target.value }))}
                  />
                  <button type="button" aria-label={shown[each.name] ? "Hide" : "Show"} title={shown[each.name] ? "Hide" : "Show"} onClick={() => setShown((all) => ({ ...all, [each.name]: !all[each.name] }))}>
                    {shown[each.name] ? <MdVisibilityOff aria-hidden="true" /> : <MdVisibility aria-hidden="true" />}
                  </button>
                  <button type="button" aria-label={"Remove " + each.name} title="Remove" disabled={saving} onClick={() => save({ [each.name]: "" })}>
                    <MdDelete aria-hidden="true" />
                  </button>
                </li>
              ))}
              {!vars.length && <li className="duet-pkg-empty">Nothing in .env yet.</li>}
            </ul>
          )}
          {!!changed.length && (
            <div className="duet-deploy-row">
              <button type="button" className="is-primary" disabled={saving || changed.some((key) => !edits[key])} onClick={() => save(Object.fromEntries(changed.map((key) => [key, edits[key]])))}>
                Save {changed.length} {changed.length === 1 ? "change" : "changes"}
              </button>
              <button type="button" disabled={saving} onClick={() => setEdits({})}>
                Undo
              </button>
            </div>
          )}
          <div className="duet-env-add">
            <input placeholder="NAME" value={name} spellCheck={false} autoComplete="off" onChange={(event) => setName(event.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, "_"))} />
            <input type="password" placeholder="value" value={value} autoComplete="off" onChange={(event) => setValue(event.target.value)} onKeyDown={(event) => event.key === "Enter" && add()} />
            <button type="button" disabled={saving || !name || !value} onClick={add}>
              <MdAdd aria-hidden="true" /> Add
            </button>
          </div>
        </div>
      </div>
    </div>,
    portalRoot(),
  );
}
