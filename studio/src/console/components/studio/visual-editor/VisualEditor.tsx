import { useMemo, useState, useEffect, useRef, type DragEvent, type MouseEvent, type KeyboardEvent, type ReactNode, type CSSProperties } from "react";
import { migrateImports } from "../../../../lib/studio/migrateImports";
import { MdWarningAmber, MdCode, MdAdd, MdEdit, MdContentCopy, MdArrowUpward, MdArrowDownward, MdCallSplit, MdSwapHoriz, MdOpenInNew, MdDeleteOutline, MdMoreVert, MdChatBubbleOutline } from "react-icons/md";
import PromptAtCard from "../prompt-at-card/PromptAtCard";
import { parseSource, type CallExpr, type Expr, literalValue } from "../../../../lib/studio/parser";
import { pageVariant } from "../../../../lib/studio/pageModel";
import { scaffoldBlocker, type SourceEdit, deleteNode, duplicateNode, moveSibling, addDeclaration, setArguments, locateCall, WRAPPER_GROUPS, wrapperProblem, wrapNode, replacementsFor, replaceWidget, duplicateVariant, callLocations, setArgument, cdslString, insertWidget } from "../../../../lib/studio/sourceEdits";
import { selectableAt, structureOf, displayName, nodeLabel, type StructureNode, freeName, declaredNames, declarationSnippet, OPTION_TYPES, STATE_TYPES } from "../../../../lib/studio/visualModel";
import { type DropPlacement, moveSourceBlock } from "../../../../lib/studio/sourceMoves";
import { pageRequirements } from "../../../../lib/studio/pageChecklist";
import PropertyCanvas, { type CanvasCard, type CanvasLink, type CanvasLayout } from "../../../../components/studio/PropertyCanvas";
import StudioContextMenu, { type MenuItem } from "../../../../components/studio/StudioContextMenu";
import { declarationsOf, nameOf } from "../../../functions/studio/visual-fields/index";
import { describeCondition } from "../../../../lib/studio/conditions";
import { passChoices, type PassChoice, wiringFor, withStates } from "../../../../lib/studio/autoWire";
import ComponentPicker from "../../../../components/studio/ComponentPicker";
import { announceDeclaration } from "../../../../lib/studio/canvasPins";
import { useStudioCommand } from "../../../functions/studio/studio-commands/index";
import { storage } from "../../../../platform";
import type { VisualEditorProps, MenuRequest, PickerRequest, CanvasMode } from "../../../../components/studio/VisualEditor";
import { findStructure, widgetGraph, same, rangeOf, testOf } from "../../../functions/studio/visual-editor/index";
import { CANVAS_MODE_KEY, TREE_WIDTH_KEY } from "../../../constants/studio/visual-editor/index";
import { NameField } from "./NameField";
import { Properties } from "./Properties";
import { PageChecklist } from "./PageChecklist";

/**
 * The Visual editor: a structure tree and a properties form over the same
 * Duet the Code editor shows. Every change is a source edit applied through
 * the Code editor, so both views share one undo history.
 */
