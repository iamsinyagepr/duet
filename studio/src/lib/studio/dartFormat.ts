/**
 * A small formatter for the Dart the Studio compiler generates.
 *
 * The emitter builds code by concatenating fragments (and stripping its own
 * marker comments), which leaves stray line breaks and no consistent
 * indentation. This re-lays it out in the shape `dart format` produces: a
 * bracket group stays on one line when it fits in 80 columns, otherwise its
 * arguments go one per line with a trailing comma, and blocks get one
 * statement per line. Strings and comments are copied untouched.
 *
 * It only has to handle generated code, not arbitrary Dart, and it records
 * where every token moved so source mappings can follow.
 */

const WIDTH = 80;
const INDENT = "  ";

interface Token {
  kind: "atom" | "string" | "comment" | "open" | "close" | "comma" | "semi";
  text: string;
  start: number;
  end: number;
  /** There was whitespace before this token in the input. */
  space: boolean;
  /** Where the token was written in the output. */
  out?: number;
}
interface Group {
  kind: "group";
  open: Token;
  items: Node[];
  close: Token;
}
type Node = Token | Group;

/** Scan a string literal starting at `i`; returns the index after it. */
function stringEnd(source: string, i: number): number {
  let start = i;
  if (source[start] === "r") start++;
  const quote = source[start];
  const triple = source.startsWith(quote.repeat(3), start);
  const closing = triple ? quote.repeat(3) : quote;
  const raw = start !== i;
  let j = start + closing.length;
  while (j < source.length) {
    if (!raw && source[j] === "\\") {
      j += 2;
      continue;
    }
    if (source.startsWith(closing, j)) return j + closing.length;
    if (!raw && source[j] === "$" && source[j + 1] === "{") {
      // Interpolation: skip balanced braces, including nested strings.
      let depth = 0;
      j++;
      while (j < source.length) {
        const c = source[j];
        if (c === "'" || c === '"') {
          j = stringEnd(source, j);
          continue;
        }
        if (c === "{") depth++;
        else if (c === "}" && --depth === 0) {
          j++;
          break;
        }
        j++;
      }
      continue;
    }
    if (!triple && source[j] === "\n") return j;
    j++;
  }
  return j;
}

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0,
    space = false;
  const push = (kind: Token["kind"], end: number) => {
    tokens.push({ kind, text: source.slice(i, end), start: i, end, space });
    space = false;
    i = end;
  };
  while (i < source.length) {
    const c = source[i];
    if (/\s/.test(c)) {
      space = true;
      i++;
    } else if (source.startsWith("//", i)) {
      const end = source.indexOf("\n", i);
      push("comment", end < 0 ? source.length : end);
    } else if (source.startsWith("/*", i)) {
      const end = source.indexOf("*/", i + 2);
      push("comment", end < 0 ? source.length : end + 2);
    } else if (
      c === "'" ||
      c === '"' ||
      (c === "r" &&
        (source[i + 1] === "'" || source[i + 1] === '"') &&
        !/[\w$]/.test(source[i - 1] ?? ""))
    ) {
      push("string", stringEnd(source, i));
    } else if ("([{".includes(c)) push("open", i + 1);
    else if (")]}".includes(c)) push("close", i + 1);
    else if (c === ",") push("comma", i + 1);
    else if (c === ";") push("semi", i + 1);
    else {
      let j = i + 1;
      while (
        j < source.length &&
        !/[\s()[\]{},;'"]/.test(source[j]) &&
        !source.startsWith("//", j) &&
        !source.startsWith("/*", j)
      )
        j++;
      push("atom", j);
    }
  }
  return tokens;
}

function parse(tokens: Token[]): Node[] {
  let i = 0;
  function sequence(close?: string): Node[] {
    const nodes: Node[] = [];
    while (i < tokens.length) {
      const token = tokens[i];
      if (token.kind === "close") {
        if (close) return nodes;
        nodes.push(token); // unbalanced: keep it as text
        i++;
        continue;
      }
      i++;
      if (token.kind === "open") {
        const expected = { "(": ")", "[": "]", "{": "}" }[token.text]!;
        const items = sequence(expected);
        const end = tokens[i];
        if (end?.kind === "close") {
          i++;
          nodes.push({ kind: "group", open: token, items, close: end });
        } else nodes.push(token, ...items);
      } else nodes.push(token);
    }
    return nodes;
  }
  return sequence();
}

