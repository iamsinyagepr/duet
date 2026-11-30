/**
 * Built-in widgets a project can take its own copy of, as Duet: none now.
 * The storefront's screens and controls were built in once; a storefront is
 * Duet pages now (the storefront app, storeTemplateKit.ts), each importing
 * what it reads and drawing it with Duet's own widgets.
 */
export const editableWidgets: string[] = [];

/** A built-in widget's own source: there are none to take. */
export function componentSource(name: string): string {
  throw new Error(`${name} has no source of its own to edit.`);
}
