// Synced from Duet Studio (studio/src/components/studio/studio-docs/Example.tsx). Edit it there, then npm run sync.
import { useState } from "react";
import { MdContentCopy } from "react-icons/md";
import { type ReferenceEntry } from "../../../lib/studio/registry";

export function Example({ item }: { item: ReferenceEntry }) {
  const [message, setMessage] = useState("");
  return (
    <div className="studio-docs-example">
      <div>
        <span>Usage</span>
        <button
          type="button"
          aria-label={"Copy " + item.name + " example"}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(item.usage);
              setMessage("Copied");
            } catch {
              setMessage("Select the example text to copy.");
            }
          }}
        >
          <MdContentCopy />
          {message || "Copy"}
        </button>
      </div>
      <pre>
        <code>{item.usage}</code>
      </pre>
    </div>
  );
}
