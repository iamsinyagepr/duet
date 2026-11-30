import { componentSource, editableWidgets } from "./componentSources";
import { literalValue, parseSource, lex } from "./parser";
import { validAppFiles } from "./appFiles";
import { formatSource } from "./formatter";
import type { StudioProject } from "./types";

/** Expand only the exact generated legacy wrappers; leave authored layouts untouched. */
export function expandLegacyComponentSource(source: string): string {
  const parsed = parseSource(source),
    root = parsed.root;
  if (
    !root ||
    parsed.diagnostics.length ||
    root.args.variants?.type !== "list" ||
    root.args.variants.items.length !== 1
  )
    return source;
  const variant = root.args.variants.items[0];
  if (variant.type !== "call" || !variant.args.build) return source;
  const build = variant.args.build;
  if (
    build.type !== "call" ||
    build.name !== "Column" ||
    Object.keys(build.args).sort().join(",") !== "children,gap" ||
    build.args.gap?.type !== "ref" ||
    build.args.gap.name !== "Space.md" ||
    build.args.children?.type !== "list" ||
    build.args.children.items.length !== 1
  )
    return source;
  const call = build.args.children.items[0];
  if (
    call.type !== "call" ||
    !editableWidgets.includes(call.name) ||
    ["StoreHeader", "StoreMenu"].includes(call.name) ||
    literalValue(root.args.description) !==
      "Custom " +
        call.name +
        " composition. Its own named widget calls the original flow widget."
  )
    return source;
  if (
    Object.entries(call.args).some(
      ([key, node]) => node.type !== "ref" || node.name !== "options." + key,
    )
  )
    return source;
  if (
    root.args.states &&
    (root.args.states.type !== "list" || root.args.states.items.length)
  )
    return source;
  const replacement = componentSource(call.name),
    next = parseSource(replacement).root!;
  const nextVariant = next.args.variants;
  if (nextVariant.type !== "list" || nextVariant.items[0]?.type !== "call")
    return source;
  const body = nextVariant.items[0].args.build;
  if (!body) return source;
  const changes = [
    {
      from: build.from,
      to: build.to,
      text: replacement.slice(body.from, body.to),
    },
  ];
  const states = next.args.states;
  if (states) {
    const text = replacement.slice(states.from, states.to);
    if (root.args.states) changes.push({ ...root.args.states, text });
    else {
      const from = lex(source).find(
        (token) => token.from > root.from && token.text === "(",
      )!.to;
      changes.push({ from, to: from, text: "states: " + text + ", " });
    }
  }
  for (const change of changes.sort((a, b) => b.from - a.from))
    source =
      source.slice(0, change.from) + change.text + source.slice(change.to);
  return formatSource(source);
}

export function ensureEditableComponentSources<T extends StudioProject>(
  project: T,
): T {
  if (!project.componentSources) return project;
  let changed = false;
  const componentSources = Object.fromEntries(
    Object.entries(project.componentSources).map(([name, source]) => {
      try {
        const next = expandLegacyComponentSource(source);
        changed ||= next !== source;
        return [name, next];
      } catch {
        return [name, source];
      }
    }),
  );
  const next = { ...project, componentSources };
  return changed && validAppFiles(next) ? next : project;
}