const isGroup = (node: Node | undefined): node is Group =>
  node?.kind === "group";
const first = (node: Node): Token => (isGroup(node) ? node.open : node);
const hasComment = (nodes: Node[]): boolean =>
  nodes.some((node) =>
    isGroup(node) ? hasComment(node.items) : node.kind === "comment",
  );

/** A `{...}` holding statements (a body), rather than a map, set or named parameters. */
function isBlock(group: Group): boolean {
  if (group.open.text !== "{") return false;
  return group.items.some(
    (node) =>
      (!isGroup(node) &&
        (node.kind === "semi" ||
          (node.kind === "atom" && /^(case|default:?)$/.test(node.text)))) ||
      (isGroup(node) && isBlock(node)),
  );
}

/** if/for/switch/while/catch headers read best on one line, whatever their length. */
function isHeader(previous: Node | undefined): boolean {
  return (
    !!previous &&
    !isGroup(previous) &&
    previous.kind === "atom" &&
    /^(if|for|switch|while|catch|await\s+for)$/.test(previous.text)
  );
}

function spaced(previous: Node | undefined, node: Node): boolean {
  if (!previous) return false;
  const token = first(node);
  const before = isGroup(previous) ? previous.close : previous;
  if (token.kind === "comma" || token.kind === "semi") return false;
  if (token.kind === "close") return false;
  if (before.kind === "open") return false;
  if (before.kind === "comma" || before.kind === "semi") return true;
  if (before.kind === "comment") return true;
  // A call or index keeps its bracket on the callee: `foo(`, `list[`.
  if (token.kind === "open" && token.text !== "{" && !token.space) return false;
  return token.space;
}

function flat(nodes: Node[]): string {
  let text = "";
  nodes.forEach((node, index) => {
    if (spaced(nodes[index - 1], node)) text += " ";
    text += isGroup(node)
      ? node.open.text + flat(node.items) + node.close.text
      : node.text;
  });
  return text;
}

/** Split a comma list at its top-level commas, ignoring commas inside generics. */
function splitCommas(nodes: Node[]): Node[][] {
  const items: Node[][] = [[]];
  let angle = 0;
  for (const node of nodes) {
    if (!isGroup(node) && node.kind === "atom") {
      const text = node.text;
      for (let k = 0; k < text.length; k++) {
        if (text[k] === "<" && /\w/.test(text[k - 1] ?? "") && /[A-Za-z_]/.test(text[k + 1] ?? ""))
          angle++;
        else if (text[k] === ">" && angle > 0 && text[k - 1] !== "=" && text[k + 1] !== "=")
          angle--;
      }
    }
    if (!isGroup(node) && node.kind === "comma" && angle === 0) items.push([]);
    else items.at(-1)!.push(node);
  }
  return items.filter((item) => item.length);
}

/** Split a block's contents into statements. */
function splitStatements(nodes: Node[]): Node[][] {
  const statements: Node[][] = [];
  let current: Node[] = [];
  const end = () => {
    if (current.length) statements.push(current);
    current = [];
  };
  nodes.forEach((node, index) => {
    const next = nodes[index + 1];
    if (!isGroup(node) && node.kind === "comment") {
      end();
      statements.push([node]);
      return;
    }
    current.push(node);
    const token = isGroup(node) ? undefined : node;
    if (token?.kind === "semi") return end();
    // `@override` and other annotations sit on their own line.
    if (
      current.length === 1 &&
      token?.kind === "atom" &&
      /^@\w+$/.test(token.text) &&
      !(isGroup(next) && next.open.text === "(" && !next.open.space)
    )
      return end();
    // `case x:` / `default:` labels end their line.
    const leading = first(current[0]);
    if (
      token?.kind === "atom" &&
      leading.kind === "atom" &&
      /^(case|default)/.test(leading.text) &&
      token.text.endsWith(":") &&
      // `case x: {` keeps its brace on the label's line.
      !(isGroup(next) && isBlock(next))
    )
      return end();
    // A body ends its statement unless the expression continues after it.
    if (isGroup(node) && isBlock(node)) {
      const after = next && first(next);
      const continues =
        !!after &&
        (after.kind === "close" ||
          after.kind === "comma" ||
          after.kind === "semi" ||
          (after.kind === "atom" &&
            /^(\.|else\b|catch\b|finally\b|on\b|while\b|\)|\?\?)/.test(after.text)));
      if (!continues) end();
    }
  });
  end();
  return statements;
}

