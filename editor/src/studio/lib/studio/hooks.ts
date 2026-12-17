// Synced from Duet Studio (studio/src/lib/studio/hooks.ts). Edit it there, then npm run sync.
// A package's triggers and actions, as the editors check them (cdsl/hooks.go
// keeps the same rules for duet check and the builds). A package declares
// them in its duet.json's package and carries them out in its
// custom/<Module>.tsx and custom/<Module>.dart; a page reacts to a trigger
// with On(trigger: Notifications.message, do: …) and runs an action as it
// runs a built-in one: Button(onTap: Notifications.enable()).
import type { ReferenceEntry } from "./registry";

/** One trigger or action a package declares. */
export interface Hook {
  description?: string;
  /** What it's given, by name (string, number, boolean or json); "name!" for one it can't do without. */
  params?: Record<string, string>;
  /** What a trigger's event holds, or what an action's onDone gets as event. */
  event?: Record<string, string>;
}

/** One package's triggers and actions. */
export interface PackageHooks {
  /** Its name (notifications). */
  package: string;
  /** Its name in pages (Notifications), and its custom/ files'. */
  module: string;
  triggers?: Record<string, Hook>;
  actions?: Record<string, Hook>;
}

let projectHooks: PackageHooks[] = [];

/** The project's packages' triggers and actions, from now on. */
export function setProjectHooks(hooks: PackageHooks[] | undefined) {
  projectHooks = hooks ?? [];
}

export function getProjectHooks(): PackageHooks[] {
  return projectHooks;
}

/** A package's name in pages: google-maps is GoogleMaps. */
export function moduleName(pkg: string): string {
  return pkg
    .split("-")
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join("");
}

function findHook(name: string, action: boolean): Hook | undefined {
  const [module, hook, ...rest] = name.split(".");
  if (!hook || rest.length) return undefined;
  for (const pkg of projectHooks) {
    if (pkg.module !== module) continue;
    const set = action ? pkg.actions : pkg.triggers;
    if (set && Object.hasOwn(set, hook)) return set[hook];
  }
  return undefined;
}

export const findTrigger = (name: string) => findHook(name, false);
export const findAction = (name: string) => findHook(name, true);
export const isModule = (name: string) => projectHooks.some((pkg) => pkg.module === name);

const registryType = (type: string) => ({ string: "String", number: "Number", boolean: "Bool" })[type] ?? "Any";

/** A hook as a call of it is checked: its params, and an action's onDone and onError. */
export function hookEntry(name: string, hook: Hook, action: boolean): ReferenceEntry {
  const parameters: Record<string, string> = {};
  const required: string[] = [];
  for (const key of Object.keys(hook.params ?? {}).sort()) {
    const param = key.replace(/!$/, "");
    parameters[param] = registryType(hook.params![key]);
    if (key.endsWith("!")) required.push(param);
  }
  if (action) Object.assign(parameters, { onDone: "Action", onError: "Action" });
  return { name, group: action ? "Actions" : "Values", description: hook.description ?? "", parameters, required, usage: name + "()" };
}

/** What event holds where a hook's event is given. */
export function eventScope(fields: Record<string, string> | undefined): Record<string, string> {
  const typed: Record<string, string> = {};
  for (const [name, type] of Object.entries(fields ?? {})) typed[name] = ["string", "number", "boolean"].includes(type) ? type : "json";
  return typed;
}

export const errorEvent = { error: "string" };

/** On's trigger's name: Notifications.message, as a name or a call. */
export function triggerName(trigger: { type: string; name?: string } | undefined): string {
  return trigger && (trigger.type === "ref" || trigger.type === "call") ? (trigger.name ?? "") : "";
}
