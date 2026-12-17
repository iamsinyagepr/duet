// Synced from Duet Studio (studio/src/lib/studio/languageService.ts). Edit it there, then npm run sync.
import { RENAMED, SUPERSEDED } from "./renames";
import { errorEvent, eventScope, findAction, findTrigger, hookEntry, isModule, triggerName } from "./hooks";
import { bestPracticeHints } from "./bestPractices";
import { isIconName } from "./iconNames";
import { FLUTTER_PLACEHOLDERS } from "./flutterSupport";
import { validInputName } from "./formRuntime";
import {
  rootBindingTypes,
  notImportedMessage,
  referenceType,
  expressionType,
  fieldsType,
  LAMBDA_FUNCTIONS,
  lambdaItemType,
  elementType,
  bindingFields,
  type BindingScope,
} from "./dataBindings";
import { componentReferences } from "./projectComponents";
import { importScope, routeParams } from "./pageData";
import { readComponentData, readPageFields } from "./pageSource";
import { dataOptionType, pageVariant } from "./pageModel";
import { activeCustomTokens } from "./projectConfig";
import type { ReferenceEntry } from "./registry";
import {
  constructorRegistry,
  functionRegistry,
  tokenFamilies,
} from "./registry";
import {
  childrenOf,
  literalValue,
  parseSource,
  type Expr,
  type CallExpr,
} from "./parser";
export interface StudioDiagnostic {
  code: string;
  severity: "error" | "warning" | "info";
  message: string;
  from: number;
  to: number;
}
export interface SourceAnalysis {
  source: string;
  root?: CallExpr;
  diagnostics: StudioDiagnostic[];
  variants: CallExpr[];
  options: CallExpr[];
  parts: Map<string, Expr>;
  states: Map<string, Expr>;
  /** Let(...)'s values by name, in order: each read where it's named. */
  lets: Map<string, Expr>;
  /** Each Let's type, as the names after it read it. */
  letTypes: Map<string, string>;
  /** The states kept between visits (saved: true), in order. */
  saved: string[];
  kind: string;
  name: string;
}
export const productFields = Object.keys(bindingFields("PreviewProduct"));
export const storeFields = Object.keys(bindingFields("Store"));
const widgetGroups = [
  "Layout",
  "Content",
  "Behavior",
  "Composition",
  "Storefront",
  "Storefront controls",
  "Components",
  "Forms",
  "Library",
];
/** A value fixed in the source: a literal, or a list or record of them. */
function fixedValue(node: Expr): boolean {
  if (node.type === "literal") return !node.segments;
  if (node.type === "unary" && node.op === "-") return numericLiteral(node) !== undefined;
  if (node.type === "list") return node.items.every(fixedValue);
  if (node.type === "record") return Object.values(node.entries).every(fixedValue);
  return false;
}
function numericLiteral(node: Expr | undefined): number | undefined {
  const value = literalValue(node);
  if (typeof value === "number") return value;
  if (node?.type === "unary" && node.op === "-") {
    const child = numericLiteral(node.child);
    return child === undefined ? undefined : -child;
  }
  return undefined;
}
export function analyzeSource(
  source: string,
  components: ReadonlyMap<string, ReferenceEntry> = new Map(),
  currentComponent?: string,
  /**
   * A page's data by name, with their types (pageData's importScope), for a
   * source that doesn't declare its own: one with data: [...] uses that.
   */
  data: Record<string, string> = {},
  /** The project's lib.duet: its lets, in scope here before the source's own. */
  lib?: SharedLib,
): SourceAnalysis {
  const parsed = parseSource(source);
  const result: SourceAnalysis = {
    source,
    ...parsed,
    variants: [],
    options: [],
    parts: new Map(),
    states: new Map(),
    lets: new Map(),
    letTypes: new Map(),
    saved: [],
    kind: "",
    name: "",
  };
  const root = parsed.root;
  if (!root) return result;
  // A Page: a page file's root (pageModel.ts). Its route, data and SEO are
  // checked as page settings, not as widgets, and its data is in scope; its
  // one build is presented as a variant, so everything that reads variants
  // (the preview, the compilers) reads a page the same way.
  const isPage = root.name === "Page";
  // A page's own $params, read as route.storeId wherever it is.
  let ownParams: string[] = [];
  if (isPage) {
    const page = readPageFields(source, root);
    ownParams = page.path ? routeParams(page.path) : [];
    if (page.has.data) data = importScope(page.data);
    for (const problem of page.problems)
      result.diagnostics.push({ code: "page-data", severity: "error", ...problem });
  } else if (root.name === "Component" && root.args.data) {
    // A component's usingClient: the customer's own data, and what it
    // fetches itself where it's drawn, its params from its options.
    const own = readComponentData(root);
    for (const problem of own.problems) result.diagnostics.push({ code: "page-data", severity: "error", ...problem });
    data = { ...data, ...importScope(own.data) };
  }
  function issue(node: Expr, message: string, code = "local-check") {
    if (result.diagnostics.length < 60)
      result.diagnostics.push({
        code,
        severity: "error",
        message,
        from: node.from,
        to: node.to,
      });
  }
  const list = (node: Expr | undefined) =>
    node?.type === "list" ? node.items : [];
  const text = (node: Expr | undefined) => String(literalValue(node) ?? "");
  result.variants = isPage
    ? [pageVariant(root)].filter((node): node is CallExpr => !!node)
    : list(root.args.variants).filter(
        (node): node is CallExpr => node.type === "call" && node.name === "Variant",
      );
  result.options = isPage
    ? []
    : list(root.args.options).filter(
        (node): node is CallExpr =>
          node.type === "call" && node.name.endsWith("Option"),
      );
  result.kind = isPage
    ? "page"
    : root.args.kind?.type === "ref"
      ? root.args.kind.name.split(".")[1]
      : "";
  result.name = text(root.args.name);
  for (const part of list(root.args.parts)) {
    if (part.type === "call" && part.name === "Part" && part.args.build) {
      const name = text(part.args.name);
      if (result.parts.has(name)) issue(part, "Duplicate part: " + name);
      result.parts.set(name, part.args.build);
    }
  }
  for (const state of list(root.args.states))
    if (state.type === "call" && literalValue(state.args.saved) === true && !result.saved.includes(text(state.args.name)))
      result.saved.push(text(state.args.name));
  for (const state of list(root.args.states)) {
    if (state.type === "call" && (state.name === "ListState" || state.name === "RecordState") && state.args.default) {
      // A list or a record of fixed values.
      const name = text(state.args.name);
      if (!validInputName(name)) issue(state, "State names must be valid identifiers.");
      if (result.states.has(name)) issue(state, "Duplicate state: " + name);
      const given = state.args.default;
      if (given.type !== (state.name === "ListState" ? "list" : "record") || !fixedValue(given))
        issue(state, state.name === "ListState" ? "A List state's default is a list of fixed values." : "A Record state's default is a record of fixed values.");
      result.states.set(name, given);
      continue;
    }
    if (
      state.type === "call" &&
      ["BoolState", "StringState", "NumberState"].includes(state.name) &&
      state.args.default
    ) {
      const name = text(state.args.name);
      if (!validInputName(name))
        issue(state, "State names must be valid identifiers.");
      if (result.states.has(name)) issue(state, "Duplicate state: " + name);
      const defaultValue =
        state.name === "NumberState"
          ? numericLiteral(state.args.default)
          : literalValue(state.args.default);
      if (
        typeof defaultValue !==
        (
          {
            BoolState: "boolean",
            StringState: "string",
            NumberState: "number",
          } as Record<string, string>
        )[state.name]
      )
        issue(
          state,
          "State defaults must match their declared primitive type.",
        );
      result.states.set(name, state.args.default);
    }
  }
  const formIds = new Set<string>();
  function checkForms(
    node: Expr,
    active?: { names: Set<string>; node: CallExpr },
    select = false,
  ) {
    if (node.type !== "call") {
      childrenOf(node).forEach((child) => checkForms(child, active, select));
      return;
    }
    if (node.name === "Variant") formIds.clear();
    if (node.name === "Form") {
      const id = text(node.args.id);
      if (!validInputName(id))
        issue(node, "Form IDs must be valid identifiers.");
      if (formIds.has(id)) issue(node, "Duplicate form ID: " + id);
      formIds.add(id);
      if (active) issue(node, "Forms cannot be nested.");
      active = { names: new Set(), node };
    }
    const fields = ["TextField", "SearchField", "Checkbox", "SelectField", "Switch", "Slider", "RadioGroup", "FileInput"];
    if (fields.includes(node.name)) {
      const name = text(node.args.name) || text(node.args.state),
        bound = text(node.args.state);
      if (
        (active || node.args.name || node.args.state) &&
        !validInputName(name)
      )
        issue(node, "Fields need a valid name or state binding.");
      if (active && active.names.has(name))
        issue(node, "Duplicate form field: " + name);
      active?.names.add(name);
      if (!node.args.label && !node.args.ariaLabel)
        issue(node, "Fields need label or ariaLabel.");
      if (node.args.state && !result.states.has(bound))
        issue(node, "Unknown state binding: " + bound);
      const defaultValue = result.states.get(bound);
      if (node.name === "FileInput") {
        // A file is a record: { name, type, size, data }.
        if (bound && defaultValue && defaultValue.type !== "record" && !(defaultValue.type === "literal" && defaultValue.value === null))
          issue(node, "A FileInput's state is a Record: the file it holds.");
        const most = numericLiteral(node.args.maxSize);
        if (node.args.maxSize && (most === undefined || most <= 0 || most > 10)) issue(node, "maxSize is in MB: more than 0, at most 10.");
      } else if (bound && defaultValue) {
        const expected =
          node.name === "Checkbox" || node.name === "Switch"
            ? "boolean"
            : node.name === "Slider" ||
                (node.args.type?.type === "ref" && node.args.type.name === "InputType.number")
              ? "number"
              : "string";
        const value =
          expected === "number"
            ? numericLiteral(defaultValue)
            : literalValue(defaultValue);
        if (typeof value !== expected)
          issue(node, "Input type does not match the bound state.");
      }
      for (const key of ["minLength", "maxLength", "rows"]) {
        const value = numericLiteral(node.args[key]);
        if (
          value !== undefined &&
          (!Number.isInteger(value) ||
            value < (key === "minLength" ? 0 : 1) ||
            value > (key === "rows" ? 12 : 8000))
        )
          issue(node, key + " is outside the supported range.");
      }
      for (const [low, high] of [
        ["minLength", "maxLength"],
        ["min", "max"],
      ]) {
        const a = numericLiteral(node.args[low]),
          b = numericLiteral(node.args[high]);
        if (a !== undefined && b !== undefined && a > b)
          issue(node, low + " must not exceed " + high + ".");
      }
    }
    if (["SubmitButton", "ResetButton"].includes(node.name) && !active)
      issue(node, node.name + " must be inside Form.");
    if (node.name === "SelectOption" && !select)
      issue(node, "SelectOption must be inside SelectField.options.");
    if (["Append", "RemoveAt", "Update"].includes(node.name)) {
      const name = text(node.args.state),
        kind = result.states.get(name)?.type;
      if (!result.states.has(name)) issue(node, "Unknown state binding: " + name);
      else if (node.name !== "Update" && kind !== "list") issue(node, node.name + " needs a List state.");
      else if (node.name === "Update") {
        if (kind === "list" ? !node.args.index || node.args.field : kind === "record" ? !node.args.field || node.args.index : true)
          issue(node, "Update changes a List state's item (index:) or a Record state's field (field:).");
      }
    }
    if (["SetState", "Toggle"].includes(node.name)) {
      const name = text(node.args.state);
      if (!result.states.has(name))
        issue(node, "Unknown state binding: " + name);
      else if (
        node.name === "Toggle" &&
        typeof literalValue(result.states.get(name)) !== "boolean"
      )
        issue(node, "Toggle needs a BoolState.");
      else if (node.name === "SetState") {
        const assigned = literalValue(node.args.value),
          initial =
            literalValue(result.states.get(name)) ??
            numericLiteral(result.states.get(name));
        if (
          assigned !== undefined &&
          assigned !== null &&
          typeof assigned !== typeof initial
        )
          issue(node, "SetState value does not match the declared state.");
      }
    }
    if (
      node.name === "Actions" &&
      node.args.actions?.type === "list" &&
      node.args.actions.items.length > 20
    )
      issue(node, "Actions supports up to 20 steps.");
    for (const [key, child] of Object.entries(node.args))
      checkForms(
        child,
        active,
        select || ((node.name === "SelectField" || node.name === "RadioGroup") && key === "options"),
      );
    node.positional.forEach((child) => checkForms(child, active, select));
  }
  checkForms(root);
  const actionOptions = new Set(
    [
      ...result.options,
      ...result.variants.flatMap((variant) => list(variant.args.options)),
    ].flatMap((option) =>
      option.type === "call" && option.name === "ActionOption"
        ? [text(option.args.name)]
        : [],
    ),
  );
  function isAction(node: Expr): boolean {
    if (node.type === "literal") return node.value === null;
    if (node.type === "ref")
      return (
        node.name.startsWith("options.") &&
        actionOptions.has(node.name.slice(8))
      );
    if (node.type === "conditional")
      return isAction(node.yes) && isAction(node.no);
    return (
      node.type === "call" &&
      (constructorRegistry.get(node.name)?.group === "Actions" ||
        // A package's (an unknown one of a package's says so itself).
        (node.name.includes(".") && isModule(node.name.split(".")[0])))
    );
  }
  const baseScope: BindingScope = {
    ...rootBindingTypes,
    ...data,
    viewport: ["width", "height"],
    route: ["path", "pattern", "pageId", "params", ...ownParams],
    options: Object.fromEntries(
      result.options.map((option) => [text(option.args.name), dataOptionType(option) ?? "unknown"]),
    ),
    // A list or a record holds anything; the rest are read as they are.
    state: Object.fromEntries(
      [...result.states].map(([name, given]) => [name, given.type === "list" ? "json[]" : given.type === "record" ? "json" : "unknown"]),
    ),
  };
  // Where each import is (DUET.md, Data states): imports.dish.loading, .error, .empty.
  const importNames = Object.keys(data);
  if (importNames.length) baseScope.imports = Object.fromEntries(importNames.map((name) => [name, "ImportStatus"]));
  function visit(
    node: Expr,
    scope: BindingScope,
    parent?: CallExpr,
    param?: string,
  ) {
    if (node.type === "ref") {
      const [family, field, ...rest] = node.name.split(".");
      if (
        ["__proto__", "prototype", "constructor"].some((name) =>
          node.name.split(".").includes(name),
        )
      )
        issue(node, "This reference is not available.");
      else if (/^[A-Z]/.test(family)) {
        if (
          !(
            tokenFamilies[family]?.includes(field) ||
            // Any icon of a library, by its own name (iconNames.ts).
            isIconName(family, field) ||
            activeCustomTokens(family).includes(field)
          ) ||
          rest.length
        )
          issue(node, "Unknown token: " + node.name);
      } else if (!Object.hasOwn(scope, family))
        issue(node, notImportedMessage(family, !isPage) ?? "Unknown data scope: " + family);
      else if (field && !referenceType(node.name, scope))
        issue(node, "Unknown field: " + node.name);
      return;
    }
    if (node.type === "index" && node.index.type === "literal" && typeof node.index.value === "string" && !node.index.segments) {
      // A field by its name: one the value's type has, when its type is known.
      const key = node.index.value,
        type = expressionType(node.target, scope);
      if (["__proto__", "prototype", "constructor"].includes(key)) issue(node.index, "This reference is not available.");
      else if (type && type !== "unknown" && type !== "json" && !fieldsType(type, [key]))
        issue(node.index, "Unknown field: " + key);
    }
    if (node.type === "lambda") {
      // Reached here, it isn't a list function's: see visitLambda.
      issue(node, "x => … goes to a list function: " + [...LAMBDA_FUNCTIONS].join(", ") + ".");
      visit(node.body, { ...scope, [node.param]: "json" }, parent, param);
      return;
    }
    if (node.type !== "call") {
      childrenOf(node).forEach((child) => visit(child, scope, parent, param));
      return;
    }
    if (node.name === "Variant") {
      const localOptions =
        node.args.options?.type === "list"
          ? node.args.options.items.filter(
              (item): item is CallExpr => item.type === "call",
            )
          : [];
      scope = {
        ...scope,
        options: {
          ...(scope.options && typeof scope.options === "object" && !Array.isArray(scope.options) ? scope.options : {}),
          ...Object.fromEntries(localOptions.map((option) => [text(option.args.name), dataOptionType(option) ?? "unknown"])),
        },
      };
    }
    // A function of the page's own: a Let whose value is x => ….
    if (result.lets.get(node.name)?.type === "lambda" && !functionRegistry.has(node.name)) {
      if (node.positional.length !== 1 || Object.keys(node.args).length)
        issue(node, node.name + " takes one value: " + node.name + "(…).");
      node.positional.forEach((value) => visit(value, scope, node));
      return;
    }
    // A package's action: Notifications.enable(…).
    const packageAction = findAction(node.name);
    const definition =
      (node.name === currentComponent && constructorRegistry.has(node.name)
        ? constructorRegistry.get(node.name)
        : components.get(node.name)) ??
      constructorRegistry.get(node.name) ??
      functionRegistry.get(node.name) ??
      (packageAction ? hookEntry(node.name, packageAction, true) : undefined);
    if (!definition) {
      const [module] = node.name.split(".");
      if (node.name.includes(".") && isModule(module))
        issue(node, module + " has no action " + node.name.slice(module.length + 1) + ": its package's duet.json lists what it has.");
      else issue(node, "Unsupported constructor or function: " + node.name);
      childrenOf(node).forEach((child) => visit(child, scope, node));
      return;
    }
    // Fine here, a placeholder in the Flutter app: said where it's used.
    const placeholder = FLUTTER_PLACEHOLDERS.get(node.name);
    if (placeholder && result.diagnostics.length < 60)
      result.diagnostics.push({
        code: "flutter-placeholder",
        severity: "warning",
        message: `${node.name} shows as a placeholder in the Flutter app: ${placeholder}`,
        from: node.from,
        to: node.to,
      });
    const choices =
      node.name === "Component"
        ? result.variants.map((variant) => ({ id: text(variant.args.id) }))
        : definition.variants;
    const variantRule =
      node.name === "Component"
        ? node.args.defaultVariant
        : choices
          ? node.args.variant
          : undefined;
    const variantOwner = node.name;
    function checkVariantRule(rule: Expr) {
      const literal = literalValue(rule);
      if (
        typeof literal === "string" &&
        !choices?.some((variant) => variant.id === literal)
      )
        issue(
          rule,
          "Unknown variant " +
            JSON.stringify(literal) +
            " on " +
            variantOwner +
            ".",
        );
      else if (rule.type === "conditional") {
        checkVariantRule(rule.yes);
        checkVariantRule(rule.no);
      } else if (rule.type === "call" && rule.name === "Responsive")
        Object.values(rule.args).forEach(checkVariantRule);
    }
    if (variantRule) checkVariantRule(variantRule);
    if (functionRegistry.has(node.name)) {
    {
      // Arguments after the required ones can be left out.
      const most = Object.keys(definition.parameters).length,
        least = definition.required.length;
      if (node.positional.length < least || node.positional.length > Math.max(least, most))
        issue(
          node,
          node.name +
            " expects " +
            (most > least ? least + " to " + most : least) +
            " positional arguments.",
        );
    }
    } else {
      for (const name of definition.required)
        if (!Object.hasOwn(node.args, name))
          issue(node, node.name + " requires " + name + ".");
      for (const [name, value] of Object.entries(node.args)) {
        const expected = definition.parameters[name];
        if (!expected) {
          // A Search's are the page's own search params: any name.
          if (node.name !== "Search") issue(value, "Unknown parameter " + name + " on " + node.name + ".");
          continue;
        }
        const literal = literalValue(value);
        if (expected === "Action" && !isAction(value))
          issue(
            value,
            name + " must be an action or an ActionOption reference.",
          );
        if (expected === "List<Action>" && value.type === "list")
          for (const step of value.items)
            if (!isAction(step))
              issue(
                step,
                "Each step must be an action or an ActionOption reference.",
              );
        if (literal !== undefined && literal !== null) {
          if (expected === "Bool" && typeof literal !== "boolean")
            issue(value, name + " must be a boolean.");
          if (expected === "Number" && typeof literal !== "number")
            issue(value, name + " must be a number.");
          if (expected === "String" && typeof literal !== "string")
            issue(value, name + " must be text.");
        }
        if (
          expected.startsWith("List") &&
          value.type !== "list" &&
          value.type !== "ref" &&
          value.type !== "call"
        )
          issue(value, name + " must be a list.");
        if (
          expected === "Widget" &&
          (value.type === "call"
            ? !widgetGroups.includes(
                (
                  components.get(value.name) ??
                  constructorRegistry.get(value.name)
                )?.group ?? "",
              )
            : value.type !== "conditional")
        )
          issue(value, name + " must build a widget.");
      }
    }
    if (
      node.name === "TriggerButton" &&
      (parent?.name !== "Drawer" || param !== "trigger")
    )
      issue(node, "TriggerButton is only valid as Drawer.trigger.");
    if (node.name === "Drawer" && !node.args.trigger && !node.args.open)
      issue(node, "A Drawer needs a trigger, or open to show it on a condition.");
    if (
      ["Expanded", "Flexible"].includes(node.name) &&
      !["Row", "Column", "Flex"].includes(parent?.name ?? "")
    )
      issue(node, node.name + " must be a direct Row, Column or Flex child.");
    if (
      ["Expanded", "Flexible", "Spacer"].includes(node.name) &&
      node.args.flex
    ) {
      const flex = numericLiteral(node.args.flex);
      if (
        typeof flex === "number" &&
        (!Number.isInteger(flex) || flex <= 0 || flex > 100)
      )
        issue(node.args.flex, "flex must be an integer from 1 to 100.");
    }
    if (node.name === "Positioned") {
      // Pinned to the window (fixed: true), it needs no Stack.
      if (parent?.name !== "Stack" && literalValue(node.args.fixed) !== true)
        issue(node, "Positioned must be a direct Stack child (or fixed: true, pinned to the window).");
      for (const axis of [
        ["left", "right", "width"],
        ["top", "bottom", "height"],
      ])
        if (
          axis.every(
            (key) => node.args[key] && literalValue(node.args[key]) !== null,
          )
        )
          issue(
            node,
            "Positioned accepts at most two of " + axis.join("/") + ".",
          );
    }
    // An icon for each platform: name, or one of its own for each.
    if (node.name === "Icon" && !node.args.name && !(node.args.web && node.args.mobile))
      issue(node, "Icon needs a name, or a web and a mobile icon.");
    if (node.name === "Layer" && parent?.name !== "Layers")
      issue(node, "Layer must be a direct Layers overlay.");
    if (["Stack", "Positioned", "SizedBox"].includes(node.name))
      for (const key of ["width", "height"]) {
        const dimension = node.args[key],
          value = numericLiteral(dimension);
        if (value !== undefined && value < 0)
          issue(dimension!, key + " must be non-negative.");
      }
    if (Object.hasOwn(RENAMED, node.name) || Object.hasOwn(SUPERSEDED, node.name))
      result.diagnostics.push({
        code: "renamed",
        severity: "warning",
        message: Object.hasOwn(RENAMED, node.name)
          ? node.name + " is " + RENAMED[node.name] + " now: Studio renames it as the project opens, and duet migrate does."
          : node.name + " is " + SUPERSEDED[node.name] + " now: use " + SUPERSEDED[node.name] + " in new pages.",
        from: node.from,
        to: node.to,
      });
    if (node.name === "Custom" && !/^[A-Z][A-Za-z0-9]{0,59}$/.test(text(node.args.name)))
      issue(node, "Custom's name is its files' name, capitalised: custom/Confetti.tsx and custom/Confetti.dart.");
    if (node.name === "Outlet" && isPage)
      issue(node, "An Outlet goes in a component: where what it's given (child:) is drawn.");
    if (node.name === "Use" && !result.parts.has(text(node.args.part)))
      issue(node, "Unknown part: " + text(node.args.part));
    if (node.name === "Toggle" && !result.states.has(text(node.args.state)))
      issue(node, "Unknown state: " + text(node.args.state));
    if (
      node.name === "Grid" &&
      [node.args.cols, node.args.minItemWidth, node.args.maxItemWidth].filter(Boolean).length !== 1
    )
      issue(node, "Grid requires one of cols, minItemWidth or maxItemWidth.");
    if (node.name === "Box" && node.args.onTap && !node.args.ariaLabel)
      issue(node, "A clickable Box requires ariaLabel.");
    if (
      ["Button", "TriggerButton"].includes(node.name) &&
      !node.args.label &&
      !(node.args.icon && node.args.ariaLabel)
    )
      issue(node, "Provide label, or icon and ariaLabel.");
    if (
      node.name === "Image" &&
      literalValue(node.args.alt) === "" &&
      literalValue(node.args.decorative) !== true
    )
      issue(node, "Empty alt text requires decorative: true.");
    if (node.name === "ForEach") {
      const alias = text(node.args.as),
        index = text(node.args.indexAs);
      if (
        !/^[A-Za-z_][A-Za-z0-9_]*$/.test(alias) ||
        Object.hasOwn(scope, alias) ||
        ["__proto__", "constructor", "prototype"].includes(alias)
      )
        issue(node, "ForEach alias must be a new valid identifier.");
      if (
        index &&
        (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(index) ||
          Object.hasOwn(scope, index) ||
          index === alias ||
          ["__proto__", "constructor", "prototype"].includes(index))
      )
        issue(node, "indexAs must be a new valid identifier.");
      for (const [key, value] of Object.entries(node.args))
        visit(
          value,
          key === "child"
            ? {
                ...scope,
                [alias]:
                  elementType(expressionType(node.args.items, scope)) ??
                  "PreviewProduct",
                ...(index ? { [index]: [] } : {}),
              }
            : scope,
          node,
          key,
        );
      return;
    }
    if (
      node.name.endsWith("Option") &&
      node.args.default &&
      !(
        (node.args.default.type === "literal" && !node.args.default.segments) ||
        (node.args.default.type === "ref" &&
          /^[A-Z]/.test(node.args.default.name))
      )
    )
      issue(
        node.args.default,
        "Option defaults must be literal values or theme tokens.",
      );
    if (node.name === "MapMarker" && (parent?.name !== "GoogleMap" || param !== "markers"))
      issue(node, "MapMarker is only valid in GoogleMap.markers.");
    if (node.name === "GoogleMap")
      for (const marker of list(node.args.markers))
        if (marker.type !== "call" || marker.name !== "MapMarker") issue(marker, "GoogleMap's markers are MapMarker(...) items.");
    if (node.name === "Lottie" && node.args.src?.type === "literal" && typeof node.args.src.value === "string" && !/^https:\/\//.test(node.args.src.value))
      issue(node.args.src, "A Lottie's src is a web address starting https://.");
    if (node.name === "Embed") {
      const ref = text(node.args.component) || text(node.args.ref);
      if (ref && !["core/product-card", "acme/product-card-pro"].includes(ref))
        issue(node, "Local preview cannot resolve component: " + ref);
      if (!node.args.ref && !node.args.component)
        issue(node, "Embed requires ref or component.");
    }
    if (node.name === "NumberOption") {
      const min = literalValue(node.args.min),
        max = literalValue(node.args.max),
        value = literalValue(node.args.default);
      if (
        typeof min === "number" &&
        typeof max === "number" &&
        (min > max ||
          (typeof value === "number" && (value < min || value > max)))
      )
        issue(node, "NumberOption default must be within min/max.");
    }
    if (node.name === "StringOption") {
      const max = literalValue(node.args.maxLength),
        value = literalValue(node.args.default);
      if (
        typeof max === "number" &&
        (max < 1 ||
          max > 200 ||
          (typeof value === "string" && value.length > max))
      )
        issue(
          node,
          "StringOption maxLength is 1-200 and must fit its default.",
        );
    }
    if (node.name === "EnumOption") {
      const choices = list(node.args.values);
      const key = (expr: Expr | undefined) =>
        expr?.type === "ref" ? expr.name : literalValue(expr);
      if (!choices.some((choice) => key(choice) === key(node.args.default)))
        issue(node, "EnumOption default must be one of its values.");
    }
    for (const [key, value] of Object.entries(node.args)) {
      const nextParent = node;
      if (node === root && !isPage && key === "data") continue;
      if (node === root && key === "lets") continue;
      if (node === root && !isPage && (key === "route" || key === "seo")) {
        issue(
          value,
          `${key} is a Page's, not a component's: a component gets data through options, DataOption(name: "product", type: Product).`,
        );
        continue;
      }
      // A DataOption's type is a data type (Store, Product…), not a token.
      if (node.name === "DataOption" && key === "type") {
        if (!dataOptionType(node)) issue(value, "type is one of the API's data types: Store, Product, Category, Menu, Order, Address….");
        continue;
      }
      if (node === root && (key === "route" || key === "data")) continue;
      // On's trigger: a package's (Notifications.message), and what it's given.
      if (node.name === "On" && key === "trigger") {
        checkTrigger(value, scope);
        continue;
      }
      // What a trigger's or an action's event holds, where it's given.
      if (node.name === "On" && key === "do") {
        const trigger = findTrigger(triggerName(node.args.trigger));
        visit(value, trigger ? { ...scope, event: eventScope(trigger.event) } : scope, node, key);
        continue;
      }
      if (packageAction && (key === "onDone" || key === "onError")) {
        visit(value, { ...scope, event: key === "onDone" ? eventScope(packageAction.event) : errorEvent }, node, key);
        continue;
      }
      if (node === root && key === "seo") {
        // Only the head's expressions read data; the rest is checked above.
        if (value.type === "call")
          for (const field of ["title", "description", "image"])
            if (value.args[field]) visit(value.args[field], scope, value, field);
        continue;
      }
      if (value.type === "list") {
        value.items.forEach((item) => visit(item, scope, nextParent, key));
      } else visit(value, scope, node, key);
    }
    node.positional.forEach((value, index) => {
      if (value.type === "lambda" && index === 1 && LAMBDA_FUNCTIONS.has(node.name)) visitLambda(value, scope, node);
      else visit(value, scope, node);
    });
  }
  /** On's trigger: a package's, given what it needs. */
  function checkTrigger(trigger: Expr, scope: BindingScope) {
    const name = triggerName(trigger);
    if (!name) {
      issue(trigger, "trigger is a package's trigger: On(trigger: Notifications.message, do: …).");
      return;
    }
    const hook = findTrigger(name);
    if (!hook) {
      const [module] = name.split(".");
      if (isModule(module)) issue(trigger, module + " has no trigger " + name.slice(module.length + 1) + ": its package's duet.json lists what it has.");
      else issue(trigger, name + " isn't a trigger: triggers come with packages (Packages, in the editor's bar).");
      return;
    }
    const entry = hookEntry(name, hook, false);
    const given = new Set<string>();
    if (trigger.type === "call") {
      if (trigger.positional.length) issue(trigger, name + "'s values are named: " + name + "(name: value).");
      for (const [key, value] of Object.entries(trigger.args)) {
        given.add(key);
        const expected = entry.parameters[key];
        if (!expected) {
          issue(value, "Unknown parameter " + key + " on " + name + ".");
          continue;
        }
        const literal = literalValue(value);
        if (literal !== undefined && literal !== null) {
          if (expected === "Bool" && typeof literal !== "boolean") issue(value, key + " must be a boolean.");
          if (expected === "Number" && typeof literal !== "number") issue(value, key + " must be a number.");
          if (expected === "String" && typeof literal !== "string") issue(value, key + " must be text.");
        }
        visit(value, scope, trigger, key);
      }
    }
    for (const required of entry.required)
      if (!given.has(required)) issue(trigger, name + " requires " + required + ": " + name + "(" + required + ": …).");
  }
  /** A list function's x => …: x is each item, of the list's item type. */
  function visitLambda(node: Extract<Expr, { type: "lambda" }>, scope: BindingScope, call: CallExpr) {
    if (!/^[a-z][A-Za-z0-9]*$/.test(node.param) || Object.hasOwn(scope, node.param))
      issue(node, "A function's item needs a new name, such as x => ….");
    visit(node.body, { ...scope, [node.param]: lambdaItemType(call, scope) }, call);
  }
  // Let(...): each value in scope from the next one on, typed as it is
  // (any field, when that isn't known).
  const scope: BindingScope = { ...baseScope };
  // The project's shared lets (lib.duet): checked there, in scope here.
  for (const [name, value] of lib?.lets ?? []) {
    scope[name] = lib!.types.get(name) ?? "json";
    result.lets.set(name, value);
    result.letTypes.set(name, String(scope[name]));
  }
  for (const entry of list(root.args.lets)) {
    if (entry.type !== "call" || !entry.args.value) continue;
    const name = text(entry.args.name);
    if (!validInputName(name) || Object.hasOwn(scope, name) || functionRegistry.has(name) || ["__proto__", "constructor", "prototype"].includes(name))
      issue(entry, "A Let's name must be a new name: " + name + " is taken.");
    const value = entry.args.value;
    if (value.type === "lambda") {
      // A function of the page's own: name(…) calls it; its value can be anything.
      if (!/^[a-z][A-Za-z0-9]*$/.test(value.param) || Object.hasOwn(scope, value.param))
        issue(value, "A function's item needs a new name, such as x => ….");
      visit(value.body, { ...scope, [value.param]: "json" });
    } else visit(value, scope);
    scope[name] = value.type === "lambda" ? "unknown" : (expressionType(value, scope) ?? "json");
    result.letTypes.set(name, String(scope[name]));
    result.lets.set(name, entry.args.value);
  }
  visit(root, scope);
  if (isPage) {
    // A page: a name and what it builds; no dsl, id, kind, variants or options.
    if (!result.name.trim() || result.name.length > 60)
      issue(root.args.name ?? root, "Page name must be 1-60 characters.");
    if (!root.args.build) issue(root, "A Page needs build: what it shows.");
  } else {
    if (literalValue(root.args.dsl) !== 1) issue(root, "Use dsl: 1.");
    if (!/^[a-z0-9-]+\/[a-z0-9-]+$/.test(text(root.args.id)))
      issue(root.args.id ?? root, 'Component id must use "publisher/name".');
    if (!result.name.trim() || result.name.length > 60)
      issue(root.args.name ?? root, "Component name must be 1-60 characters.");
    if (text(root.args.description).length > 200)
      issue(
        root.args.description ?? root,
        "Description is limited to 200 characters.",
      );
    if (!result.variants.length || result.variants.length > 8)
      issue(root, "Declare 1-8 variants.");
  }
  const ids = new Set<string>();
  for (const variant of result.variants) {
    const id = text(variant.args.id);
    if (!id || ids.has(id))
      issue(variant, "Variant ids must be non-empty and unique.");
    ids.add(id);
  }
  if (result.options.length > 24) issue(root, "Declare at most 24 options.");
  const named = new Set<string>();
  for (const option of result.options) {
    const name = text(option.args.name);
    if (name === "variant")
      issue(
        option,
        'The option name "variant" is reserved for selecting a component variant.',
      );
    if (!validInputName(name) || named.has(name))
      issue(option, "Option names must be valid and unique.");
    named.add(name);
  }
  const completedParts = new Set<string>();
  function checkPart(name: string, path: Set<string>) {
    if (completedParts.has(name)) return;
    if (path.has(name)) {
      issue(
        result.parts.get(name) ?? root!,
        "Cyclic part reference: " + [...path, name].join(" -> "),
      );
      return;
    }
    const node = result.parts.get(name);
    if (!node) return;
    const next = new Set([...path, name]);
    function walk(expr: Expr) {
      if (expr.type === "call" && expr.name === "Use")
        checkPart(text(expr.args.part), next);
      childrenOf(expr).forEach(walk);
    }
    walk(node);
    completedParts.add(name);
  }
  for (const name of result.parts.keys()) checkPart(name, new Set());
  // Best-practice hints (bestPractices.ts): warnings, after the file's own problems.
  result.diagnostics.push(...bestPracticeHints(root));
  return result;
}
export const languageServiceStatus = {
  available: true,
  message: "Local syntax and preview checks are connected.",
} as const;
export interface StudioLanguageService {
  analyze(
    source: string,
    version: number,
  ): Promise<{ version: number; diagnostics: StudioDiagnostic[] }>;
}
export const localLanguageService: StudioLanguageService = {
  async analyze(source, version) {
    return { version, diagnostics: analyzeSource(source).diagnostics };
  },
};

/** A project's lib.duet: lets every page and component can read. */
export interface SharedLib {
  lets: Map<string, Expr>;
  types: Map<string, string>;
  diagnostics: StudioDiagnostic[];
}
const LIB_HEADER = 'Page(name: "lib")\n';
/**
 * A project's lib.duet (one or more Let(...) blocks), checked on its own: its
 * lets can read the built-ins and each other, not a page's data or state.
 */
export function analyzeLib(source: string | undefined): SharedLib | undefined {
  if (!source?.trim()) return undefined;
  const analysis = analyzeSource(LIB_HEADER + source + "\nBuild(Empty())");
  const shift = LIB_HEADER.length;
  const diagnostics = analysis.diagnostics.map((issue) => ({
    ...issue,
    from: Math.max(0, issue.from - shift),
    to: Math.max(0, Math.min(source.length, issue.to - shift)),
  }));
  return { lets: analysis.lets, types: analysis.letTypes, diagnostics };
}
export function analyzeComponents(
  sources: Record<string, string> = {},
  lib?: SharedLib,
): Record<string, SourceAnalysis> {
  const registry = componentReferences(sources);
  const analyses = Object.fromEntries(
    Object.entries(sources).map(([name, source]) => [
      name,
      analyzeSource(source, registry, name, {}, lib),
    ]),
  );
  for (const [name, analysis] of Object.entries(analyses)) {
    const visited = new Set<string>();
    function check(current: string, path: string[]): boolean {
      if (path.includes(current)) return true;
      if (visited.has(current)) return false;
      visited.add(current);
      const definition = analyses[current];
      let cyclic = false;
      function visit(node: Expr) {
        if (
          node.type === "call" &&
          Object.hasOwn(analyses, node.name) &&
          !(node.name === current && constructorRegistry.has(current))
        ) {
          cyclic ||= check(node.name, [...path, current]);
        }
        childrenOf(node).forEach(visit);
      }
      if (definition?.root) visit(definition.root);
      return cyclic;
    }
    if (check(name, []))
      analysis.diagnostics.push({
        code: "component-cycle",
        severity: "error",
        message: "Cyclic component reference involving " + name + ".",
        from: 0,
        to: Math.min(analysis.source.length, 9),
      });
  }
  return analyses;
}