export function VisualEditor(props: VisualEditorProps) {
  const { source, components, currentComponent, readOnly } = props;
  const context = { components, currentComponent };
  // A Scaffold is the screen: never one inside another, across files too.
  const scaffoldReason = useMemo(
    () =>
      scaffoldBlocker(
        source,
        currentComponent ?? props.documentId,
        { ...props.pageSources, ...props.componentSources },
        Object.keys(props.componentSources ?? {}),
      ),
    [source, currentComponent, props.documentId, props.pageSources, props.componentSources],
  );
  const parsed = useMemo(() => parseSource(source), [source]);
  const root = parsed.root;
  const selected = useMemo(
    () => (root ? (selectableAt(root, props.cursor, context) ?? root) : undefined),
    [root, props.cursor, components, currentComponent],
  );
  // A Page's build is its one variant (pageModel.ts): edited the same way, with no variant list.
  const isPage = root?.name === "Page";
  const variants = useMemo(
    () =>
      root?.name === "Page"
        ? [pageVariant(root)].filter((item): item is CallExpr => !!item)
        : root?.args.variants?.type === "list"
          ? root.args.variants.items.filter((item): item is CallExpr => item.type === "call")
          : [],
    [root],
  );
  const [variantIndex, setVariantIndex] = useState(0);
  // Follow the selection into the variant it belongs to.
  useEffect(() => {
    const index = variants.findIndex((variant) => selected && selected.from >= variant.from && selected.to <= variant.to);
    if (index >= 0 && index !== variantIndex) setVariantIndex(index);
  }, [selected?.from, variants]);
  const variant = variants[Math.min(variantIndex, variants.length - 1)];
  const build = variant?.args.build;
  const structure = useMemo(() => (build ? structureOf(build, context) : undefined), [build, components, currentComponent]);
  const [menu, setMenu] = useState<MenuRequest>();
  // "Prompt at…": the box opens where the menu was, for the widget it was on.
  const [prompt, setPrompt] = useState<{ x: number; y: number; offset: number; widget: string }>();
  const menuAt = useRef({ x: 0, y: 0 });
  if (menu) menuAt.current = { x: menu.x, y: menu.y };
  const [picker, setPicker] = useState<PickerRequest>();
  // The explorer asks for a widget's menu: find it in any variant's layout.
  const handledMenu = useRef<number>();
  useEffect(() => {
    const request = props.menuRequest;
    if (!request || handledMenu.current === request.nonce) return;
    handledMenu.current = request.nonce;
    const target = { from: request.from, to: request.to } as Expr;
    for (const item of variants) {
      const found = item.args.build && findStructure(structureOf(item.args.build, context), target);
      if (found) {
        const label = (found.expr.type === "call" ? found.expr.name : "Expression") + " actions";
        setMenu({ x: request.x, y: request.y, items: widgetActions(found), label });
        props.onMenuHandled?.();
        return;
      }
    }
  }, [props.menuRequest, variants]);
  const run = (make: () => SourceEdit) => {
    if (readOnly) return;
    try {
      props.onEdit(make());
    } catch (problem) {
      props.onError(problem instanceof Error ? problem.message : "That change could not be made.");
    }
  };
  // Shortcuts on the selected widget: Ctrl+Shift+D, Delete (from the tree), Alt+↑/↓.
  useStudioCommand(["duplicate", "delete", "moveUp", "moveDown"], (command) => {
    const node = structure && selected ? findStructure(structure, selected) : undefined;
    if (!node || readOnly || node.expr.type !== "call") return;
    if (command === "delete" && !document.activeElement?.closest(".studio-visual-structure")) return;
    const range = { from: node.expr.from, to: node.expr.to };
    if (command === "delete") return run(() => deleteNode(source, range, context));
    if (!node.listed) return props.onError(`Only a widget in a list can be ${command === "duplicate" ? "duplicated" : "moved"}.`);
    if (command === "duplicate") return run(() => duplicateNode(source, range));
    const direction = command === "moveUp" ? -1 : 1;
    if (node.index + direction < 0 || node.index + direction >= node.siblings) return;
    run(() => moveSibling(source, range, direction));
  });

  // The canvas shows the selected widget's properties, or the widget tree.
  const [canvasMode, setCanvasModeState] = useState<CanvasMode>(() => {
    try {
      return storage.get(CANVAS_MODE_KEY) === "tree" ? "tree" : "properties";
    } catch {
      return "properties";
    }
  });
  const setCanvasMode = (mode: CanvasMode) => {
    setCanvasModeState(mode);
    try {
      storage.set(CANVAS_MODE_KEY, mode);
    } catch {
      // Convenience only.
    }
  };
  // The tree follows the selection: its ancestors and children; siblings hide unless asked for.
  const [treeShowAll, setTreeShowAll] = useState(false);
  /** A use of another project component: something states and options can be passed into. */
  const isSharedCall = (call: CallExpr) => !!props.componentSources?.[call.name] && call.name !== currentComponent;
  /** Dropping a state or option card on a shared widget's card (either way round): the ways to pass it in. */
  const passPair = (a: string, b: string) => {
    const [declaration, widget] = a.startsWith("w:") ? [b, a] : [a, b];
    const call = treeCanvas?.shared.get(widget);
    if (readOnly || !call || !/^(state|option):/.test(declaration)) return undefined;
    const ref = declaration.replace(/^option:/, "options.").replace(/^state:/, "state.");
    const choices = passChoices(source, call, props.componentSources![call.name], ref).filter((choice) => !choice.add || !!props.onEditDocument);
    return choices.length ? { call, ref, widget, choices } : undefined;
  };
  const passDown = (from: string, to: string) => {
    const pair = passPair(from, to);
    if (!pair) return;
    const { call } = pair;
    const apply = (choice: PassChoice) => {
      if (choice.add) {
        try {
          props.onEditDocument?.(call.name, addDeclaration(props.componentSources![call.name], "options", choice.add).source);
        } catch (problem) {
          props.onError(problem instanceof Error ? problem.message : "Could not add the option to " + call.name + ".");
          return;
        }
      }
      run(() => setArguments(source, { from: call.from, to: call.to }, choice.entries));
    };
    if (pair.choices.length === 1) return apply(pair.choices[0]);
    const box = document.querySelector(`[data-canvas-card="${CSS.escape(pair.widget)}"]`)?.getBoundingClientRect();
    setMenu({
      x: box?.left ?? 200,
      y: box?.bottom ?? 200,
      label: "Pass " + pair.ref + " to " + call.name,
      items: pair.choices.map((choice, index) => ({
        label: choice.label,
        section: index === 0 ? "Pass " + pair.ref + " as" : undefined,
        hint: choice.add ? "adds it to " + call.name : choice.entries.length > 1 ? "+ " + choice.entries[1][0] : undefined,
        onSelect: () => apply(choice),
      })),
    });
  };
  const treeCanvas = useMemo(() => {
    if (!structure) return null;
    const graph = widgetGraph(structure, selected, treeShowAll, props.componentSources ?? {}, context);
    const cards: CanvasCard[] = graph.nodes.map((entry) => {
      const expr = entry.node.expr;
      const call = expr.type === "call" ? expr : undefined;
      const isSelected = !entry.definition && !!call && same(call, selected);
      const isShared = !entry.definition && !!call && isSharedCall(call);
      return {
        id: entry.id,
        kind: "widget",
        label: call ? call.name : "Expression",
        render: (handle) => (
          <div
            className={
              "studio-tree-card" + (isSelected ? " is-selected" : "") + (entry.definition ? " is-definition" : "") + (isShared ? " is-shared" : "")
            }
            data-tree-node={call?.name ?? "expression"}
          >
            <div className="studio-tree-card-head">
              {handle}
              {entry.node.slotLabel && <span className="studio-visual-slot">{entry.node.slotLabel}</span>}
              <button
                type="button"
                className="studio-tree-card-name"
                title={entry.definition ? "Open " + entry.definition : "Select"}
                onClick={() => (entry.definition ? props.onOpenComponent(entry.definition) : props.onSelect(rangeOf(expr)))}
              >
                {call ? displayName(call.name) : "Expression"}
              </button>
            </div>
            {testOf(expr, entry.definition ? (props.componentSources?.[entry.definition] ?? "") : source) ? (
              <code className="studio-visual-slot studio-visual-test">
                {testOf(expr, entry.definition ? (props.componentSources?.[entry.definition] ?? "") : source)}
              </code>
            ) : (
              <small>{call ? nodeLabel(call).replace(/^[^·]*·\s*/, "") || call.name : source.slice(expr.from, Math.min(expr.to, expr.from + 40))}</small>
            )}
            {entry.hidden > 0 && (
              <small className="studio-tree-hidden">
                {entry.hidden} {entry.hidden === 1 ? "sibling" : "siblings"} hidden
              </small>
            )}
            {entry.definition && entry.root && <small className="studio-tree-from">from {entry.definition}</small>}
          </div>
        ),
      };
    });
    // The states and options beside the tree, linked to the widgets that use
    // them: read, set, called, or passed into a shared widget's option.
    const links: CanvasLink[] = [...graph.links];
    const used = new Set<string>();
    const shared = new Map<string, CallExpr>();
    // A widget hidden from the tree (a sibling off the selection's path, or
    // deeper than the cards shown) draws its links to its nearest shown
    // ancestor, dashed and counted: "reads inside ×2".
    const shown = new Set(graph.nodes.filter((entry) => !entry.definition).map((entry) => entry.id));
    const nested = new Map<string, { link: CanvasLink; count: number }>();
    const add = (link: CanvasLink, declaration: string, inside: boolean) => {
      used.add(declaration);
      if (!inside) {
        if (!links.some((item) => item.from === link.from && item.to === link.to && item.kind === link.kind)) links.push(link);
        return;
      }
      const key = link.kind + " " + link.from + " " + link.to;
      const found = nested.get(key);
      if (found) found.count++;
      else nested.set(key, { link, count: 1 });
    };
    const walk = (node: StructureNode, visible?: string) => {
      const id = "w:" + node.expr.from + ":" + node.expr.to;
      const at = shown.has(id) ? id : visible;
      const call = node.expr;
      if (at && call.type === "call") {
        const inside = at !== id;
        if (!inside && isSharedCall(call)) shared.set(id, call);
        // Its own arguments only: its children are walked on their own.
        let text = source.slice(call.from, call.to);
        for (const child of node.children)
          if (child.expr.from >= call.from && child.expr.to <= call.to)
            text = text.slice(0, child.expr.from - call.from) + " ".repeat(child.expr.to - child.expr.from) + text.slice(child.expr.to - call.from);
        for (const match of text.matchAll(/\b(?:SetState|Toggle)\(\s*state:\s*"([^"]+)"/g))
          add({ from: at, to: "state:" + match[1], kind: "writes" }, "state:" + match[1], inside);
        for (const match of text.matchAll(/\bRunAction\(\s*action:\s*options\.([A-Za-z_]\w*)/g))
          add({ from: at, to: "option:" + match[1], kind: "calls" }, "option:" + match[1], inside);
        for (const match of text.matchAll(/(?<![\w.])(state|options)\.([A-Za-z_]\w*)/g)) {
          const ref = (match[1] === "state" ? "state:" : "option:") + match[2];
          add({ from: ref, to: at, kind: isSharedCall(call) ? "passes" : "reads" }, ref, inside);
        }
      }
      for (const child of node.children) walk(child, at);
    };
    walk(structure);
    const VERBS: Partial<Record<CanvasLink["kind"], string>> = { writes: "sets", reads: "reads", calls: "calls", passes: "passes" };
    for (const { link, count } of nested.values())
      if (!links.some((item) => item.from === link.from && item.to === link.to && item.kind === link.kind))
        links.push({ ...link, nested: true, label: VERBS[link.kind] + " inside" + (count > 1 ? " ×" + count : "") });
    const declarations: CanvasCard[] = (root ? (["states", "options"] as const).flatMap((list) => declarationsOf(root, list).map((item) => ({ list, item }))) : [])
      .map(({ list, item }) => {
        const kind = list === "states" ? "state" : "option";
        const ref = (kind === "state" ? "state." : "options.") + nameOf(item);
        return {
          id: kind + ":" + nameOf(item),
          kind,
          parked: !used.has(kind + ":" + nameOf(item)),
          label: ref,
          render: (handle) => (
            <div className="studio-tree-decl" data-tree-decl={ref}>
              <header>
                {handle}
                <span>
                  {kind === "state" ? "State" : "Option"} · {item.name.replace(/(State|Option)$/, "")}
                </span>
              </header>
              <code>{ref}</code>
              {!readOnly && shared.size > 0 && item.name !== "ActionOption" && <small>Drag onto a shared widget to pass it down</small>}
            </div>
          ),
        };
      });
    // The states and options in a row along the top, the tree below them:
    // what they pass flows down into the widgets.
    const layout: CanvasLayout = (all, size, width) => {
      const placed = graph.layout(all, size, width);
      if (!declarations.length) return placed;
      const row = Math.max(...declarations.map((card) => size(card.id).h)) + 64;
      for (const id of Object.keys(placed)) placed[id] = { x: placed[id].x, y: placed[id].y + row };
      // Each one above the widgets it's linked to (the middle of them), in
      // order along the row without overlapping; unlinked ones at the end,
      // or over the top widget when nothing is linked.
      const top = graph.nodes[0] && placed[graph.nodes[0].id];
      const wanted = declarations.map((card, index) => {
        const ends = links
          .flatMap((link) => (link.from === card.id ? [link.to] : link.to === card.id ? [link.from] : []))
          .filter((id) => placed[id]);
        const centre = ends.length ? ends.reduce((sum, id) => sum + placed[id].x + size(id).w / 2, 0) / ends.length : undefined;
        return { card, index, x: centre === undefined ? undefined : centre - size(card.id).w / 2 };
      });
      const linkedFirst = [
        ...wanted.filter((item) => item.x !== undefined).sort((a, b) => a.x! - b.x! || a.index - b.index),
        ...wanted.filter((item) => item.x === undefined),
      ];
      let x = linkedFirst[0]?.x ?? Math.max(16, top ? top.x + size(graph.nodes[0].id).w / 2 - size(declarations[0].id).w / 2 : 16);
      for (const item of linkedFirst) {
        x = Math.max(x, item.x ?? x);
        placed[item.card.id] = { x, y: 68 };
        x += size(item.card.id).w + 16;
      }
      return placed;
    };
    // Containers: the states and options row; each shared component's own
    // tree ("built from"); and the selected widget with its children. Each
    // moves as a whole by its label.
    const selectedId = selected ? "w:" + selected.from + ":" + selected.to : "";
    const children = links.filter((link) => link.kind === "child" && link.from === selectedId).map((link) => link.to);
    const definitions = new Map<string, string[]>();
    for (const entry of graph.nodes)
      if (entry.definition) definitions.set(entry.definition, [...(definitions.get(entry.definition) ?? []), entry.id]);
    const containers = [
      ...(declarations.length ? [{ id: "declarations", label: "States & options", cards: declarations.map((card) => card.id) }] : []),
      ...[...definitions].map(([name, ids]) => ({ id: "definition:" + name, label: name, cards: ids })),
      ...(selected && children.length ? [{ id: "selected", label: displayName(selected.name), cards: [selectedId, ...children] }] : []),
    ];
    return { cards: [...cards, ...declarations], links, layout, shared, containers };
  }, [structure, selected, treeShowAll, props.componentSources, source, readOnly, currentComponent]);
  const [checklistOpen, setChecklistOpen] = useState(false);
  const requirements = useMemo(
    () => (props.page ? pageRequirements(props.page, source, props.componentSources) : []),
    [props.page?.id, props.page?.path, source, props.componentSources],
  );

  // The structure column's width, dragged by the divider and remembered.
  const shell = useRef<HTMLDivElement>(null);
  const [treeWidth, setTreeWidth] = useState<number | undefined>(() => {
    try {
      const saved = Number(storage.get(TREE_WIDTH_KEY));
      return saved > 0 ? saved : undefined;
    } catch {
      return undefined;
    }
  });
  const resizing = useRef(false);
  const resizeTree = (width: number) => {
    const total = shell.current?.clientWidth ?? 800;
    const next = Math.round(Math.max(160, Math.min(total - 240, width)));
    setTreeWidth(next);
    try {
      storage.set(TREE_WIDTH_KEY, String(next));
    } catch {
      // Remembering the width is a convenience only.
    }
  };

  // Drag and drop in the tree: the same source moves the explorer made, so a
  // drop is one edit in the shared undo history.
  const [drag, setDrag] = useState<{ from: number; to: number; name: string }>();
  const [drop, setDrop] = useState<{ from: number; to: number; name: string; placement: DropPlacement; error?: string }>();
  const plans = useRef(new Map<string, string>());
  useEffect(() => {
    plans.current.clear();
    setDrag(undefined);
    setDrop(undefined);
  }, [source]);
  const selection = (range: { from: number; to: number }) => ({ documentId: props.documentId, from: range.from, to: range.to });
  const moveTo = (target: CallExpr, placement: DropPlacement) => {
    if (!drag) throw new Error("Pick up a widget first.");
    return moveSourceBlock(source, selection(drag), selection(target), placement, components, currentComponent);
  };
  /** Why this drop isn't possible, or "" when it is. Cached for the drag. */
  const dropError = (target: CallExpr, placement: DropPlacement) => {
    const key = target.from + ":" + target.to + ":" + placement;
    let error = plans.current.get(key);
    if (error === undefined) {
      try {
        moveTo(target, placement);
        error = "";
      } catch (problem) {
        error = problem instanceof Error ? problem.message : "This move isn't available.";
      }
      plans.current.set(key, error);
    }
    return error;
  };
  /** Top quarter before, bottom quarter after, middle inside; a widget that can't hold the drop splits in half. */
  const placementAt = (target: CallExpr, event: DragEvent<HTMLElement>): DropPlacement => {
    const box = event.currentTarget.getBoundingClientRect();
    const fraction = (event.clientY - box.top) / box.height;
    const edge: DropPlacement = fraction < 0.5 ? "before" : "after";
    if (fraction < 0.25 || fraction > 0.75) return edge;
    return dropError(target, "inside") ? edge : "inside";
  };
  const dragHandlers = (expr: Expr) => {
    if (readOnly || expr.type !== "call") return {};
    return {
      onDragOver(event: DragEvent<HTMLElement>) {
        if (!drag) return;
        event.preventDefault();
        const placement = placementAt(expr, event);
        const error = dropError(expr, placement) || undefined;
        event.dataTransfer.dropEffect = error ? "none" : "move";
        if (drop?.from !== expr.from || drop.to !== expr.to || drop.placement !== placement || drop.error !== error)
          setDrop({ from: expr.from, to: expr.to, name: expr.name, placement, error });
      },
      onDragLeave(event: DragEvent<HTMLElement>) {
        if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
        setDrop((current) => (current?.from === expr.from && current.to === expr.to ? undefined : current));
      },
      onDrop(event: DragEvent<HTMLElement>) {
        if (!drag) return;
        event.preventDefault();
        const placement = placementAt(expr, event);
        setDrop(undefined);
        setDrag(undefined);
        run(() => moveTo(expr, placement));
      },
    };
  };

  if (!root)
    return (
      <div className="studio-visual-syntax" role="alert">
        <MdWarningAmber aria-hidden="true" />
        <h2>The source has a syntax error</h2>
        <p>{parsed.diagnostics[0]?.message ?? "The source cannot be read."}</p>
        <p>The Visual editor needs a readable source. Fix it in Code view, then come back.</p>
        <button
          type="button"
          className="studio-text-button"
          onClick={() => {
            const at = parsed.diagnostics[0]?.from ?? 0;
            props.onViewCode({ from: at, to: at, focusTo: at });
          }}
        >
          <MdCode aria-hidden="true" /> Fix in Code
        </button>
      </div>
    );

  const openPicker = (request: Omit<PickerRequest, "anchor">, element?: Element | null) => {
    const box = element?.getBoundingClientRect();
    setPicker({ ...request, anchor: { x: box ? box.left : window.innerWidth / 2 - 180, y: box ? box.bottom + 4 : 120 } });
  };

  /** The context-menu items for a widget (or the expression in a slot). */
  function widgetActions(node: StructureNode, element?: Element | null): MenuItem[] {
    const expr = node.expr;
    const range = { from: expr.from, to: expr.to };
    const call = expr.type === "call" ? expr : undefined;
    const name = call?.name ?? "expression";
    const items: MenuItem[] = [];
    if (call && props.onPromptAt) {
      const widget = displayName(call.name);
      items.push({
        section: "Claude",
        label: "Prompt at…",
        icon: <MdChatBubbleOutline />,
        hint: widget,
        onSelect: () => setPrompt({ ...menuAt.current, offset: call.from, widget }),
      });
    }
    if (call) {
      for (const slot of node.listSlots)
        items.push({
          section: items.some((item) => item.section === "Add") ? undefined : "Add",
          label: node.listSlots.length > 1 ? `Add to ${slot}…` : "Add child…",
          icon: <MdAdd />,
          disabled: readOnly,
          onSelect: () => openPicker({ title: `Add to ${name}`, range, placement: "inside", slot }, element),
        });
      for (const slot of node.emptySlots)
        items.push({
          section: items.some((item) => item.section === "Add") ? undefined : "Add",
          label: `Set ${slot}…`,
          icon: <MdAdd />,
          disabled: readOnly,
          onSelect: () => openPicker({ title: `${name} · ${slot}`, range, placement: "inside", slot }, element),
        });
    }
    if (node.listed) {
      items.push(
        {
          section: items.some((item) => item.section === "Add") ? undefined : "Add",
          label: "Insert before…",
          icon: <MdAdd />,
          disabled: readOnly,
          onSelect: () => openPicker({ title: `Before ${name}`, range, placement: "before" }, element),
        },
        {
          label: "Insert after…",
          icon: <MdAdd />,
          disabled: readOnly,
          onSelect: () => openPicker({ title: `After ${name}`, range, placement: "after" }, element),
        },
      );
    }
    items.push({
      section: "Edit",
      label: "Edit properties",
      icon: <MdEdit />,
      disabled: !call,
      onSelect: () => props.onSelect(rangeOf(expr)),
    });
    if (node.listed)
      items.push(
        { label: "Duplicate", icon: <MdContentCopy />, disabled: readOnly, onSelect: () => run(() => duplicateNode(source, range)) },
        {
          label: "Move up",
          icon: <MdArrowUpward />,
          disabled: readOnly || node.index === 0,
          onSelect: () => run(() => moveSibling(source, range, -1)),
        },
        {
          label: "Move down",
          icon: <MdArrowDownward />,
          disabled: readOnly || node.index >= node.siblings - 1,
          onSelect: () => run(() => moveSibling(source, range, 1)),
        },
      );
    if (call) {
      // Wrap with ▸ a group ▸ a wrapper; what can't go here says why.
      const parent = locateCall(source, range)?.parent?.name;
      items.push({
        section: "Change",
        label: "Wrap with",
        icon: <MdCallSplit />,
        disabled: readOnly,
        children: WRAPPER_GROUPS.map((group) => ({
          label: group.label,
          children: group.wrappers.map((wrapper) => {
            // A page lays out at most one Scaffold, across its components too.
            const problem = wrapper === "Scaffold" ? (scaffoldReason ?? undefined) : wrapperProblem(wrapper, parent);
            return {
              label: wrapper,
              hint: problem ? "unavailable" : undefined,
              title: problem ? problem + "." : undefined,
              disabled: !!problem,
              onSelect: () => run(() => wrapNode(source, range, wrapper)),
            };
          }),
        })),
      });
      const swaps = replacementsFor(call.name);
      if (swaps.length)
        items.push({
          label: "Replace with",
          icon: <MdSwapHoriz />,
          disabled: readOnly,
          children: swaps.map((other) => ({
            label: other,
            hint: "keeps what it can",
            onSelect: () => run(() => replaceWidget(source, range, other)),
          })),
        });
    }
    if (call && (props.canMakeUnique(call.from) || components.has(call.name))) {
      items.push({
        section: "Component",
        label: "Make unique",
        icon: <MdCallSplit />,
        disabled: readOnly || !props.canMakeUnique(call.from),
        onSelect: () => props.onMakeUnique(call.from),
      });
      items.push({ label: "Open definition", icon: <MdOpenInNew />, onSelect: () => props.onOpenComponent(call.name) });
    }
    items.push(
      { section: "Source", label: "View in code", icon: <MdCode />, onSelect: () => props.onViewCode(rangeOf(expr)) },
      {
        label: "Delete",
        danger: true,
        icon: <MdDeleteOutline />,
        disabled: readOnly,
        onSelect: () => run(() => deleteNode(source, range, context)),
      },
    );
    return items;
  }

  function openMenu(event: MouseEvent | KeyboardEvent, label: string, items: MenuItem[]) {
    event.preventDefault();
    const box = (event.currentTarget as Element).getBoundingClientRect();
    const point = "clientX" in event && event.clientX ? { x: event.clientX, y: event.clientY } : { x: box.left + 24, y: box.bottom };
    setMenu({ ...point, items, label });
  }

  const treeRow = (node: StructureNode, depth: number): ReactNode => {
    const expr = node.expr;
    const isSelected = expr.type === "call" ? same(expr, selected) : false;
    const label = expr.type === "call" ? nodeLabel(expr) : "Expression · " + source.slice(expr.from, Math.min(expr.to, expr.from + 40));
    const menuLabel = (expr.type === "call" ? expr.name : "Expression") + " actions";
    const isDropTarget = !!drop && drop.from === expr.from && drop.to === expr.to;
    return (
      <li key={expr.from + ":" + expr.to} role="none" style={{ "--depth": depth } as CSSProperties}>
        <div
          className={
            "studio-visual-row" +
            (isSelected ? " is-selected" : "") +
            (drag && drag.from === expr.from && drag.to === expr.to ? " is-dragging" : "") +
            (isDropTarget ? " is-drop-" + drop.placement + (drop.error ? " is-drop-invalid" : "") : "")
          }
          style={{ paddingLeft: 6 + depth * 18 }}
          {...dragHandlers(expr)}
        >
          <button
            type="button"
            role="treeitem"
            draggable={!readOnly && expr.type === "call" && depth > 0}
            onDragStart={(event) => {
              if (expr.type !== "call") return;
              plans.current.clear();
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData("application/x-upskale-block", expr.name);
              setDrag({ from: expr.from, to: expr.to, name: expr.name });
            }}
            onDragEnd={() => {
              setDrag(undefined);
              setDrop(undefined);
            }}
            aria-selected={isSelected}
            className="studio-visual-node"
            data-visual-node={expr.type === "call" ? expr.name : "expression"}
            onClick={() => props.onSelect(rangeOf(expr))}
            onContextMenu={(event) => {
              // Ctrl+right-click on a shared component opens its own tree.
              if ((event.ctrlKey || event.metaKey) && expr.type === "call" && components.has(expr.name)) {
                event.preventDefault();
                props.onOpenComponent(expr.name);
                return;
              }
              openMenu(event, menuLabel, widgetActions(node, event.currentTarget));
            }}
            onKeyDown={(event) => {
              if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10"))
                openMenu(event, menuLabel, widgetActions(node, event.currentTarget));
              if ((event.key === "Delete" || event.key === "Backspace") && !readOnly && expr.type === "call") {
                // Handled here: the Delete shortcut mustn't delete a second widget.
                event.preventDefault();
                run(() => deleteNode(source, { from: expr.from, to: expr.to }, context));
              }
            }}
          >
            {node.slotLabel && <span className="studio-visual-slot">{node.slotLabel}</span>}
            <span className="studio-visual-name">{label}</span>
            {testOf(expr, source) && (
              <span className="studio-visual-slot studio-visual-test" title={"When " + describeCondition(testOf(expr, source)!)}>
                {testOf(expr, source)}
              </span>
            )}
          </button>
          <button
            type="button"
            className="studio-icon-button studio-visual-more"
            aria-label={menuLabel}
            title="Actions"
            onClick={(event) => openMenu(event, menuLabel, widgetActions(node, event.currentTarget))}
          >
            <MdMoreVert aria-hidden="true" />
          </button>
        </div>
        {(node.children.length > 0 || node.emptySlots.length > 0 || (node.listSlots.length > 0 && expr.type === "call")) && (
          <ul role="group">
            {node.children.map((child) => treeRow(child, depth + 1))}
            {!readOnly &&
              expr.type === "call" &&
              [...node.listSlots.filter((slot) => !node.children.some((child) => child.slot === slot) || isSelected), ...node.emptySlots].map(
                (slot) => (
                  <li key={"add-" + slot} role="none" className="studio-visual-add-row" style={{ "--depth": depth + 1 } as CSSProperties}>
                    <button
                      type="button"
                      className="studio-visual-add"
                      style={{ marginLeft: 6 + (depth + 1) * 18 }}
                      onClick={(event) =>
                        openPicker(
                          { title: `${expr.name} · ${slot}`, range: { from: expr.from, to: expr.to }, placement: "inside", slot },
                          event.currentTarget,
                        )
                      }
                    >
                      <MdAdd aria-hidden="true" /> Add {node.listSlots.includes(slot) ? (node.listSlots.length > 1 ? "to " + slot : "child") : slot}
                    </button>
                  </li>
                ),
              )}
          </ul>
        )}
      </li>
    );
  };

  const variantLabel = (item: CallExpr, index: number) =>
    String(literalValue(item.args.label) ?? literalValue(item.args.id) ?? "Variant " + (index + 1));
  const [renamingVariant, setRenamingVariant] = useState<number>();
  const variantActions = (item: CallExpr, index: number): MenuItem[] => [
    { label: "Rename", icon: <MdEdit />, onSelect: () => setRenamingVariant(index) },
    {
      label: "Duplicate",
      icon: <MdContentCopy />,
      onSelect: () => run(() => duplicateVariant(source, { from: item.from, to: item.to }, variantLabel(item, index) + " copy")),
    },
    {
      label: "Delete",
      danger: true,
      icon: <MdDeleteOutline />,
      disabled: variants.length < 2,
      onSelect: () => {
        if (window.confirm(`Delete the ${variantLabel(item, index)} variant and its layout?`))
          run(() => deleteNode(source, { from: item.from, to: item.to }, context));
      },
    },
  ];

  const declarations = (list: "options" | "states" | "parts", title: string, types: readonly string[]) => {
    const items = root.args[list]?.type === "list" ? (root.args[list] as Extract<Expr, { type: "list" }>).items : [];
    // Snippets also list the project components this document uses: both are
    // reusable layout, one kept in this file and one in its own.
    const imported =
      list === "parts"
        ? [...new Set(callLocations(root).map(({ node }) => node.name))].filter(
            (name) => components.has(name) && name !== currentComponent,
          )
        : [];
    const add = (type: string) => {
      const base = list === "states" ? "value" : list === "parts" ? "part" : type === "ActionOption" ? "onTap" : "option";
      const name = freeName(base, declaredNames(root, list));
      run(() => addDeclaration(source, list, declarationSnippet(type, name)));
      announceDeclaration(props.documentId, list, name);
    };
    return (
      <section className={"studio-visual-declarations is-" + list} aria-label={title}>
        <header>
          <span className={"studio-kind-dot is-" + (list === "states" ? "state" : list === "options" ? "option" : "part")} aria-hidden="true" />
          <span>{title}</span>
          {items.length + imported.length > 0 && <small className="studio-visual-count">{items.length + imported.length}</small>}
          <span className="studio-visual-spacer" />
          {!readOnly &&
            (types.length === 1 ? (
              <button type="button" className="studio-icon-button" aria-label={list === "parts" ? "Add snippet" : "Add " + list.slice(0, -1)} title={list === "parts" ? "Add a snippet: a reusable piece of layout" : "Add"} onClick={() => add(types[0])}>
                <MdAdd aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                className="studio-icon-button"
                aria-label={"Add " + list.slice(0, -1)}
                title="Add"
                onClick={(event) =>
                  openMenu(
                    event,
                    "Add " + list.slice(0, -1),
                    types.map((type) => ({ label: type, icon: <MdAdd />, onSelect: () => add(type) })),
                  )
                }
              >
                <MdAdd aria-hidden="true" />
              </button>
            ))}
        </header>
        <ul role="tree" aria-label={title}>
          {items.map((item) =>
            item.type === "call" ? (
              <li key={item.from} role="none">
                <button
                  type="button"
                  role="treeitem"
                  aria-selected={same(item, selected)}
                  className={"studio-visual-node" + (same(item, selected) ? " is-selected" : "")}
                  onClick={() => props.onSelect(rangeOf(item))}
                >
                  <span className="studio-visual-name studio-decl-item-name">{String(literalValue(item.args.name) ?? item.name)}</span>
                  <small className="studio-decl-item-type">{displayName(item.name).replace(/(State|Option)$/, "")}</small>
                  {item.args.default && (
                    <code className="studio-decl-item-value" title="Starting value">
                      {source.slice(item.args.default.from, item.args.default.to)}
                    </code>
                  )}
                </button>
              </li>
            ) : null,
          )}
          {imported.map((name) => (
            <li key={"component:" + name} role="none">
              <button
                type="button"
                role="treeitem"
                aria-selected={false}
                className="studio-visual-node"
                title={"Open " + name + ", a component in its own file"}
                onClick={() => props.onOpenComponent(name)}
              >
                <span className="studio-visual-name studio-decl-item-name">{name}</span>
                <small className="studio-decl-item-type">Component</small>
                <MdOpenInNew className="studio-decl-item-open" aria-hidden="true" />
              </button>
            </li>
          ))}
          {!items.length && !imported.length && <li className="studio-visual-empty">None yet</li>}
        </ul>
      </section>
    );
  };

  return (
    <div
      ref={shell}
      className="studio-visual"
      style={treeWidth ? ({ "--visual-tree-width": treeWidth + "px" } as CSSProperties) : undefined}
    >
      <section className="studio-visual-structure" aria-label="Structure">
        <div className="studio-visual-toolbar">
          <button
            type="button"
            className={"studio-visual-component" + (same(root, selected) ? " is-selected" : "")}
            onClick={() => props.onSelect(rangeOf(root))}
          >
            {String(root.args.name?.type === "literal" ? root.args.name.value : isPage ? "Page" : "Component")}
          </button>
          {props.switcher}
          <span className="studio-visual-spacer" />
          {props.run}
        </div>
        {variants.length > 0 && !isPage && (
          <div className="studio-visual-variants">
            <div className="studio-visual-variants-head">
              <span className="studio-visual-variants-title">Variants</span>
              <small className="studio-visual-count">{variants.length}</small>
              <span className="studio-visual-spacer" />
              {!readOnly && variant && (
                <button
                  type="button"
                  className="studio-icon-button"
                  aria-label="Add variant"
                  title="Add a variant (a copy of this one)"
                  onClick={() => run(() => duplicateVariant(source, { from: variant.from, to: variant.to }, "Variant " + (variants.length + 1)))}
                >
                  <MdAdd aria-hidden="true" />
                </button>
              )}
            </div>
            <div className="studio-visual-variant-list" role="tablist" aria-label="Variants" aria-orientation="vertical">
              {variants.map((item, index) =>
                renamingVariant === index && !readOnly ? (
                  <NameField
                    key={item.from}
                    className="studio-visual-variant-name"
                    value={variantLabel(item, index)}
                    label={"Rename variant " + variantLabel(item, index)}
                    readOnly={readOnly}
                    autoFocus
                    onCommit={(next) => run(() => setArgument(source, { from: item.from, to: item.to }, "label", cdslString(next)))}
                    onDone={() => setRenamingVariant(undefined)}
                  />
                ) : (
                  <div key={item.from} className={"studio-visual-variant" + (index === variantIndex ? " is-selected" : "")}>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={index === variantIndex}
                      title="Double-click to rename. Right-click for more."
                      onClick={() => {
                        setVariantIndex(index);
                        props.onSelect(rangeOf(item));
                      }}
                      onDoubleClick={() => !readOnly && setRenamingVariant(index)}
                      onContextMenu={(event) => !readOnly && openMenu(event, variantLabel(item, index) + " variant", variantActions(item, index))}
                    >
                      {variantLabel(item, index)}
                    </button>
                    {!readOnly && (
                      <button
                        type="button"
                        className="studio-icon-button"
                        aria-label={variantLabel(item, index) + " variant actions"}
                        title="Rename, duplicate or delete this variant"
                        onClick={(event) => openMenu(event, variantLabel(item, index) + " variant", variantActions(item, index))}
                      >
                        <MdMoreVert aria-hidden="true" />
                      </button>
                    )}
                  </div>
                ),
              )}
            </div>
          </div>
        )}
        <div className="studio-visual-tree">
          {structure ? (
            <ul role="tree" aria-label="Layout">
              {/* The variant's name heads its tree, like a Scaffold's body. */}
              {treeRow(variant ? { ...structure, slotLabel: variantLabel(variant, variantIndex) } : structure, 0)}
            </ul>
          ) : (
            <p className="studio-visual-empty">This variant has no layout yet.</p>
          )}
          {drag && (
            <p className={"studio-visual-drop-status" + (drop?.error ? " is-invalid" : "")} role="status">
              {drop
                ? (drop.error ?? (drop.placement === "inside" ? "Move into " : "Move " + drop.placement + " ") + drop.name)
                : "Moving " + drag.name + ". Drop on a widget, or above or below it."}
            </p>
          )}
        </div>
        {declarations("options", "Options", OPTION_TYPES)}
        {declarations("states", "States", STATE_TYPES)}
        {declarations("parts", "Snippets", ["Part"])}
      </section>
      <div
        className="studio-visual-resizer"
        role="separator"
        aria-label="Resize structure"
        aria-orientation="vertical"
        aria-valuemin={160}
        aria-valuenow={treeWidth}
        tabIndex={0}
        onPointerDown={(event) => {
          resizing.current = true;
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (resizing.current && shell.current) resizeTree(event.clientX - shell.current.getBoundingClientRect().left);
        }}
        onPointerUp={(event) => {
          resizing.current = false;
          event.currentTarget.releasePointerCapture(event.pointerId);
        }}
        onPointerCancel={() => (resizing.current = false)}
        onDoubleClick={() => {
          setTreeWidth(undefined);
          try {
            storage.remove(TREE_WIDTH_KEY);
          } catch {
            // Convenience only.
          }
        }}
        onKeyDown={(event) => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          event.preventDefault();
          const current = treeWidth ?? event.currentTarget.previousElementSibling?.getBoundingClientRect().width ?? 280;
          resizeTree(current + (event.key === "ArrowRight" ? 16 : -16));
        }}
      />
      <section className="studio-visual-properties is-canvas" aria-label="Properties">
        {selected && (
          <Properties
            key={selected.from + ":" + selected.name}
            node={selected}
            root={root}
            source={source}
            editor={props}
            run={run}
            canvasMode={canvasMode}
            onCanvasMode={setCanvasMode}
            tree={
              treeCanvas && (
                <PropertyCanvas
                  storageKey={props.documentId + ":tree"}
                  pinKey={props.documentId}
                  cards={treeCanvas.cards}
                  links={treeCanvas.links}
                  layout={treeCanvas.layout}
                  fixedCardWidth={200}
                  containers={treeCanvas.containers}
                  focus={selected ? "w:" + selected.from + ":" + selected.to : undefined}
                  canLink={(from, to) => !!passPair(from, to)}
                  onLink={passDown}
                  footer={
                    <button
                      type="button"
                      className="studio-tree-follow"
                      aria-pressed={treeShowAll}
                      title={treeShowAll ? "Follow the selection: hide the siblings along its path" : "Show every widget in the tree"}
                      onClick={() => setTreeShowAll((all) => !all)}
                    >
                      {treeShowAll ? "Showing all" : "Following selection"}
                    </button>
                  }
                  extras={props.checks}
                  corner={props.status}
                />
              )
            }
            checklist={
              requirements.length > 0 && (
                <PageChecklist
                  results={requirements}
                  readOnly={readOnly}
                  open={checklistOpen}
                  onToggle={() => setChecklistOpen((open) => !open)}
                  onShow={(at) => props.onSelect({ from: at.from, to: at.to, focusTo: at.from + at.name.length })}
                  onAdd={(snippet) =>
                    run(() => {
                      if (!build || build.type !== "call") throw new Error("Give this page a layout first.");
                      // What the snippet reads, imported (migrateImports.ts).
                      const done = insertWidget(source, { from: build.from, to: build.to }, "inside", snippet, context);
                      const imported = migrateImports(done.source);
                      if (imported === done.source) return done;
                      // The selection moves with what was added before it.
                      let same = 0;
                      while (same < done.source.length && done.source[same] === imported[same]) same++;
                      const shift = same <= done.selection.from ? imported.length - done.source.length : 0;
                      return { ...done, source: imported, selection: { from: done.selection.from + shift, to: done.selection.to + shift } };
                    })
                  }
                />
              )
            }
            onMenu={(event) => {
              const node = findStructure(structure, selected);
              openMenu(event, selected.name + " actions", node ? widgetActions(node, event.currentTarget) : []);
            }}
          />
        )}
      </section>
      {menu && <StudioContextMenu label={menu.label} x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(undefined)} />}
      {prompt && props.onPromptAt && (
        <PromptAtCard
          x={prompt.x}
          y={prompt.y}
          target={props.onPromptAt.label(prompt)}
          onSend={(text) => props.onPromptAt!.send(text, prompt)}
          onClose={() => setPrompt(undefined)}
        />
      )}
      {picker && (
        <ComponentPicker
          request={picker}
          exclude={scaffoldReason ? ["Scaffold"] : []}
          snippets={declaredNames(root, "parts")}
          components={components}
          templates={props.templates}
          onClose={() => setPicker(undefined)}
          onPick={(item) => {
            setPicker(undefined);
            run(() => {
              const snippet = item.template ? props.onImportTemplate(item.template) + "()" : item.snippet;
              // What it needs from this page (states, and what a component is passed) comes with it.
              const componentSource = item.template?.source ?? (components.has(item.name) ? props.componentSources?.[item.name] : undefined);
              const wiring = wiringFor(source, snippet, componentSource);
              return withStates(insertWidget(source, picker.range, picker.placement, wiring.snippet, context, picker.slot), wiring.declarations);
            });
          }}
        />
      )}
    </div>
  );
}

export default VisualEditor;
