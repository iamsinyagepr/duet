import { useId } from "react";
import { MdErrorOutline, MdCheckCircle, MdAdd } from "react-icons/md";
import { pageRequirements } from "../../../../lib/studio/pageChecklist";

/**
 * What this page has to be able to do: a pill (missing count, or all set)
 * that opens the list, where missing ones can be added.
 */
export function PageChecklist({
  results,
  readOnly,
  open,
  onToggle,
  onShow,
  onAdd,
}: {
  results: ReturnType<typeof pageRequirements>;
  readOnly: boolean;
  open: boolean;
  onToggle: () => void;
  onShow: (at: { from: number; to: number; name: string }) => void;
  onAdd: (snippet: string) => void;
}) {
  const id = useId();
  const missing = results.filter((item) => !item.met).length;
  return (
    <div className="studio-page-checklist">
      <button
        type="button"
        className={"studio-checklist-pill " + (missing ? "is-missing" : "is-met")}
        aria-label={"Page checklist, " + (missing ? `${missing} missing` : "all set")}
        aria-expanded={open}
        aria-controls={id}
        onClick={onToggle}
      >
        {missing ? <MdErrorOutline aria-hidden="true" /> : <MdCheckCircle aria-hidden="true" />}
        <span>Page checklist</span>
        <small>{missing ? `${missing} missing` : "All set"}</small>
      </button>
      {open && (
        <div id={id} className="studio-checklist-panel" role="region" aria-label="Page checklist">
          <ul>
            {results.map((item) => (
              <li key={item.id} className={item.met ? "is-met" : "is-missing"}>
                {item.met ? <MdCheckCircle aria-hidden="true" /> : <MdErrorOutline aria-hidden="true" />}
                <div>
                  <strong>{item.label}</strong>
                  <small>
                    {item.met ? (item.via ? `Provided by ${item.via}.` : `Done by ${item.at?.name}.`) : item.description}
                  </small>
                </div>
                {item.met && item.at ? (
                  <button type="button" className="studio-text-button" onClick={() => onShow(item.at!)}>
                    Show
                  </button>
                ) : (
                  !readOnly && (
                    <button type="button" className="studio-visual-add" title={item.snippet} onClick={() => onAdd(item.snippet)}>
                      <MdAdd aria-hidden="true" /> Add
                    </button>
                  )
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
