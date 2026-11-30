import { type MouseEvent, type ReactNode, useState, useRef, useMemo } from "react";
import { MdOpenInNew, MdUndo, MdRedo, MdAdd, MdMoreVert, MdDeleteOutline } from "react-icons/md";
import { type CallExpr, type Expr, parseSource } from "../../../../lib/studio/parser";
import { bindingCompletions, dataSuggestions } from "../../../../lib/studio/dataBindings";
import { type SourceEdit, definitionOf, setArgument, renameDeclaration, setArguments, callLocations, removeArgument, references, deleteNode } from "../../../../lib/studio/sourceEdits";
import { propertyRows, tokenChoices, declaredNames, fieldFor, propertyDefault, STATE_TYPES, OPTION_TYPES, displayName, nodeLabel } from "../../../../lib/studio/visualModel";
import PropertyCanvas, { type CanvasLink, type CanvasCard } from "../../../../components/studio/PropertyCanvas";
import StudioContextMenu from "../../../../components/studio/StudioContextMenu";
import { type FieldContext, PropertyField } from "../../../../components/studio/VisualFields";
import { declarationsOf, nameOf, driversOf } from "../../../functions/studio/visual-fields/index";
import { writeDynamic, linkDynamic, readDynamic, type Dynamic, linkCondition, unlinkDynamic } from "../../../../lib/studio/dynamicProps";
import { normalizeCondition, describeCondition } from "../../../../lib/studio/conditions";
import ConditionCard from "../../../../components/studio/ConditionCard";
import { useStudioCommand } from "../../../functions/studio/studio-commands/index";
import { inheritedDrivers, type InheritedDriver, optionFor, passToUses, drillProperty, optionUses } from "../../../../lib/studio/propDrilling";
import type { VisualEditorProps, CanvasMode } from "../../../../components/studio/VisualEditor";
import { ROOT_FIELDS } from "../../../constants/studio/visual-editor/index";
import { rangeOf, ordinalOf, newDeclaration } from "../../../functions/studio/visual-editor/index";
import { NameField } from "./NameField";
import { valueMenu, type ValueCardKind } from "../../../functions/studio/value-menu/index";
import { BorderCard, GradientCard, IconPickerCard, ImageDataCard } from "../value-cards/ValueCards";

