import { Loading } from "./Loading";

/**
 * The app while the account loads: the page's ground and the loading
 * animation in its middle. No sketched rail or nav — the real ones arrive
 * with the account.
 */
export function AppShellSkeleton() {
  return (
    <div className="flex min-h-[var(--app-height)] items-center justify-center bg-page">
      <Loading label="your account" />
    </div>
  );
}