/**
 * Write one statement. When it doesn't fit and its groups can't absorb the
 * length, break after a top-level `=>` or `=` and continue four spaces in, as
 * dart format does: `createState() =>` then `_XState();` on the next line.
 */
/**
 * A conditional that doesn't fit goes over three lines, dart format style:
 * the condition, then `? then` and `: else` indented beneath it.
 */
function writeConditional(out: Writer, nodes: Node[], depth: number): boolean {
  const atom = (text: string) =>
    nodes.findIndex(
      (node) => !isGroup(node) && node.kind === "atom" && node.text === text,
    );
  const question = atom("?"),
    colon = atom(":");
  if (question <= 0 || colon <= question + 1 || colon >= nodes.length - 1)
    return false;
  const continuation = "\n" + INDENT.repeat(depth + 2);
  writeSequence(out, nodes.slice(0, question), depth);
  out.raw(continuation);
  writeSequence(out, nodes.slice(question, colon), depth + 2);
  out.raw(continuation);
  writeSequence(out, nodes.slice(colon), depth + 2);
  return true;
}

function writeStatement(out: Writer, statement: Node[], depth: number) {
  // Measure up to a body's `{` — the body itself always goes on its own lines.
  const body = statement.findIndex((node) => isGroup(node) && isBlock(node));
  const line = body < 0 ? statement : statement.slice(0, body + 1);
  if (out.column + flat(line).length - (body < 0 ? 0 : flat([statement[body]]).length - 1) > WIDTH) {
    // A long class header continues at `extends`; its body keeps the class's
    // indentation, as in `class _XState\n    extends State<X> {`.
    const clause = statement.findIndex(
      (node, index) =>
        index > 0 &&
        !isGroup(node) &&
        node.kind === "atom" &&
        /^(extends|implements|with)$/.test(node.text),
    );
    if (clause > 0 && first(statement[0]).text === "class") {
      writeSequence(out, statement.slice(0, clause), depth);
      out.raw("\n" + INDENT.repeat(depth + 2));
      writeSequence(out, statement.slice(clause), depth);
      return;
    }
    if (writeConditional(out, statement, depth)) return;
    // Prefer breaking inside the last bracket group when everything up to its
    // opening bracket fits — `final x = <T>{` then entries — as dart format
    // does, rather than moving the whole right-hand side to the next line.
    let last = -1;
    statement.forEach((node, index) => {
      if (isGroup(node) && node.items.length) last = index;
    });
    if (last >= 0) {
      const group = statement[last] as Group;
      const opening =
        flat([...statement.slice(0, last), group.open]).length;
      const breakable =
        isBlock(group) ||
        flat([group]).length > 24 ||
        group.items.some(isGroup);
      if (breakable && out.column + opening <= WIDTH) {
        writeSequence(out, statement, depth);
        return;
      }
    }
    const at = ["=>", "="]
      .map((arrow) =>
        statement.findIndex(
          (node) => !isGroup(node) && node.kind === "atom" && node.text === arrow,
        ),
      )
      .find((index) => index > 0 && index < statement.length - 1);
    if (at !== undefined) {
      const head = statement.slice(0, at + 1),
        rest = statement.slice(at + 1);
      // Only worth it when the head itself fits on the line.
      if (out.column + flat(head).length <= WIDTH) {
        writeSequence(out, head, depth);
        out.raw("\n" + INDENT.repeat(depth + 2));
        writeSequence(out, rest, depth + 2);
        return;
      }
    }
  }
  writeSequence(out, statement, depth);
}

