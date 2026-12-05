import type { ReactNode } from "react";

type IconName =
  | "arrow-right"
  | "book"
  | "browser"
  | "check"
  | "code"
  | "copy"
  | "database"
  | "edit"
  | "github"
  | "layers"
  | "moon"
  | "monitor"
  | "plus"
  | "rotate"
  | "sparkles"
  | "sun"
  | "terminal"
  | "windows";

const paths: Record<IconName, ReactNode> = {
  "arrow-right": <path d="M5 12h14m-7-7 7 7-7 7" />,
  book: <path d="M12 7v14m0-14C9.5 5.3 6.4 5 3 6v13c3.4-1 6.5-.7 9 1m0-13c2.5-1.7 5.6-2 9-1v13c-3.4-1-6.5-.7-9 1" />,
  browser: <path d="M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Zm-1 5h18M6 6.5h.01m2.5 0h.01m2.5 0h.01" />,
  check: <path d="m5 12 4 4L19 6" />,
  code: <path d="m8 8-4 4 4 4m8-8 4 4-4 4m-3-12-2 16" />,
  copy: <path d="M8 8V4h12v12h-4M4 8h12v12H4z" />,
  database: <path d="M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3Zm0 0v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" />,
  edit: <path d="m15 5 4 4M4 20l4-.8L19 8a2.8 2.8 0 0 0-4-4L4 15z" />,
  github: (
    <path
      className="icon-fill"
      d="M12 .3a12 12 0 0 0-3.8 23.4c.6.1.8-.3.8-.6v-2.1c-3.3.7-4-1.4-4-1.4-.5-1.3-1.3-1.7-1.3-1.7-1.1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1.1 1.8 2.8 1.3 3.5 1 .1-.8.4-1.3.8-1.6-2.7-.3-5.5-1.3-5.5-5.9 0-1.3.5-2.4 1.2-3.2-.1-.3-.5-1.5.1-3.2 0 0 1-.3 3.3 1.2a11.5 11.5 0 0 1 6 0c2.3-1.5 3.3-1.2 3.3-1.2.7 1.7.3 2.9.1 3.2.8.8 1.2 1.9 1.2 3.2 0 4.6-2.8 5.6-5.5 5.9.4.4.8 1.1.8 2.2v3.2c0 .3.2.7.8.6A12 12 0 0 0 12 .3Z"
    />
  ),
  layers: <path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5" />,
  moon: <path d="M20.4 15.4A8.5 8.5 0 0 1 8.6 3.6 8.5 8.5 0 1 0 20.4 15.4Z" />,
  monitor: <path d="M3 4h18v13H3zM8 21h8m-4-4v4" />,
  plus: <path d="M12 5v14m-7-7h14" />,
  rotate: <path d="M20 7v5h-5M4 17v-5h5m-4-2a7 7 0 0 1 12-3l3 3M4 14l3 3a7 7 0 0 0 12-3" />,
  sparkles: <path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Zm7 11 1 2.5 2.5 1-2.5 1L19 21l-1-2.5-2.5-1 2.5-1L19 14ZM5 3l.8 2.2L8 6l-2.2.8L5 9l-.8-2.2L2 6l2.2-.8L5 3Z" />,
  sun: <path d="M12 3v2m0 14v2M5.6 5.6 7 7m10 10 1.4 1.4M3 12h2m14 0h2M5.6 18.4 7 17m10-10 1.4-1.4M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z" />,
  terminal: <path d="M4 5h16v14H4zm4 5 3 2-3 2m5 0h3" />,
  windows: <path className="icon-fill" d="M2.5 4.6 10.2 3.5v7.9H2.5zm8.7-1.2L21.5 2v9.4H11.2zM2.5 12.6h7.7v7.9l-7.7-1.1zm8.7 0h10.3V22l-10.3-1.4z" />,
};

export function Icon({ name }: { name: IconName }) {
  return (
    <svg
      className={`icon icon-${name}`}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {paths[name]}
    </svg>
  );
}
