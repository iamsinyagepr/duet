/**
 * Finding what a guide points at on the live page, by what a person sees:
 * a button's words, a tab's name, a field's label, a switch's name, a
 * group's label. No hooks in the components: a guide reads the page the
 * way its reader does, so it follows the UI as long as the words do.
 *
 * Changing a label a guide uses breaks that guide's step (it waits, saying
 * what it's looking for); `npm run typecheck` won't catch it, so a renamed
 * button means a look at tours.ts.
 */

export type TargetKind = 'button' | 'tab' | 'field' | 'switch' | 'group' | 'list' | 'region';

export interface Target {
  kind: TargetKind;
  /** The words, matched ignoring case and spacing; a trailing … matches a prefix. */
  name: string;
}

const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();

function matches(text: string | null | undefined, name: string): boolean {
  const want = norm(name);
  // A button's icons can read as text ("+ New store", "Create store →"):
  // what's on screen is matched without them.
  const have = norm(text).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N})]+$/gu, '');
  if (!have) return false;
  return want.endsWith('…') ? have.startsWith(want.slice(0, -1)) : have === want;
}

/** On screen and not hidden: something a person could point at. */
function shown(element: Element): boolean {
  if (element.closest('[data-how-to]')) return false; // the guide's own parts
  const rect = element.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return false;
  const style = getComputedStyle(element);
  return style.visibility !== 'hidden' && style.display !== 'none';
}

/** A button's accessible name, near enough: its label, else its words. */
const buttonName = (el: Element) => el.getAttribute('aria-label') || el.textContent;

function candidates(kind: TargetKind, name: string): Element[] {
  const all = (selector: string) => Array.from(document.querySelectorAll(selector));
  switch (kind) {
    case 'button':
      return all('button, a[href], [role="button"]').filter(
        (el) => matches(buttonName(el), name) || matches(el.getAttribute('title'), name),
      );
    case 'tab':
      return all('[role="tab"]').filter((el) => matches(el.textContent, name) || matches(el.getAttribute('title'), name));
    case 'switch':
      return all('[role="switch"], input[type="checkbox"]').filter((el) => matches(el.getAttribute('aria-label'), name));
    case 'group':
      return all('[role="radiogroup"], [role="group"], [role="tablist"]').filter((el) =>
        matches(el.getAttribute('aria-label'), name),
      );
    case 'list':
      // A list by its label: the Stores rows, the Brands cards.
      return all('ul[aria-label], ol[aria-label]').filter((el) => matches(el.getAttribute('aria-label'), name));
    case 'region':
      return all('[aria-label]').filter((el) => matches(el.getAttribute('aria-label'), name));
    case 'field':
      // The console's fields are a <label> around a caption and the input;
      // a search box may only have an aria-label.
      return [
        ...all('label').filter((el) =>
          Array.from(el.children).some((child) => child.tagName === 'SPAN' && matches(child.textContent, name)),
        ),
        ...all('input[aria-label], textarea[aria-label], select[aria-label]').filter((el) =>
          matches(el.getAttribute('aria-label'), name),
        ),
      ];
  }
}

/**
 * The element a target names, or null while it isn't on screen. When a
 * dialog or sheet is open, what's in it wins: "Name" in the New store sheet,
 * not a "Name" behind it.
 */
export function findTarget(target: Target): HTMLElement | null {
  const found = candidates(target.kind, target.name).filter(shown) as HTMLElement[];
  if (found.length === 0) return null;
  const dialogs = Array.from(document.querySelectorAll('[role="dialog"], [aria-modal="true"]')).filter(shown);
  const top = dialogs.at(-1);
  return (top && found.find((el) => top.contains(el))) || found[0];
}
