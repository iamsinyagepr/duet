import { storage } from '../platform';
/**
 * Light or dark, and who decides.
 *
 * Three rules, in order:
 *
 * 1. **An explicit choice wins, on every machine and every reload.** It is
 *    stored under `upskale.theme` — the same key the inline script in
 *    `index.html` reads, and the two must not drift.
 * 2. **With no choice made, the machine decides**, and keeps deciding: a laptop
 *    that switches at sunset switches this with it, without a reload.
 * 3. **The attribute is stamped before the first paint**, by that inline
 *    script rather than by React. Doing it here instead would paint the light
 *    theme and then correct it, which is a white flash in a dark room — the
 *    one moment a dark theme exists to avoid.
 */
export type Theme = 'light' | 'dark';

const KEY = 'upskale.theme';

const query = () =>
  typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : null;

function systemTheme(): Theme {
  return query()?.matches ? 'dark' : 'light';
}

/** What the machine is asking for, whatever has been chosen over it. */
export { systemTheme };

/** The choice somebody made, or null if they have not made one. */
export function storedTheme(): Theme | null {
  try {
    const value = storage.get(KEY);
    return value === 'light' || value === 'dark' ? value : null;
  } catch {
    // A private window, or storage blocked. Following the machine is a
    // correct answer here; throwing would take the page down over a colour.
    return null;
  }
}

export function currentTheme(): Theme {
  return storedTheme() ?? systemTheme();
}

/** Put it on the document, where the CSS variables are switched. */
export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
}

/** Choose one, and remember it. */
export function chooseTheme(theme: Theme) {
  try {
    storage.set(KEY, theme);
  } catch {
    /* Not remembered, but still applied for this tab. */
  }
  applyTheme(theme);
}

/**
 * Hand the decision back to the machine.
 *
 * The absence of the key is what "system" means — there is no third stored
 * value — so following the machine again is a delete, and the page has to be
 * repainted from `systemTheme()` because nothing else will do it until the next
 * sunset.
 */
export function clearTheme() {
  try {
    storage.remove(KEY);
  } catch {
    /* Nothing was stored to remove. */
  }
  applyTheme(systemTheme());
}

/**
 * Follow the machine while there is no explicit choice.
 *
 * Returns the unsubscribe, so it drops straight into a `useEffect`.
 */
export function watchSystem(onChange: (theme: Theme) => void): () => void {
  const mq = query();
  if (!mq) return () => {};

  const handler = () => {
    if (!storedTheme()) onChange(mq.matches ? 'dark' : 'light');
  };

  mq.addEventListener('change', handler);
  return () => mq.removeEventListener('change', handler);
}
