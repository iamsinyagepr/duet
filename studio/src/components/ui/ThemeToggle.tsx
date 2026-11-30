import { useState, useEffect } from 'react';
import type { Theme } from '../../lib/theme';
import { currentTheme, watchSystem, applyTheme, chooseTheme } from '../../lib/theme';
import { SunIcon } from "./SunIcon";
import { MoonIcon } from "./MoonIcon";

/**
 * Light or dark, in one button.
 *
 * **A toggle, not a three-way menu.** The third state — "follow the machine" —
 * is where everybody starts and is what the button is for leaving, so putting
 * it in a dropdown spends a menu on the option nobody clicks. Somebody who
 * wants it back clears the site's storage, and until they choose at all this
 * follows the machine on its own.
 *
 * The icon shows the destination rather than the current state: a sun means
 * "make it light", which is what a person is reaching for when they press it.
 */
export function ThemeToggle({
  className = '',
  labelClassName,
}: {
  className?: string;
  /** Also name what it switches to, in a span with this class (the desktop rail's pill). */
  labelClassName?: string;
}) {
  // Unknown until mounted: a prerendered page can't know the visitor's theme,
  // so the first render matches the server's and both icons are drawn, the
  // stylesheet showing the right one from the theme index.html stamped.
  const [theme, setTheme] = useState<Theme | null>(null);

  // No stored choice means the machine decides, including when it changes at
  // sunset while the tab is open.
  useEffect(() => {
    setTheme(currentTheme());
    return watchSystem(setTheme);
  }, []);

  // The inline script in index.html already stamped the first one; this keeps
  // the document in step with every one after it.
  useEffect(() => {
    if (theme) applyTheme(theme);
  }, [theme]);

  const next: Theme = (theme ?? 'light') === 'dark' ? 'light' : 'dark';
  const label = theme ? `Switch to the ${next} theme` : 'Switch to the other theme';

  return (
    <button
      type="button"
      onClick={() => {
        const to: Theme = (theme ?? currentTheme()) === 'dark' ? 'light' : 'dark';
        chooseTheme(to);
        setTheme(to);
      }}
      aria-label={label}
      title={label}
      className={`lift inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-text transition-colors hover:bg-surface hover:text-ink ${className}`}
    >
      <span className="theme-icon-to-light"><SunIcon /></span>
      <span className="theme-icon-to-dark"><MoonIcon /></span>
      {labelClassName && <span className={labelClassName}>{theme === 'dark' ? 'Light theme' : 'Dark theme'}</span>}
    </button>
  );
}
