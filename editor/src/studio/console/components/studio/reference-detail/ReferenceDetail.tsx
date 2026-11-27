// Synced from Upskale Studio (upskaleapp/src/console/components/studio/reference-detail/ReferenceDetail.tsx). Edit it there, then npm run sync.
import type { ReferenceEntry } from "../../../../lib/studio/registry";

/**
 * A Duet reference entry as the editor's info card shows it (editorHover.ts):
 * its group, what it is, its parameters (each with its type and whether it's
 * required) and a usage snippet.
 */
export function ReferenceDetail({ entry, hint }: { entry: ReferenceEntry; hint?: string }) {
  const parameters = Object.entries(entry.parameters);
  return (
    <div className="studio-reference-detail cdsl-hover-card" aria-live="polite">
      <div className="cdsl-hover-heading">
        <h3>{entry.name}</h3>
        <small>{entry.group}</small>
      </div>
      <p>{entry.description}</p>
      <h4>Parameters</h4>
      {parameters.length ? (
        <table>
          <thead>
            <tr>
              <th>Parameter</th>
              <th>Type</th>
              <th>Required</th>
            </tr>
          </thead>
          <tbody>
            {parameters.map(([name, type]) => (
              <tr key={name}>
                <td>
                  <code>{name}</code>
                </td>
                <td>{type}</td>
                <td>{entry.required.includes(name) ? "Yes" : "Optional"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p>No parameters.</p>
      )}
      <h4>Usage</h4>
      <pre>
        <code>{entry.usage}</code>
      </pre>
      {hint && <small className="studio-reference-detail-hint">{hint}</small>}
    </div>
  );
}

export default ReferenceDetail;
