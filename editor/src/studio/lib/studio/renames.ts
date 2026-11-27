// Synced from Upskale Studio (upskaleapp/src/lib/studio/renames.ts). Edit it there, then npm run sync.
// Names Flux has replaced, and the source rewrite that moves a project to
// the new ones: Studio runs it as a project opens; the flux CLI's flux
// migrate on a folder (flux: cdsl/renames.go, the same table). The old names
// keep working, with a warning.

/** An old name and the one it is now. */
export const RENAMED: Readonly<Record<string, string>> = {
  SavePreviewAddress: "SaveAddress",
  ResetPreviewPassword: "ResetPassword",
  SignOutPreviewCustomer: "SignOut",
};

/** Old names still accepted with a warning, but not rewritten (their arguments differ). */
export const SUPERSEDED: Readonly<Record<string, string>> = {
  SubmitExampleOrder: "PlaceOrder",
};

/**
 * A source with each old name called (Name followed by "(") renamed,
 * outside strings and comments; the same source when there's none.
 */
export function renameSource(source: string): string {
  let out = "";
  let i = 0;
  while (i < source.length) {
    const c = source[i];
    if (c === '"') {
      // A string, its ${…} included: as it is.
      let j = i + 1;
      let depth = 0;
      while (j < source.length) {
        if (source[j] === "\\") j += 2;
        else if (depth === 0 && source[j] === '"') break;
        else {
          if (source.startsWith("${", j)) depth++, j++;
          else if (depth > 0 && source[j] === "}") depth--;
          j++;
        }
      }
      out += source.slice(i, j + 1);
      i = j + 1;
    } else if (source.startsWith("//", i)) {
      const end = source.indexOf("\n", i);
      const stop = end < 0 ? source.length : end;
      out += source.slice(i, stop);
      i = stop;
    } else if (source.startsWith("/*", i)) {
      const end = source.indexOf("*/", i + 2);
      const stop = end < 0 ? source.length : end + 2;
      out += source.slice(i, stop);
      i = stop;
    } else if (/[A-Za-z_]/.test(c) && (i === 0 || !/[A-Za-z0-9_.]/.test(source[i - 1]))) {
      let j = i;
      while (j < source.length && /[A-Za-z0-9_]/.test(source[j])) j++;
      const word = source.slice(i, j);
      const called = /^\s*\(/.test(source.slice(j));
      out += called && Object.hasOwn(RENAMED, word) ? RENAMED[word] : word;
      i = j;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}
