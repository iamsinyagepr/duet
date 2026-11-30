import { SiClaude } from "react-icons/si";
import { GaugeIcon, DeviceIcon, ProjectIcon, DocsIcon, ThemeIcon, ServerIcon } from "../../../../components/icons";

/** Use the dashboard's 24px outline icon style throughout the workspace rail. */
export function WorkspaceNavigationIcon({ label }: { label: string }) {
  if (label === "Editor") return <GaugeIcon />;
  if (label === "Preview") return <DeviceIcon />;
  if (label === "Navigator") return <ProjectIcon />;
  if (label === "Docs") return <DocsIcon />;
  if (label === "Preview settings") return <ThemeIcon />;
  if (label === "Live storefront data") return <ServerIcon />;
  // Anthropic's own mark, in its own colour.
  if (label === "Claude") return <SiClaude aria-hidden="true" className="h-[18px] w-[18px] shrink-0 text-claude" />;
  let path = "";
  if (label === "Source" || label === "Review Flutter code")
    path = "m8 7-5 5 5 5m8-10 5 5-5 5m-3-13-2 16";
  else if (label === "Project details")
    path =
      "M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8l-5-5Zm0 0v5h5M9 12h6m-6 4h6";
  else if (label === "Config") path = "M4 7h16M4 17h16M8 4v6m8 4v6";
  else if (label.startsWith("Export "))
    path = "M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5";
  else if (label === "Revision history")
    path = "M3 11a9 9 0 1 1 2.6 7.4M3 5v6h6m3-4v5l3 2";
  else if (label === "Save draft")
    path =
      "M5 3h12l4 4v13a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a2 2 0 0 1 2-2Zm2 0v6h10V3M7 21v-8h10v8";
  else if (label === "Review release")
    path = "M21 12a9 9 0 1 1-3-6.7M8 11l4 4 9-11";
  else return <ProjectIcon />;
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-[18px] w-[18px] shrink-0"
    >
      <path d={path} stroke="currentColor" />
    </svg>
  );
}

export default WorkspaceNavigationIcon;