/** The properties form for the selected call. */
export function Properties({
  node,
  root,
  source,
  editor,
  run,
  onMenu,
  canvasMode,
  onCanvasMode,
  tree,
  checklist,
}: {
  node: CallExpr;
  root: CallExpr;
  source: string;
  editor: VisualEditorProps;
  run: (make: () => SourceEdit) => void;
  onMenu: (event: MouseEvent) => void;
  /** On the canvas: this widget's properties, or the widget tree. */
  canvasMode: CanvasMode;
  onCanvasMode: (mode: CanvasMode) => void;
  tree: ReactNode;
  /** The page checklist pill, when this is a page. */
  checklist?: ReactNode;
}) {
  const context = { components: editor.components, currentComponent: editor.currentComponent };
  const entry = definitionOf(node, context);
  const { rows: allRows, available: allAvailable, unknown } = propertyRows(source, node, entry);
  // The component's own identity fields stay out of the way until asked for.
  const [revealed, setRevealed] = useState<Set<string>>(() => new Set());
  // "+": Property | State | Option, then the list for the one picked.
  const [addMenu, setAddMenu] = useState<{ x: number; y: number }>();
  // A value chosen on its own card from the Add menu (an icon, a border…).
  const [valueCard, setValueCard] = useState<{ kind: Exclude<ValueCardKind, "custom">; title: string; x: number; y: number; write(text: string): void }>();
  const addButton = useRef<HTMLButtonElement>(null);
  // Ctrl+A opens the add menu at its button; right-click on the empty canvas at the cursor.
  useStudioCommand("add", () => {
    if (editor.readOnly) return;
    const box = addButton.current?.getBoundingClientRect();
    if (box) setAddMenu({ x: box.left, y: box.bottom + 4 });
  });
  // Ctrl+1 / Ctrl+2: this widget's cards, or the widget tree.
  useStudioCommand(["canvas", "tree"], (command) => onCanvasMode(command === "tree" ? "tree" : "properties"));
  // Conditions added on the canvas that drive nothing yet (linked ones live in the source).
  const [pendingConditions, setPendingConditions] = useState<string[]>([]);
  const hidden = (name: string) => node === root && ROOT_FIELDS.includes(name) && !revealed.has(name);
  const range = { from: node.from, to: node.to };
  const completions = useMemo(() => bindingCompletions(source, node.from), [source, node.from]);
  const bindings = useMemo(() => completions.map((item) => item.label), [completions]);
  // What a condition card can test: the app's pages, and true/false, number and text data.
  const conditionRoutes = useMemo(() => tokenChoices("Route", editor.config), [editor.config]);
  const conditionData = useMemo(
    () =>
      completions
        .filter((item) => /^(boolean|number|string)\b/.test(item.detail) && !/\[\]/.test(item.detail))
        .map((item) => ({ ref: item.label, type: item.detail })),
    [completions],
  );
  const fieldContext: FieldContext = {
    source,
    config: editor.config,
    bindings,
    suggestData: (word) => dataSuggestions(source, node.from, word),
    states: declaredNames(root, "states"),
    actionOptions: declaredNames(root, "options").filter((name) =>
      root.args.options?.type === "list"
        ? root.args.options.items.some((item) => item.type === "call" && item.name === "ActionOption" && item.args.name?.type === "literal" && item.args.name.value === name)
        : false,
    ),
    stateTypes: Object.fromEntries(declarationsOf(root, "states").map((item) => [nameOf(item), item.name])),
    pagePaths: editor.pagePaths ?? [],
    drivers: driversOf(root, source),
    readOnly: editor.readOnly,
  };
  // Problems inside this call but not inside one of its widget children.
  const childCalls: Expr[] = [];
  for (const key of Object.keys(node.args)) {
    const type = entry?.parameters[key];
    if (type && fieldFor(type).kind === "slot") childCalls.push(node.args[key]);
  }
  const problems = editor.diagnostics.filter(
    (issue) =>
      issue.severity === "error" &&
      issue.from >= node.from &&
      issue.to <= node.to &&
      !childCalls.some((child) => issue.from >= child.from && issue.to <= child.to),
  );
  const errorFor = (name: string) => {
    const value = node.args[name];
    return problems.find((issue) => value && issue.from >= value.from && issue.to <= value.to)?.message;
  };
  // A hidden field with a problem is shown, so the problem is never invisible.
  const rows = allRows.filter((row) => !hidden(row.name) || errorFor(row.name));
  const available = [
    ...allRows.filter((row) => hidden(row.name) && !errorFor(row.name)).map((row) => ({ name: row.name, type: row.type, required: row.required, set: true })),
    ...allAvailable.map((item) => ({ ...item, set: false })),
  ];
  const general = problems.filter((issue) => !Object.values(node.args).some((value) => issue.from >= value.from && issue.to <= value.to));
  const declaration = entry?.group === "Options" || node.name === "Part";
  const declarationName = node.args.name?.type === "literal" ? String(node.args.name.value) : "";
  const isComponent = editor.components.has(node.name);
  const defaultFor = (name: string, type: string): string => propertyDefault(name, type, editor.config);
  /** Make a property change with a state or option; every branch starts as its current value. */
  const link = (row: { name: string; type: string }, ref: string) => {
    const driver = fieldContext.drivers.find((item) => item.ref === ref);
    if (!driver) return;
    const value = node.args[row.name];
    const current = value ? source.slice(value.from, value.to) : defaultFor(row.name, row.type);
    const first = driver.values?.[0] ?? driver.initial ?? (/Number/.test(driver.type) ? "0" : '""');
    run(() => setArgument(source, range, row.name, writeDynamic(linkDynamic(current, ref, /Bool/.test(driver.type), first))));
  };
  /**
   * An edit made from a state/option card leaves the selection on this
   * widget (moved by however much the edit, earlier in the source, changed).
   */
  const keepSelection = (edit: SourceEdit, edited: { from: number; to: number }): SourceEdit => {
    const shift = edited.to <= node.from ? edit.source.length - source.length : 0;
    return { ...edit, selection: { from: node.from + shift, to: node.from + shift + node.name.length } };
  };
  /** A state or option being edited: its name is renamed everywhere it's used. */
  const declarationScope = (STATE_TYPES as readonly string[]).includes(node.name)
    ? "state"
    : (OPTION_TYPES as readonly string[]).includes(node.name)
      ? "options"
      : undefined;
  const setRow = (name: string, text: string) =>
    run(() => {
      if (name === "name" && declarationScope) {
        const next = JSON.parse(text) as unknown;
        if (typeof next === "string") return renameDeclaration(source, range, declarationScope, next);
      }
      return setArgument(source, range, name, text);
    });
  /** A property card and a state/option card, in either order. */
  const linkPair = (a: string, b: string) => {
    const [prop, driver] = a.startsWith("prop:") ? [a, b] : [b, a];
    if (!prop.startsWith("prop:") || driver.startsWith("prop:")) return undefined;
    const row = rows.find((item) => "prop:" + item.name === prop);
    const ref = driver.replace(/^option:/, "options.").replace(/^state:/, "state.");
    if (!row || row.type === "Action" || !fieldContext.drivers.some((item) => item.ref === ref)) return undefined;
    return { row, ref };
  };
  /** The property behind a card, when it changes with a state or option. */
  const dynamicRow = (id: string) => {
    const row = rows.find((item) => "prop:" + item.name === id);
    const value = row && row.type !== "Action" ? readDynamic(source, node.args[row.name]) : undefined;
    return row && value ? { row, value } : undefined;
  };
  /** Each condition card's condition, and the properties it drives. */
  const conditionUses = new Map<string, { condition: string; rows: { name: string; value: Extract<Dynamic, { kind: "when" }> }[] }>();
  for (const row of rows) {
    const value = row.type !== "Action" ? readDynamic(source, node.args[row.name]) : undefined;
    if (value?.kind !== "when") continue;
    const key = normalizeCondition(value.condition);
    const entry = conditionUses.get(key) ?? { condition: value.condition, rows: [] };
    entry.rows.push({ name: row.name, value });
    conditionUses.set(key, entry);
  }
  const conditions = [
    ...[...conditionUses.values()].map((entry) => entry.condition),
    ...pendingConditions.filter((text) => !conditionUses.has(normalizeCondition(text))),
  ];
  /** A property card and a condition card, in either order. */
  const conditionPair = (a: string, b: string) => {
    const [prop, cond] = a.startsWith("prop:") ? [a, b] : [b, a];
    if (!prop.startsWith("prop:") || !cond.startsWith("cond:")) return undefined;
    const row = rows.find((item) => "prop:" + item.name === prop);
    const condition = conditions.find((text) => "cond:" + normalizeCondition(text) === cond);
    if (!row || row.type === "Action" || condition === undefined) return undefined;
    return { row, condition };
  };
  const linkToCondition = (row: { name: string; type: string }, condition: string) => {
    const value = node.args[row.name];
    const current = value ? source.slice(value.from, value.to) : defaultFor(row.name, row.type);
    run(() => setArgument(source, range, row.name, writeDynamic(linkCondition(current, condition))));
    setPendingConditions((list) => list.filter((text) => normalizeCondition(text) !== normalizeCondition(condition)));
  };
  /** Change a condition everywhere it is used: one edit, one undo step. */
  const changeCondition = (old: string, next: string) => {
    const uses = conditionUses.get(normalizeCondition(old));
    if (!uses) {
      setPendingConditions((list) => list.map((text) => (text === old ? next : text)));
      return;
    }
    run(() => setArguments(source, range, uses.rows.map((item) => [item.name, writeDynamic({ ...item.value, condition: next })])));
  };
  const removeCondition = (condition: string) => {
    const uses = conditionUses.get(normalizeCondition(condition));
    if (!uses) {
      setPendingConditions((list) => list.filter((text) => text !== condition));
      return;
    }
    run(() => setArguments(source, range, uses.rows.map((item) => [item.name, unlinkDynamic(item.value)])));
  };
  // Prop drilling: the states and options of the pages and components that use
  // this one, shown with where they come from. Linking one adds an option here,
  // makes the property follow it, and passes the value from every use.
  const documents = useMemo(() => ({ ...editor.pageSources, ...editor.componentSources }), [editor.pageSources, editor.componentSources]);
  const inherited = useMemo(
    () => (editor.currentComponent ? inheritedDrivers(editor.currentComponent, documents) : []),
    [editor.currentComponent, documents],
  );
  const inheritedId = (driver: InheritedDriver) => "inherit:" + driver.from + ":" + driver.ref;
  const inheritedPair = (a: string, b: string) => {
    const [prop, other] = a.startsWith("prop:") ? [a, b] : [b, a];
    if (!prop.startsWith("prop:") || !other.startsWith("inherit:")) return undefined;
    const row = rows.find((item) => "prop:" + item.name === prop);
    const driver = inherited.find((item) => inheritedId(item) === other);
    if (!row || row.type === "Action" || !driver || !editor.onEditDocument) return undefined;
    return { row, driver };
  };
  const drill = (row: { name: string; type: string }, driver: InheritedDriver) => {
    const component = editor.currentComponent;
    const parent = documents[driver.from];
    if (!component || parent === undefined) return;
    const { name, add } = optionFor(source, driver);
    const value = node.args[row.name];
    const current = value ? source.slice(value.from, value.to) : defaultFor(row.name, row.type);
    try {
      const passed = passToUses(parent, component, name, driver.ref);
      if (passed !== parent) editor.onEditDocument?.(driver.from, passed);
    } catch (error) {
      editor.onError(error instanceof Error ? error.message : "Could not pass the value from " + driver.from + ".");
      return;
    }
    run(() => drillProperty(source, range, row.name, current, name, driver, add));
  };
  const linkProps = (row: { name: string; type: string }) => ({
    onLink: (ref: string) => link(row, ref),
    onUnlink: (text: string) => run(() => setArgument(source, range, row.name, text)),
  });

  // The canvas: a card per property, then the states and options so
  // actions, bindings and linked properties can point at them.
  /** Each state that an action sets, and the first action card that sets it (its home). */
  function stateHomes(): Map<string, string> {
    const homes = new Map<string, string>();
    for (const link of rawLinks()) if (link.kind === "writes" && !homes.has(link.to)) homes.set(link.to, link.from);
    return homes;
  }
  /** Links between cards, with a state set by an action drawn to/from that action's card. */
  function canvasLinks(): CanvasLink[] {
    const homes = stateHomes();
    const place = (id: string) => homes.get(id) ?? id;
    const links: CanvasLink[] = [];
    for (const link of rawLinks()) {
      const moved = { ...link, from: place(link.from), to: place(link.to) };
      if (moved.from === moved.to) continue;
      if (!links.some((item) => item.from === moved.from && item.to === moved.to && item.kind === moved.kind)) links.push(moved);
    }
    for (const use of innerUses) links.push({ from: "prop:" + use.option, to: innerId(use.widget), kind: "passes", label: "into" });
    return links;
  }
  // A shared widget selected on its page: the widgets inside it that its
  // linked properties reach, as name pills; a pill opens that widget.
  const innerSource = editor.componentSources?.[node.name];
  const innerUses = useMemo(() => {
    if (!isComponent || innerSource === undefined || node.name === editor.currentComponent) return [];
    const linkedRows = new Set(
      rows
        .filter((row) => {
          const value = node.args[row.name];
          return !!value && /(?<![\w.])(state|options)\.|\b(SetState|Toggle|RunAction)\(/.test(source.slice(value.from, value.to));
        })
        .map((row) => row.name),
    );
    return optionUses(innerSource, { components: editor.components, currentComponent: node.name }).filter((use) => linkedRows.has(use.option));
  }, [isComponent, innerSource, node, source, editor.components, editor.currentComponent]);
  const innerId = (widget: CallExpr) => "inner:" + widget.from + ":" + widget.to;
  function rawLinks(): CanvasLink[] {
    const links: CanvasLink[] = [];
    const add = (link: CanvasLink) => {
      if (!links.some((item) => item.from === link.from && item.to === link.to && item.kind === link.kind)) links.push(link);
    };
    for (const row of rows) {
      const value = node.args[row.name];
      if (!value) continue;
      const text = source.slice(value.from, value.to);
      const dynamic = row.type !== "Action" ? readDynamic(source, value) : undefined;
      if (dynamic?.kind === "when")
        add({ from: "cond:" + normalizeCondition(dynamic.condition), to: "prop:" + row.name, kind: "drives" });
      else if (dynamic)
        add({ from: dynamic.ref.replace(/^options\./, "option:").replace(/^state\./, "state:"), to: "prop:" + row.name, kind: "drives" });
      // What a condition reads is drawn to its card, not to each property.
      const scanned = dynamic?.kind === "when" ? dynamic.whenTrue.text + " " + (dynamic.whenFalse?.text ?? "") : text;
      for (const match of text.matchAll(/\b(?:SetState|Toggle)\(\s*state:\s*"([^"]+)"/g))
        add({ from: "prop:" + row.name, to: "state:" + match[1], kind: "writes" });
      for (const match of text.matchAll(/\bRunAction\(\s*action:\s*options\.([A-Za-z_]\w*)/g))
        add({ from: "prop:" + row.name, to: "option:" + match[1], kind: "calls" });
      for (const match of scanned.matchAll(/\bstate\.([A-Za-z_]\w*)/g))
        add({ from: "state:" + match[1], to: "prop:" + row.name, kind: "reads" });
      for (const match of scanned.matchAll(/\boptions\.([A-Za-z_]\w*)/g))
        if (!links.some((item) => item.to === "option:" + match[1] && item.kind === "calls"))
          add({ from: "option:" + match[1], to: "prop:" + row.name, kind: "reads" });
    }
    for (const driver of inherited) {
      const parent = parseSource(documents[driver.from] ?? "").root;
      if (!parent || !editor.currentComponent) continue;
      for (const { node: use } of callLocations(parent))
        if (use.name === editor.currentComponent)
          for (const [option, value] of Object.entries(use.args))
            if ((documents[driver.from] ?? "").slice(value.from, value.to).trim() === driver.ref)
              add({ from: inheritedId(driver), to: "option:" + option, kind: "drives" });
    }
    for (const condition of conditions) {
      const id = "cond:" + normalizeCondition(condition);
      for (const match of condition.matchAll(/\bstate\.([A-Za-z_]\w*)/g)) add({ from: "state:" + match[1], to: id, kind: "reads" });
      for (const match of condition.matchAll(/\boptions\.([A-Za-z_]\w*)/g)) add({ from: "option:" + match[1], to: id, kind: "reads" });
    }
    // An action that sets a state usually reads it too (count + 1): one
    // "sets" arrow says it, rather than two drawn over each other.
    return links.filter(
      (link) =>
        link.kind !== "reads" ||
        !links.some(
          (other) =>
            (other.kind === "writes" && other.from === link.to && other.to === link.from) ||
            (other.kind === "drives" && other.from === link.from && other.to === link.to),
        ),
    );
  }
  function canvasCards(): CanvasCard[] {
    const links = canvasLinks();
    const linked = new Set(links.flatMap((link) => [link.from, link.to]));
    const homes = stateHomes();
    const states = declarationsOf(root, "states");
    const cards: CanvasCard[] = rows.map((row) => {
      const hosted = states.filter((item) => homes.get("state:" + nameOf(item)) === "prop:" + row.name);
      return {
        id: "prop:" + row.name,
        kind: "property",
        label: row.name,
        render: (handle) => (
          <>
            <PropertyField
              layout="card"
              handle={handle}
              {...linkProps(row)}
              row={row}
              expr={node.args[row.name]}
              context={fieldContext}
              error={errorFor(row.name)}
              onSet={(text) => setRow(row.name, text)}
              onRemove={() => run(() => removeArgument(source, range, row.name))}
            />
            {hosted.map((item) => (
              <div
                key={item.from}
                className="studio-canvas-hosted"
                role="group"
                aria-label={"state." + nameOf(item)}
                data-canvas-drop={"state:" + nameOf(item)}
              >
                {declarationBody(item, "state", undefined, "Sets state")}
              </div>
            ))}
          </>
        ),
      };
    });
    for (const name of unknown)
      cards.push({
        id: "prop:" + name,
        kind: "property",
        label: name,
        render: (handle) => (
          <div className="studio-visual-field">
            <div className="studio-visual-field-label">
              {handle}
              <span>{name}</span>
              <small>Not a {node.name} property</small>
              {!editor.readOnly && (
                <button type="button" className="studio-text-button" onClick={() => run(() => removeArgument(source, range, name))}>
                  Remove
                </button>
              )}
            </div>
            {errorFor(name) && <p className="studio-visual-error">{errorFor(name)}</p>}
          </div>
        ),
      });
    /**
     * A state or option: a small header (what it is, open in the form), then
     * its name as an editable pill and its starting value beside it.
     */
    function declarationBody(item: CallExpr, kind: "state" | "option", handle?: ReactNode, title?: string) {
      const name = nameOf(item);
      const scope = kind === "state" ? "state." : "options.";
      const initial = item.args.default ? source.slice(item.args.default.from, item.args.default.to) : undefined;
      const bool = /Bool(State|Option)$/.test(item.name);
      return (
        <div className={"studio-decl is-" + kind}>
          <div className="studio-decl-head">
            {handle}
            <span className="studio-decl-kind">{title ?? (kind === "state" ? "State" : "Option")}</span>
            <span className="studio-decl-type">{item.name.replace(/(State|Option)$/, "")}</span>
            <button
              type="button"
              className="studio-icon-button studio-decl-open"
              aria-label={"Edit " + scope + name}
              title="Open in the form"
              onClick={() => editor.onSelect(rangeOf(item))}
            >
              <MdOpenInNew aria-hidden="true" />
            </button>
          </div>
          <div className="studio-decl-body">
            <span className="studio-decl-pill">
              <span className="studio-decl-scope">{scope}</span>
              <NameField
                value={name}
                label={"Name of " + scope + name}
                readOnly={editor.readOnly}
                onCommit={(next) =>
                  run(() =>
                    renameDeclaration(source, { from: item.from, to: item.to }, kind === "state" ? "state" : "options", next, {
                      from: node.from,
                      length: node.name.length,
                    }),
                  )
                }
              />
            </span>
            {bool ? (
              <label className="studio-canvas-switch">
                <input
                  type="checkbox"
                  role="switch"
                  aria-label={scope + name + " starts on"}
                  checked={initial === "true"}
                  disabled={editor.readOnly}
                  onChange={(event) =>
                    run(() => keepSelection(setArgument(source, { from: item.from, to: item.to }, "default", String(event.target.checked)), item))
                  }
                />
                <span>{initial === "true" ? "On" : "Off"}</span>
              </label>
            ) : (
              initial !== undefined && (
                <span className="studio-decl-initial" title="Starting value">
                  <small>starts</small>
                  <code>{initial}</code>
                </span>
              )
            )}
          </div>
        </div>
      );
    }
    const declarationCard = (item: CallExpr, kind: "state" | "option"): CanvasCard => ({
      id: kind + ":" + nameOf(item),
      kind,
      parked: !linked.has(kind + ":" + nameOf(item)),
      label: (kind === "state" ? "state." : "options.") + nameOf(item),
      render: (handle) => declarationBody(item, kind, handle),
    });
    for (const condition of conditions)
      cards.push({
        id: "cond:" + normalizeCondition(condition),
        kind: "condition",
        label: "when " + describeCondition(condition),
        render: (handle) => (
          <ConditionCard
            condition={condition}
            drivers={fieldContext.drivers}
            routes={conditionRoutes}
            data={conditionData}
            drives={conditionUses.get(normalizeCondition(condition))?.rows.length ?? 0}
            readOnly={!!editor.readOnly}
            handle={handle}
            onChange={(next) => changeCondition(condition, next)}
            onRemove={() => removeCondition(condition)}
          />
        ),
      });
    for (const item of states) if (!homes.has("state:" + nameOf(item))) cards.push(declarationCard(item, "state"));
    for (const driver of inherited) {
      const kind = driver.ref.startsWith("state.") ? "state" : "option";
      cards.push({
        id: inheritedId(driver),
        kind,
        parked: !linked.has(inheritedId(driver)),
        label: driver.ref + " from " + driver.from,
        render: (handle) => (
          <div className={"studio-decl is-" + kind + " is-inherited"}>
            <div className="studio-decl-head">
              {handle}
              <span className="studio-decl-kind">From {driver.from}</span>
              <span className="studio-decl-type">{driver.type.replace(/(State|Option)$/, "")}</span>
            </div>
            <div className="studio-decl-body">
              <span className="studio-decl-pill">
                <span className="studio-decl-scope">{kind === "state" ? "state." : "options."}</span>
                <span>{driver.ref.replace(/^(state|options)\./, "")}</span>
              </span>
              {driver.initial !== undefined && (
                <span className="studio-decl-initial" title="Starting value">
                  <small>starts</small>
                  <code>{driver.initial}</code>
                </span>
              )}
            </div>
            <p className="studio-decl-note">Drag onto a property to pass it in as an option.</p>
          </div>
        ),
      });
    }
    for (const item of declarationsOf(root, "options"))
      cards.push(declarationCard(item, "option"));
    const pills = new Map(innerUses.map((use) => [innerId(use.widget), use.widget]));
    for (const [id, widget] of pills)
      cards.push({
        id,
        kind: "widget",
        label: displayName(widget.name) + " in " + node.name,
        width: 150,
        render: (handle) => (
          <div className="studio-canvas-pill">
            {handle}
            <button
              type="button"
              title={"Open " + displayName(widget.name) + " inside " + node.name}
              onClick={() =>
                editor.onOpenComponentAt ? editor.onOpenComponentAt(node.name, rangeOf(widget)) : editor.onOpenComponent(node.name)
              }
            >
              {displayName(widget.name)}
            </button>
          </div>
        ),
      });
    return cards;
  }

  return (
    <div className="studio-visual-form is-canvas">
      <header className="studio-visual-form-header">
        <div className="studio-visual-history" role="group" aria-label="History">
          <button type="button" className="studio-icon-button" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={editor.readOnly || editor.canUndo === false} onClick={editor.onUndo}>
            <MdUndo aria-hidden="true" />
          </button>
          {/* Only once something has been undone. */}
          {editor.canRedo !== false && (
            <button type="button" className="studio-icon-button" aria-label="Redo" title="Redo (Ctrl+Y)" disabled={editor.readOnly} onClick={editor.onRedo}>
              <MdRedo aria-hidden="true" />
            </button>
          )}
        </div>
        <div className="studio-visual-title">
          <h2>{node === root ? "Component" : displayName(node.name)}</h2>
          <small>{node === root ? nodeLabel(node).replace(/^Component · /, "") : (entry?.group ?? "Unknown")}</small>
        </div>
        {!editor.viewInTitleBar && (
        <div className="studio-editor-mode studio-property-view" role="group" aria-label="Editor view">
          {/* Canvas: this widget's properties, states and options. Tree: the widget tree. */}
          {(["canvas", "tree"] as const).map((item) => (
            <button
              key={item}
              type="button"
              aria-pressed={canvasMode === (item === "tree" ? "tree" : "properties")}
              title={item === "tree" ? "The widget tree, following the selection" : "This widget's properties, states and options as cards"}
              onClick={() => onCanvasMode(item === "tree" ? "tree" : "properties")}
            >
              {item === "canvas" ? "Canvas" : "Tree"}
            </button>
          ))}
          <button type="button" aria-pressed={false} onClick={() => editor.onViewCode(rangeOf(node))}>
            Code
          </button>
        </div>
        )}

        {!editor.readOnly && (
          <button
            type="button"
            ref={addButton}
            className="studio-icon-button studio-add-menu-button"
            aria-label="Add a property, state or option"
            aria-haspopup="menu"
            title="Add a property, state or option (Ctrl+A)"
            onClick={(event) => {
              const box = event.currentTarget.getBoundingClientRect();
              setAddMenu({ x: box.left, y: box.bottom + 4 });
            }}
          >
            <MdAdd aria-hidden="true" />
          </button>
        )}
        {isComponent && (
          <button
            type="button"
            className="studio-text-button studio-definition-button"
            aria-label={"Open " + node.name + "'s definition"}
            title="Open its definition"
            onClick={() => editor.onOpenComponent(node.name)}
          >
            <MdOpenInNew aria-hidden="true" /> <span>Definition</span>
          </button>
        )}
        {node !== root && node.name !== "Variant" && !declaration && (
          <button type="button" className="studio-icon-button" aria-label={node.name + " actions"} title="Actions" onClick={onMenu}>
            <MdMoreVert aria-hidden="true" />
          </button>
        )}
        {editor.run}
        {declaration && !editor.readOnly && (
          <button
            type="button"
            className="studio-text-button studio-visual-danger"
            onClick={() => {
              const scope = entry?.group === "Options" && node.name.endsWith("State") ? "state" : "options";
              const uses = node.name === "Part" ? 0 : references(source, scope, declarationName);
              if (uses && !window.confirm(`${declarationName} is used ${uses} time${uses === 1 ? "" : "s"}. Delete it anyway?`)) return;
              run(() => deleteNode(source, range, context));
            }}
          >
            <MdDeleteOutline aria-hidden="true" /> Delete
          </button>
        )}
      </header>
      {general.length > 0 && (
        <ul className="studio-visual-problems" role="alert">
          {general.map((issue, index) => (
            <li key={index}>{issue.message}</li>
          ))}
        </ul>
      )}
      {!entry && <p className="studio-visual-empty">{node.name} isn't a known component, so its properties can only be edited in Code view.</p>}
      {canvasMode === "tree" ? (
        tree
      ) : (
        <PropertyCanvas
          storageKey={editor.documentId + ":" + node.name + ":" + ordinalOf(root, node)}
          pinKey={editor.documentId}
          linkedContainers
          cards={canvasCards()}
          links={canvasLinks()}
          canLink={(from, to) =>
            !editor.readOnly && (!!linkPair(from, to) || !!conditionPair(from, to) || !!inheritedPair(from, to))
          }
          onLink={(from, to) => {
            const pair = linkPair(from, to);
            if (pair) return link(pair.row, pair.ref);
            const conditional = conditionPair(from, to);
            if (conditional) return linkToCondition(conditional.row, conditional.condition);
            const drilled = inheritedPair(from, to);
            if (drilled) drill(drilled.row, drilled.driver);
          }}
          onBackgroundMenu={editor.readOnly ? undefined : (point) => setAddMenu(point)}
          canUnlink={(id) => !editor.readOnly && !!dynamicRow(id)}
          onUnlink={(id) => {
            const found = dynamicRow(id);
            if (found) run(() => setArgument(source, range, found.row.name, unlinkDynamic(found.value)));
          }}
          footer={checklist}
          extras={editor.checks}
          corner={editor.status}
          empty={
            <p className="studio-visual-empty studio-canvas-empty">
              No properties set. Use + to add a property, state or option.
            </p>
          }
        />
      )}
      {addMenu && (
        <StudioContextMenu
          label="Add"
          searchable
          x={addMenu.x}
          y={addMenu.y}
          items={[
            {
              label: "Property",
              menuLabel: "Add property",
              icon: <span className="studio-kind-dot is-property" />,
              hint: entry && available.length ? available.length + " available" : "none left",
              disabled: !entry || !available.length,
              children: available.map((item) => {
                const reveal = () => {
                  if (node === root && ROOT_FIELDS.includes(item.name)) setRevealed((current) => new Set(current).add(item.name));
                };
                // Custom…, or a property already set: its card, as before.
                const plain = () => {
                  reveal();
                  if (!item.set) run(() => setArgument(source, range, item.name, defaultFor(item.name, item.type)));
                };
                const write = (text: string) => {
                  reveal();
                  run(() => setArgument(source, range, item.name, text));
                };
                const point = addMenu;
                // Its values to pick from (Space.md, Align.center…), or a card for a border, gradient, icon or image.
                const choices = item.set
                  ? undefined
                  : valueMenu(item, {
                      config: editor.config,
                      write,
                      open: (kind) =>
                        kind === "custom"
                          ? plain()
                          : setValueCard({ kind, title: `Add ${item.name}`, x: point?.x ?? 0, y: point?.y ?? 0, write }),
                      onError: editor.onError,
                    });
                return {
                  label: item.name,
                  icon: <span className="studio-kind-dot is-property" />,
                  hint: item.set ? "edit" : item.type,
                  ...(choices ?? { onSelect: plain }),
                };
              }),
            },
            ...(["state", "option"] as const).map((kind) => ({
              label: kind === "state" ? "State" : "Option",
              menuLabel: kind === "state" ? "Add state" : "Add option",
              icon: <span className={"studio-kind-dot is-" + kind} />,
              hint: kind === "state" ? "a value it remembers" : "set where it's used",
              children: (kind === "state" ? STATE_TYPES : OPTION_TYPES).map((type) => ({
                label: type,
                icon: <span className={"studio-kind-dot is-" + kind} />,
                onSelect: () => run(() => newDeclaration(source, root, kind === "state" ? "states" : "options", type, editor.documentId)),
              })),
            })),
            {
              label: "Condition",
              icon: <span className="studio-kind-dot is-condition" />,
              hint: "styles for a screen or state",
              onSelect: () =>
                setPendingConditions((list) => {
                  const used = new Set(conditions.map(normalizeCondition));
                  const fresh = ["isDesktop()", "isMobile()", "isTablet()"].find((text) => !used.has(text)) ?? "isDesktop()";
                  return used.has(fresh) ? list : [...list, fresh];
                }),
            },
          ]}
          onClose={() => setAddMenu(undefined)}
        />
      )}
      {valueCard &&
        (() => {
          const done = (text: string) => {
            valueCard.write(text);
            setValueCard(undefined);
          };
          const close = () => setValueCard(undefined);
          const { kind, title, x, y } = valueCard;
          if (kind === "icon") return <IconPickerCard x={x} y={y} title={title} config={editor.config} onPick={done} onClose={close} />;
          if (kind === "border") return <BorderCard x={x} y={y} title={title} config={editor.config} onSet={done} onClose={close} />;
          if (kind === "gradient") return <GradientCard x={x} y={y} title={title} config={editor.config} onSet={done} onClose={close} />;
          return <ImageDataCard x={x} y={y} title={title} bindings={bindings} onSet={done} onClose={close} />;
        })()}
    </div>
  );
}