class Writer {
  text = "";
  get column() {
    return this.text.length - (this.text.lastIndexOf("\n") + 1);
  }
  token(token: Token) {
    token.out = this.text.length;
    this.text += token.text;
  }
  raw(text: string) {
    this.text += text;
  }
}

/**
 * `reserve` is how many characters will follow the sequence on its last line
 * (the trailing comma of a list item), so a group isn't judged to fit when it
 * only fits without them.
 */
function writeSequence(out: Writer, nodes: Node[], depth: number, reserve = 0) {
  for (let index = 0; index < nodes.length; index++) {
    const node = nodes[index],
      previous = nodes[index - 1];
    // `for (...)` / `if (...)` inside a collection: when the element doesn't
    // fit after the header, it moves to the next line, indented.
    if (
      isGroup(previous) &&
      isHeader(nodes[index - 2]) &&
      !(isGroup(node) && isBlock(node)) &&
      out.column + 1 + flat(nodes.slice(index)).length + reserve > WIDTH
    ) {
      out.raw("\n" + INDENT.repeat(depth + 1));
      writeSequence(out, nodes.slice(index), depth + 1, reserve);
      return;
    }
    writeNode(out, nodes, index, depth, reserve);
  }
}

function writeNode(
  out: Writer,
  nodes: Node[],
  index: number,
  depth: number,
  reserve: number,
) {
  const node = nodes[index],
    previous = nodes[index - 1];
  if (previous && !isGroup(previous) && previous.kind === "comment")
    out.raw("\n" + INDENT.repeat(depth));
  else if (spaced(previous, node)) out.raw(" ");
  if (!isGroup(node)) return out.token(node);
  // Plain tokens that follow this group on the same line: `;`, `.x`, `)`.
  let next = index + 1;
  while (next < nodes.length && !isGroup(nodes[next])) next++;
  const after =
    flat(nodes.slice(index, next)).length -
    flat([node]).length +
    (next === nodes.length ? reserve : 0);
  writeGroup(out, node, depth, isHeader(previous), after, isCall(previous, node));
}

/** Write a group on one line, nested groups included. */
function writeFlatGroup(out: Writer, group: Group) {
  out.token(group.open);
  group.items.forEach((node, index) => {
    if (spaced(group.items[index - 1], node)) out.raw(" ");
    if (isGroup(node)) writeFlatGroup(out, node);
    else out.token(node);
  });
  out.token(group.close);
}

/**
 * Is this `(` an argument or parameter list — straight after a callee, as in
 * `foo(`, `of<T>(`, `bar()(` — rather than a grouping parenthesis like
 * `...(() {})()` or `child: (cond ? a : b)`? Only lists may take a trailing
 * comma: inside grouping parens one turns the expression into a record.
 */
function isCall(previous: Node | undefined, group: Group): boolean {
  if (group.open.text !== "(") return true;
  if (!previous || group.open.space) return false;
  if (isGroup(previous)) return true;
  if (previous.kind === "close") return true;
  if (previous.kind !== "atom") return false;
  const text = previous.text;
  // A callee ends in an identifier, or in the `>` of type arguments
  // (`of<T>(`) — never an operator like `=>`, `>=` or `??`.
  const callee =
    /[\w$]$/.test(text) || (/[\w$>]>$/.test(text) && !/[=-]>$/.test(text));
  return (
    callee &&
    !/^(return|await|yield|throw|in|is|as|case|else|new|const|final|var)$/.test(text)
  );
}

