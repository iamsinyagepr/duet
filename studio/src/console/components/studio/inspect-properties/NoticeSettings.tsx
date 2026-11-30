import { MdClose } from "react-icons/md";
import type { NoticeStyle, StudioConfig } from "../../../../lib/studio/projectConfig";
import { tokenChoices } from "../../../../lib/studio/visualModel";
import { tokenColor } from "../../../functions/studio/source-renderer/index";

/**
 * The action message toast's look, as a form: picked in the preview with
 * Inspect on (or from Config). Its colours are the project's colour tokens;
 * each change is saved to Config's notice at once.
 */
export function NoticeSettings({
  config,
  readOnly,
  onChange,
  onClose,
}: {
  config: StudioConfig | undefined;
  readOnly: boolean;
  onChange(notice: NoticeStyle | undefined): void;
  onClose?(): void;
}) {
  const notice = config?.notice ?? {};
  const set = (patch: Partial<NoticeStyle>) => {
    const next: NoticeStyle = { ...notice, ...patch };
    for (const key of Object.keys(next) as (keyof NoticeStyle)[]) if (next[key] === undefined) delete next[key];
    onChange(Object.keys(next).length ? next : undefined);
  };
  const colors = tokenChoices("Color", config);
  const swatches = (label: string, field: "background" | "color") => (
    <div className="studio-visual-field">
      <div className="studio-visual-field-label">
        <span>{label}</span>
        <small>{notice[field] ? "Color." + notice[field] : "default"}</small>
      </div>
      <div className="studio-token-swatches" role="radiogroup" aria-label={label}>
        <button
          type="button"
          role="radio"
          aria-checked={!notice[field]}
          aria-label="Default"
          title="Default"
          className={!notice[field] ? "is-selected" : undefined}
          disabled={readOnly}
          onClick={() => set({ [field]: undefined })}
        >
          <span className="studio-token-swatch studio-notice-default" aria-hidden="true" />
        </button>
        {colors.map((name) => (
          <button
            key={name}
            type="button"
            role="radio"
            aria-checked={notice[field] === name}
            aria-label={name}
            title={name}
            className={notice[field] === name ? "is-selected" : undefined}
            disabled={readOnly}
            onClick={() => set({ [field]: name })}
          >
            <span className="studio-token-swatch" style={{ background: tokenColor(name) }} aria-hidden="true" />
          </button>
        ))}
      </div>
    </div>
  );
  return (
    <section className="studio-inspect-properties" aria-label="Messages">
      <header className="studio-inspect-properties-head">
        <div>
          <h2>Messages</h2>
          <small>What ShowMessage and actions show · Config</small>
        </div>
        {onClose && (
          <button type="button" className="studio-icon-button" aria-label="Back to the files" title="Back to the files" onClick={onClose}>
            <MdClose aria-hidden="true" />
          </button>
        )}
      </header>
      <div className="studio-inspect-properties-body">
        <div
          className={"studio-notice-sample" + (notice.position === "top" ? " is-top" : "")}
          style={{ background: notice.background ? tokenColor(notice.background) : undefined, color: notice.color ? tokenColor(notice.color) : undefined }}
        >
          Added to your cart
        </div>
        {swatches("Background", "background")}
        {swatches("Text", "color")}
        <div className="studio-visual-field">
          <div className="studio-visual-field-label">
            <span>Where</span>
          </div>
          <div className="studio-token-chips" role="radiogroup" aria-label="Where">
            {(["bottom", "top"] as const).map((place) => (
              <button
                key={place}
                type="button"
                role="radio"
                aria-checked={(notice.position ?? "bottom") === place}
                className={(notice.position ?? "bottom") === place ? "is-selected" : undefined}
                disabled={readOnly}
                onClick={() => set({ position: place === "bottom" ? undefined : place })}
              >
                {place === "bottom" ? "Bottom" : "Top"}
              </button>
            ))}
          </div>
        </div>
        <label className="studio-visual-field">
          <span className="studio-visual-field-label">
            <span>Shows for</span>
            <small>{notice.seconds ?? 4} seconds</small>
          </span>
          <input
            type="range"
            min={1}
            max={10}
            step={0.5}
            value={notice.seconds ?? 4}
            disabled={readOnly}
            aria-label="Seconds it shows for"
            onChange={(event) => {
              const seconds = Number(event.target.value);
              set({ seconds: seconds === 4 ? undefined : seconds });
            }}
          />
        </label>
        {notice.background && notice.color && notice.background === notice.color && (
          <p className="studio-inspect-properties-note">The text is the background's colour: it won't be readable.</p>
        )}
      </div>
    </section>
  );
}
