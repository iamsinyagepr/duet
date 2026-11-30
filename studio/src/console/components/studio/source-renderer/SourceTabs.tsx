import { type ReactNode, useState } from "react";

/** Tabs in the preview: its labels in the tabStyle (underline, pill or segmented) and the chosen one's content. */
export function SourceTabs({
  tabs,
  initial,
  tabStyle = "underline",
  sourceAttributes,
}: {
  sourceAttributes?: Record<string, string | undefined>;
  tabs: { label: string; child: ReactNode }[];
  initial: number;
  tabStyle?: string;
}) {
  const [active, setActive] = useState(initial);
  const current = Math.min(active, Math.max(0, tabs.length - 1));
  return (
    <div {...sourceAttributes} className={`source-tabs source-tabs-${tabStyle}`}>
      <div role="tablist" aria-label="Preview tabs">
        {tabs.map((tab, index) => (
          <button
            type="button"
            role="tab"
            key={index}
            aria-selected={current === index}
            tabIndex={current === index ? 0 : -1}
            onClick={() => setActive(index)}
            onKeyDown={(event) => {
              if (event.key !== "ArrowRight" && event.key !== "ArrowLeft")
                return;
              event.preventDefault();
              const next =
                (index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) %
                tabs.length;
              setActive(next);
              (
                event.currentTarget.parentElement?.children[next] as HTMLElement
              )?.focus();
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div role="tabpanel">{tabs[current]?.child}</div>
    </div>
  );
}