function writeGroup(
  out: Writer,
  group: Group,
  depth: number,
  header: boolean,
  reserve = 0,
  call = true,
) {
  const block = isBlock(group);
  const forced = block || hasComment(group.items);
  const length = flat([group]).length;
  if (
    !group.items.length ||
    header ||
    (!forced && out.column + length + reserve <= WIDTH) ||
    // Breaking a short leaf like `(context)` gains nothing.
    (!forced && length <= 24 && !group.items.some(isGroup))
  )
    return writeFlatGroup(out, group);
  // A grouping parenthesis never takes a trailing comma (that would make it a
  // record). Its expression goes on its own line if it fits there, otherwise
  // the parenthesis hugs it and the expression breaks inside.
  if (!call && !block) {
    out.token(group.open);
    const inner = INDENT.repeat(depth + 1);
    if (inner.length + flat(group.items).length <= WIDTH) {
      out.raw("\n" + inner);
      writeSequence(out, group.items, depth + 1);
      out.raw("\n" + INDENT.repeat(depth));
    } else if (!writeConditional(out, group.items, depth))
      writeSequence(out, group.items, depth, reserve + 1);
    out.token(group.close);
    return;
  }
  const inner = INDENT.repeat(depth + 1);
  out.token(group.open);
  if (block) {
    const statements = splitStatements(group.items);
    statements.forEach((statement, index) => {
      const lead = first(statement[0]);
      // Blank line before an annotated member, as dart format leaves it.
      if (index > 0 && lead.kind === "atom" && lead.text.startsWith("@"))
        out.raw("\n");
      out.raw("\n" + inner);
      writeStatement(out, statement, depth + 1);
    });
  } else {
    const items = splitCommas(group.items);
    // A lone bracket group "hugs" its parent, as dart format writes named
    // parameters: `X({` … `});` — never `({ … },)`, which Dart rejects.
    if (
      items.length === 1 &&
      items[0].length === 1 &&
      isGroup(items[0][0]) &&
      group.items.every((node) => isGroup(node) || node.kind !== "comma")
    ) {
      const only = items[0][0] as Group;
      // Nothing precedes it inside the parent, so a `(` here is a grouping
      // paren (`f((a ? b : c))`) and must not become a list.
      writeGroup(out, only, depth, false, reserve + 1, isCall(undefined, only));
      out.token(group.close);
      return;
    }
    for (const item of items) {
      out.raw("\n" + inner);
      if (
        !(
          out.column + flat(item).length > WIDTH &&
          writeConditional(out, item, depth + 1)
        )
      )
        writeSequence(out, item, depth + 1, 1);
      const last = item.at(-1)!;
      if (!(!isGroup(last) && last.kind === "comment")) out.raw(",");
    }
  }
  out.raw("\n" + INDENT.repeat(depth));
  out.token(group.close);
}

function topLevel(out: Writer, nodes: Node[]) {
  const statements = splitStatements(nodes);
  const isDirective = (statement: Node[]) => {
    const lead = first(statement[0]);
    return lead.kind === "atom" && /^(import|export|part|library)$/.test(lead.text);
  };
  statements.forEach((statement, index) => {
    if (index > 0) {
      const previous = statements[index - 1];
      const comment = (s: Node[]) => first(s[0]).kind === "comment";
      const keepTogether =
        (isDirective(previous) && isDirective(statement)) ||
        (comment(previous) && !isDirective(statement) && index > 1) ||
        (comment(previous) && isDirective(statement));
      out.raw(keepTogether ? "\n" : "\n\n");
    }
    writeStatement(out, statement, 0);
  });
  out.raw("\n");
}

export interface FormatMapping {
  generatedFrom: number;
  generatedTo: number;
}

/**
 * Format generated Dart. Each mapping's `generatedFrom`/`generatedTo` is moved
 * to the same code in the formatted output.
 */
export function formatDart<M extends FormatMapping>(
  source: string,
  mappings: M[] = [],
): { source: string; mappings: M[] } {
  const tokens = tokenize(source);
  const out = new Writer();
  topLevel(out, parse(tokens));
  const startAt = (offset: number) =>
    tokens.find((token) => token.start >= offset)?.out ?? out.text.length;
  const endAt = (offset: number) => {
    let found: Token | undefined;
    for (const token of tokens) {
      if (token.end > offset) break;
      found = token;
    }
    return found?.out === undefined ? 0 : found.out + found.text.length;
  };
  return {
    source: out.text,
    mappings: mappings.map((mapping) => ({
      ...mapping,
      generatedFrom: startAt(mapping.generatedFrom),
      generatedTo: endAt(mapping.generatedTo),
    })),
  };
}
