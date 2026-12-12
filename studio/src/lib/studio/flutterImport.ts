/**
 * Flutter → Duet: a Flutter app, as Claude writes one, turned into a Duet
 * project (pages.json, pages/<id>.duet, components/<Name>.duet).
 *
 * Big requests are cheaper this way: Claude writes the Flutter it already
 * knows, in one go, without looking Duet up, and this converts the whole app.
 * Nothing is lost quietly. Every construct either converts exactly, converts
 * with a stated approximation ("approximated"), or is refused with its file,
 * line and what to write instead ("refused"). The notes come back in one
 * batch so Claude fixes them in one pass.
 *
 * It reads the subset of Dart a Flutter UI is written in: classes extending
 * StatelessWidget, StatefulWidget and State, their fields, constructors,
 * build methods and helper methods, widget trees with collection if/for, and
 * the actions a callback runs (setState, navigation, a snack bar). Routes come
 * from GoRoute(path:, builder:), MaterialApp(home:, routes:), or, without
 * either, classes named …Page or …Screen.
 */
import { formatSource } from "./formatter";
import { bindingFields } from "./dataBindings";
import { CLIENT_RESOURCES, declaredResourceType, TENANT_RESOURCES, type TenantResource } from "./pageData";
import { FONT_FAMILY, type StudioConfig } from "./projectConfig";
import { ICON_CATALOG } from "./iconCatalog";
import { MATERIAL_ICONS } from "./materialIcons";
import { argbColor, DUET_OF_M3, M3_ROLES, materialColor, rgbColor, SCHEME_VARIANTS, ThemeTokens, type FlutterColor, type M3Role, type SizeGroup, type ThemeChanges } from "./flutterTheme";
import { constructors, functions } from "./registry";

export interface ImportFile {
  path: string;
  content: string;
}

export type ImportSeverity = "refused" | "approximated";

export interface ImportNote {
  path: string;
  line: number;
  column: number;
  severity: ImportSeverity;
  message: string;
}

export interface FlutterImport {
  /** The Duet project: pages.json, pages/<id>.duet, components/<Name>.duet. */
  files: ImportFile[];
  notes: ImportNote[];
  /** Nothing was refused: the files say everything the Flutter did. */
  ok: boolean;
  /** What the app's values add to the project's theme (config.json): its own tokens, ThemeData's colours. */
  theme?: ThemeChanges;
}

export interface ImportOptions {
  /** The project's theme now: values it has tokens for use them. */
  config?: StudioConfig;
}

// --- lexer ---------------------------------------------------------------------

type StringPart = string | { source: string; offset: number };

interface Token {
  kind: "name" | "number" | "string" | "symbol" | "end";
  text: string;
  from: number;
  to: number;
  parts?: StringPart[];
}

class DartSyntaxError extends Error {
  constructor(
    message: string,
    readonly from: number,
  ) {
    super(message);
  }
}

const SYMBOLS = [
  "...?", "...", "??=", "~/=", ">>>", "=>", "==", "!=", "<=", ">=", "&&", "||", "??", "?.", "..",
  "++", "--", "+=", "-=", "*=", "/=", "%=", "~/", "<<", ">>",
];

function lex(source: string, offset = 0): Token[] {
  const tokens: Token[] = [];
  let p = 0;
  while (p < source.length) {
    const start = p;
    const c = source[p];
    if (/\s/.test(c)) {
      p++;
      continue;
    }
    if (source.startsWith("//", p)) {
      while (p < source.length && source[p] !== "\n") p++;
      continue;
    }
    if (source.startsWith("/*", p)) {
      let depth = 0;
      while (p < source.length) {
        if (source.startsWith("/*", p)) {
          depth++;
          p += 2;
        } else if (source.startsWith("*/", p)) {
          depth--;
          p += 2;
          if (!depth) break;
        } else p++;
      }
      continue;
    }
    const raw = (c === "r" || c === "R") && (source[p + 1] === "'" || source[p + 1] === '"');
    if (c === "'" || c === '"' || raw) {
      if (raw) p++;
      const quote = source.startsWith(source[p].repeat(3), p) ? source[p].repeat(3) : source[p];
      p += quote.length;
      const parts: StringPart[] = [];
      let text = "";
      let closed = false;
      while (p < source.length) {
        if (source.startsWith(quote, p)) {
          p += quote.length;
          closed = true;
          break;
        }
        const q = source[p];
        if (quote.length === 1 && q === "\n") break;
        if (q === "\\" && !raw) {
          const e = source[p + 1];
          const escapes: Record<string, string> = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", v: "\v", "0": "\0" };
          if (e === "u") {
            const braced = /^\{([0-9a-fA-F]+)\}/.exec(source.slice(p + 2));
            const plain = /^[0-9a-fA-F]{4}/.exec(source.slice(p + 2));
            if (braced) {
              text += String.fromCodePoint(parseInt(braced[1], 16));
              p += 2 + braced[0].length;
            } else if (plain) {
              text += String.fromCharCode(parseInt(plain[0], 16));
              p += 6;
            } else p += 2;
            continue;
          }
          text += escapes[e] ?? e;
          p += 2;
          continue;
        }
        if (q === "$" && !raw) {
          if (source[p + 1] === "{") {
            let depth = 1;
            let e = p + 2;
            while (e < source.length && depth) {
              if (source[e] === "{") depth++;
              else if (source[e] === "}") depth--;
              else if (source[e] === "'" || source[e] === '"') {
                const inner = source[e];
                e++;
                while (e < source.length && source[e] !== inner) e += source[e] === "\\" ? 2 : 1;
              }
              e++;
            }
            if (text) parts.push(text);
            text = "";
            parts.push({ source: source.slice(p + 2, e - 1), offset: offset + p + 2 });
            p = e;
            continue;
          }
          const name = /^[A-Za-z_][A-Za-z0-9_]*/.exec(source.slice(p + 1));
          if (name) {
            if (text) parts.push(text);
            text = "";
            parts.push({ source: name[0], offset: offset + p + 1 });
            p += 1 + name[0].length;
            continue;
          }
        }
        text += q;
        p++;
      }
      if (!closed) throw new DartSyntaxError("Unclosed string.", offset + start);
      if (text || !parts.length) parts.push(text);
      // Adjacent strings are one: 'a' 'b'.
      const last = tokens[tokens.length - 1];
      if (last?.kind === "string") {
        last.parts = [...last.parts!, ...parts];
        last.to = offset + p;
      } else tokens.push({ kind: "string", text: source.slice(start, p), from: offset + start, to: offset + p, parts });
      continue;
    }
    if (/[A-Za-z_$]/.test(c)) {
      p++;
      while (p < source.length && /[A-Za-z0-9_$]/.test(source[p])) p++;
      tokens.push({ kind: "name", text: source.slice(start, p), from: offset + start, to: offset + p });
      continue;
    }
    if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(source[p + 1] ?? ""))) {
      if (source.startsWith("0x", p) || source.startsWith("0X", p)) {
        p += 2;
        while (/[0-9a-fA-F_]/.test(source[p] ?? "")) p++;
      } else {
        while (/[0-9_]/.test(source[p] ?? "")) p++;
        if (source[p] === "." && /[0-9]/.test(source[p + 1] ?? "")) {
          p++;
          while (/[0-9_]/.test(source[p] ?? "")) p++;
        }
        if (/[eE]/.test(source[p] ?? "") && /[-+0-9]/.test(source[p + 1] ?? "")) {
          p += 2;
          while (/[0-9]/.test(source[p] ?? "")) p++;
        }
      }
      tokens.push({ kind: "number", text: source.slice(start, p).replace(/_/g, ""), from: offset + start, to: offset + p });
      continue;
    }
    const symbol = SYMBOLS.find((s) => source.startsWith(s, p)) ?? c;
    if (!"(){}[],;:.?+-*/%!<>=&|^~@#".includes(symbol[0])) throw new DartSyntaxError(`Unexpected character "${c}".`, offset + start);
    p += symbol.length;
    tokens.push({ kind: "symbol", text: symbol, from: offset + start, to: offset + p });
  }
  tokens.push({ kind: "end", text: "", from: offset + p, to: offset + p });
  return tokens;
}

// --- syntax tree -----------------------------------------------------------------

type Span = { from: number; to: number };

type D = Span &
  (
    | { k: "num"; raw: string }
    | { k: "str"; parts: (string | D)[] }
    | { k: "bool"; value: boolean }
    | { k: "null" }
    | { k: "id"; name: string }
    | { k: "member"; target: D; name: string }
    | { k: "call"; callee: D; pos: D[]; named: [string, D][] }
    | { k: "index"; target: D; index: D }
    | { k: "unary"; op: string; child: D; postfix?: true }
    | { k: "bin"; op: string; l: D; r: D }
    | { k: "assign"; op: string; target: D; value: D }
    | { k: "cond"; c: D; y: D; n: D }
    | { k: "paren"; child: D }
    | { k: "list"; items: El[] }
    | { k: "map"; entries: [D, D][] }
    | { k: "fn"; params: string[]; body: D | Stmt[] }
    | { k: "notnull"; child: D }
    | { k: "unsupported"; what: string }
    /** target..name = value…: only a span's TapGestureRecognizer()..onTap = … is read. */
    | { k: "cascade"; target: D; sets: [string, D][] }
  );

type El =
  | D
  | (Span & { k: "if"; c: D; then: El; else?: El })
  | (Span & { k: "for"; name: string; items: D; body: El; count?: { start: D; cond: D; step: string } })
  | (Span & { k: "spread"; child: D });

type Stmt = Span &
  (
    | { s: "return"; e?: D }
    | { s: "expr"; e: D }
    | { s: "var"; name: string; init?: D }
    | { s: "if"; c: D; then: Stmt[]; else?: Stmt[] }
    /** A counting for loop keeps its parts: only a painter runs one. */
    | { s: "unsupported"; what: string; loop?: { init?: Stmt; c?: D; step: D[]; body: Stmt[] } }
  );

interface Param {
  name: string;
  /** this.name or super.name. */
  field: boolean;
  type?: string;
  init?: D;
}

interface Member {
  kind: "field" | "method" | "getter" | "constructor";
  name: string;
  type?: string;
  init?: D;
  params: Param[];
  body?: D | Stmt[];
  final: boolean;
  isStatic: boolean;
  from: number;
}

interface ClassDecl {
  name: string;
  extendsName?: string;
  /** State<Foo>: Foo. */
  stateOf?: string;
  members: Member[];
  from: number;
  file: SourceFile;
}

interface SourceFile {
  path: string;
  source: string;
  tokens: Token[];
}

// --- parser ----------------------------------------------------------------------

class Parser {
  p = 0;
  constructor(readonly t: Token[]) {}

  get tok(): Token {
    return this.t[this.p];
  }
  /** Not at the end. */
  more(): boolean {
    return this.t[this.p].kind !== "end";
  }
  peek(n = 1): Token {
    return this.t[Math.min(this.p + n, this.t.length - 1)];
  }
  is(text: string, n = 0): boolean {
    const token = this.peek(n);
    return token.kind !== "string" && token.text === text;
  }
  eat(text: string): boolean {
    if (this.is(text)) {
      this.p++;
      return true;
    }
    return false;
  }
  expect(text: string): Token {
    if (!this.is(text)) throw new DartSyntaxError(`Expected "${text}", found "${this.tok.text || "the end"}".`, this.tok.from);
    return this.t[this.p++];
  }
  name(): string {
    if (this.tok.kind !== "name") throw new DartSyntaxError(`Expected a name, found "${this.tok.text || "the end"}".`, this.tok.from);
    return this.t[this.p++].text;
  }
  /** Past the bracket that closes the one at p. */
  skipBalanced() {
    const open = this.tok.text;
    const close = ({ "(": ")", "[": "]", "{": "}", "<": ">" } as Record<string, string>)[open];
    let depth = 0;
    while (this.more()) {
      if (this.tok.kind === "symbol") {
        if (this.tok.text === open) depth++;
        else if (this.tok.text === close) depth--;
        else if (open === "<" && this.tok.text === ">>") depth -= 2;
      }
      this.p++;
      if (depth <= 0) return;
    }
  }

  // Types: Foo, Foo?, List<Foo>, Map<String, int>, void Function(String)?, prefix.Foo.
  type(): string {
    const start = this.p;
    if (this.tok.kind !== "name") throw new DartSyntaxError("Expected a type.", this.tok.from);
    this.p++;
    while (this.is(".") && this.peek().kind === "name") this.p += 2;
    if (this.is("<")) this.skipBalanced();
    if (this.is("Function") ) {
      this.p++;
      if (this.is("(")) this.skipBalanced();
    } else if (this.t[start].text === "Function" && this.is("(")) this.skipBalanced();
    this.eat("?");
    return this.t
      .slice(start, this.p)
      .map((token) => token.text)
      .join("")
      .replace(/,/g, ", ");
  }

  /** Whether a type then a name starts at p (as a declaration does). */
  typeThenName(): boolean {
    const save = this.p;
    try {
      this.type();
      return this.tok.kind === "name";
    } catch {
      return false;
    } finally {
      this.p = save;
    }
  }

  // --- top level

  file(file: SourceFile): ClassDecl[] {
    const classes: ClassDecl[] = [];
    while (this.more()) {
      if (this.is("@")) {
        this.annotation();
        continue;
      }
      if (["import", "export", "part", "library"].includes(this.tok.text) && this.tok.kind === "name") {
        while (!this.is(";") && this.more()) this.p++;
        this.eat(";");
        continue;
      }
      let q = 0;
      while (["abstract", "base", "final", "sealed", "interface", "mixin"].includes(this.peek(q).text) && this.peek(q + 1).text !== "=") q++;
      if (this.peek(q).text === "class" && this.peek(q).kind === "name") {
        this.p += q;
        classes.push(this.classDecl(file));
        continue;
      }
      // Anything else at the top level (functions, variables, enums,
      // extensions) is skipped here; routes are found by scanning for them.
      this.skipDeclaration();
    }
    return classes;
  }

  annotation() {
    this.expect("@");
    this.name();
    while (this.eat(".")) this.name();
    if (this.is("(")) this.skipBalanced();
  }

  skipDeclaration() {
    while (this.more()) {
      if (this.is(";")) {
        this.p++;
        return;
      }
      if (this.is("{")) {
        this.skipBalanced();
        // A function body, or an enum/extension/class body: done. A map
        // literal initialiser is followed by ";", which the loop then eats.
        if (!this.is(";") && !this.is(",") && !this.is(".")) return;
        continue;
      }
      if (this.is("(") || this.is("[")) {
        this.skipBalanced();
        continue;
      }
      this.p++;
    }
  }

  classDecl(file: SourceFile): ClassDecl {
    const from = this.tok.from;
    this.expect("class");
    const name = this.name();
    if (this.is("<")) this.skipBalanced();
    let extendsName: string | undefined;
    let stateOf: string | undefined;
    if (this.eat("extends")) {
      extendsName = this.name();
      if (this.is("<")) {
        this.p++;
        stateOf = this.tok.kind === "name" ? this.tok.text : undefined;
        this.p--;
        this.skipBalanced();
      }
    }
    while (!this.is("{") && this.more()) this.p++;
    this.expect("{");
    const members: Member[] = [];
    while (!this.is("}") && this.more()) {
      const member = this.member(name);
      if (member) members.push(member);
    }
    this.expect("}");
    return { name, extendsName, stateOf, members, from, file };
  }

  member(className: string): Member | undefined {
    while (this.is("@")) this.annotation();
    const from = this.tok.from;
    let isStatic = false;
    let final = false;
    for (;;) {
      const word = this.tok.text;
      if (this.tok.kind !== "name") break;
      if (word === "static") isStatic = true;
      else if (word === "final" || word === "const") final = true;
      else if (!["late", "var", "external", "covariant", "factory"].includes(word)) break;
      // "const Foo(...)" is a constructor; "final" before a name is a field.
      if (word === "const" && this.peek().text === className) {
        this.p++;
        break;
      }
      if (word === "factory") {
        this.p++;
        this.skipMember();
        return undefined;
      }
      this.p++;
    }
    if (this.is(";")) {
      this.p++;
      return undefined;
    }
    // A constructor: Name(...) or Name.named(...).
    if (this.tok.text === className && (this.is("(", 1) || (this.is(".", 1) && this.is("(", 3)))) {
      this.p++;
      if (this.eat(".")) this.name();
      const params = this.params();
      if (this.eat(":")) while (!this.is("{") && !this.is(";") && this.more()) this.is("(") ? this.skipBalanced() : this.p++;
      if (this.is("{")) this.skipBalanced();
      else this.eat(";");
      return { kind: "constructor", name: className, params, final, isStatic, from };
    }
    let type: string | undefined;
    if (this.typeThenName() && !(this.tok.text === "get" && this.peek().kind === "name" && this.peek(2).text !== "=")) type = this.type();
    if (this.tok.text === "get" && this.peek().kind === "name") {
      this.p++;
      const name = this.name();
      const body = this.functionBody();
      return { kind: "getter", name, type, params: [], body, final, isStatic, from };
    }
    if (this.tok.text === "operator") {
      this.skipMember();
      return undefined;
    }
    const name = this.name();
    if (this.is("(") || this.is("<")) {
      if (this.is("<")) this.skipBalanced();
      const params = this.params();
      const body = this.functionBody();
      return { kind: "method", name, type, params, body, final, isStatic, from };
    }
    let init: D | undefined;
    if (this.eat("=")) init = this.expr();
    // int a = 1, b = 2;: only the first is kept, the rest are fields too.
    const member: Member = { kind: "field", name, type, init, params: [], final, isStatic, from };
    while (this.eat(",")) {
      this.name();
      if (this.eat("=")) this.expr();
    }
    this.expect(";");
    return member;
  }

  skipMember() {
    while (this.more()) {
      if (this.is(";")) {
        this.p++;
        return;
      }
      if (this.is("{")) {
        this.skipBalanced();
        return;
      }
      if (this.is("(") || this.is("[")) {
        this.skipBalanced();
        continue;
      }
      this.p++;
    }
  }

  params(): Param[] {
    const params: Param[] = [];
    this.expect("(");
    const one = () => {
      while (this.is("@")) this.annotation();
      while (["required", "covariant", "final", "const", "var"].includes(this.tok.text) && this.peek().kind === "name") this.p++;
      let field = false;
      let type: string | undefined;
      if ((this.tok.text === "this" || this.tok.text === "super") && this.is(".", 1)) {
        this.p += 2;
        field = true;
      } else if (this.typeThenName()) type = this.type();
      const name = this.name();
      // A function-typed parameter: void onTap().
      if (this.is("(")) this.skipBalanced();
      let init: D | undefined;
      if (this.eat("=") || this.eat(":")) init = this.expr();
      params.push({ name, field, type, init });
    };
    while (!this.is(")") && this.more()) {
      if (this.eat("{") || this.eat("[")) {
        while (!this.is("}") && !this.is("]") && this.more()) {
          one();
          if (!this.eat(",")) break;
        }
        if (!this.eat("}")) this.expect("]");
      } else one();
      if (!this.eat(",")) break;
    }
    this.expect(")");
    return params;
  }

  /** A literal's "=> e" ends at e; a member's has a ";". */
  functionBody(literal = false): D | Stmt[] | undefined {
    while (this.tok.kind === "name" && ["async", "sync", "async*", "sync*"].includes(this.tok.text)) this.p++;
    this.eat("*");
    if (this.eat("=>")) {
      const e = this.expr();
      if (!literal) this.expect(";");
      return e;
    }
    if (this.is("{")) return this.block();
    this.expect(";");
    return undefined;
  }

  // --- statements

  block(): Stmt[] {
    this.expect("{");
    const body: Stmt[] = [];
    while (!this.is("}") && this.more()) body.push(this.statement());
    this.expect("}");
    return body;
  }

  statement(): Stmt {
    const from = this.tok.from;
    const word = this.tok.kind === "name" ? this.tok.text : "";
    if (this.is("{")) {
      const inner = this.block();
      return { s: "if", c: { k: "bool", value: true, from, to: from }, then: inner, from, to: this.t[this.p - 1].to };
    }
    if (word === "return") {
      this.p++;
      const e = this.is(";") ? undefined : this.expr();
      this.expect(";");
      return { s: "return", e, from, to: this.t[this.p - 1].to };
    }
    if (word === "if") {
      this.p++;
      this.expect("(");
      const c = this.expr();
      this.expect(")");
      const then = this.is("{") ? this.block() : [this.statement()];
      let otherwise: Stmt[] | undefined;
      if (this.eat("else")) otherwise = this.is("{") ? this.block() : [this.statement()];
      return { s: "if", c, then, else: otherwise, from, to: this.t[this.p - 1].to };
    }
    if (word === "for") {
      const save = this.p;
      try {
        this.p++;
        this.expect("(");
        const init = this.is(";") ? (this.p++, undefined) : this.statement();
        const c = this.is(";") ? undefined : this.expr();
        this.expect(";");
        const step: D[] = [];
        while (!this.is(")") && this.more()) {
          step.push(this.expr());
          if (!this.eat(",")) break;
        }
        this.expect(")");
        const body = this.is("{") ? this.block() : [this.statement()];
        return { s: "unsupported", what: "a for statement", loop: { init, c, step, body }, from, to: this.t[this.p - 1].to };
      } catch (error) {
        if (!(error instanceof DartSyntaxError)) throw error;
        this.p = save;
      }
    }
    if (["for", "while", "do", "switch", "try", "throw", "break", "continue", "yield", "assert"].includes(word)) {
      this.p++;
      while (!this.is(";") && !this.is("{") && this.more()) this.is("(") ? this.skipBalanced() : this.p++;
      if (this.is("{")) this.skipBalanced();
      else this.eat(";");
      // try { } catch (e) { } finally { }, do { } while (...);
      while (["catch", "finally", "on", "else", "while"].includes(this.tok.text)) {
        while (!this.is("{") && !this.is(";") && this.more()) this.is("(") ? this.skipBalanced() : this.p++;
        if (this.is("{")) this.skipBalanced();
        else this.eat(";");
      }
      return { s: "unsupported", what: `a ${word} statement`, from, to: this.t[this.p - 1].to };
    }
    if (["final", "var", "const", "late"].includes(word) || (this.typeThenName() && (this.is("=", this.declarationLength()) || this.is(";", this.declarationLength())))) {
      while (["final", "var", "const", "late"].includes(this.tok.text)) this.p++;
      if (this.typeThenName()) this.type();
      const name = this.name();
      const init = this.eat("=") ? this.expr() : undefined;
      this.expect(";");
      return { s: "var", name, init, from, to: this.t[this.p - 1].to };
    }
    const e = this.expr();
    this.expect(";");
    return { s: "expr", e, from, to: this.t[this.p - 1].to };
  }

  /** How many tokens a type then a name take, from p. */
  declarationLength(): number {
    const save = this.p;
    this.type();
    this.p++;
    const length = this.p - save;
    this.p = save;
    return length;
  }

  // --- expressions

  expr(): D {
    const from = this.tok.from;
    const left = this.conditional();
    const op = this.tok.text;
    if (this.tok.kind === "symbol" && ["=", "+=", "-=", "*=", "/=", "%=", "??=", "~/="].includes(op)) {
      this.p++;
      const value = this.expr();
      return { k: "assign", op, target: left, value, from, to: value.to };
    }
    // TapGestureRecognizer()..onTap = …: the fields it sets.
    if (this.is("..") && this.tok.kind === "symbol") {
      const start = this.p;
      const sets: [string, D][] = [];
      while (this.is("..") && this.t[this.p + 1]?.kind === "name" && (this.is("=", 2) || this.is("(", 2))) {
        this.p++;
        const at = this.tok;
        this.p++;
        if (this.eat("=")) sets.push([at.text, this.conditional()]);
        else {
          // Path()..moveTo(0, 0)..lineTo(…): a call, named name().
          const { pos, named } = this.args();
          sets.push([at.text + "()", { k: "call", callee: { k: "id", name: at.text, from: at.from, to: at.to }, pos, named, from: at.from, to: this.t[this.p - 1].to }]);
        }
      }
      if (sets.length && !this.is("..") && !this.is("?..")) return { k: "cascade", target: left, sets, from, to: this.t[this.p - 1].to };
      this.p = start;
    }
    if (this.is("..") || this.is("?..")) {
      while (!this.is(")") && !this.is(";") && !this.is(",") && !this.is("]") && !this.is("}") && this.more())
        this.is("(") || this.is("[") || this.is("{") ? this.skipBalanced() : this.p++;
      return { k: "unsupported", what: "a cascade (..)", from, to: this.t[this.p - 1].to };
    }
    return left;
  }

  conditional(): D {
    const c = this.binary(0);
    if (this.eat("?")) {
      const y = this.expr();
      this.expect(":");
      const n = this.expr();
      return { k: "cond", c, y, n, from: c.from, to: n.to };
    }
    return c;
  }

  static levels = [["??"], ["||"], ["&&"], ["==", "!="], ["<", ">", "<=", ">=", "is", "as"], ["&"], ["+", "-"], ["*", "/", "%", "~/"]];

  binary(level: number): D {
    if (level >= Parser.levels.length) return this.unary();
    let left = this.binary(level + 1);
    for (;;) {
      const op = this.tok.text;
      if (!Parser.levels[level].includes(op) || this.tok.kind === "string") return left;
      this.p++;
      if (op === "is" || op === "as") {
        this.eat("!");
        this.type();
        left = op === "as" ? left : { k: "unsupported", what: "an is test", from: left.from, to: this.t[this.p - 1].to };
        continue;
      }
      const right = this.binary(level + 1);
      left = { k: "bin", op, l: left, r: right, from: left.from, to: right.to };
    }
  }

  unary(): D {
    const from = this.tok.from;
    if (this.tok.kind === "symbol" && ["!", "-", "++", "--", "~"].includes(this.tok.text)) {
      const op = this.t[this.p++].text;
      const child = this.unary();
      return { k: "unary", op, child, from, to: child.to };
    }
    if (this.tok.text === "await" && this.tok.kind === "name") {
      this.p++;
      const child = this.unary();
      return { k: "unary", op: "await", child, from, to: child.to };
    }
    return this.postfix(this.primary());
  }

  postfix(e: D): D {
    for (;;) {
      if (this.is(".") || this.is("?.")) {
        this.p++;
        const name = this.name();
        e = { k: "member", target: e, name, from: e.from, to: this.t[this.p - 1].to };
        continue;
      }
      if (this.is("<") && this.typeArgumentsFollow()) {
        this.skipBalanced();
        continue;
      }
      if (this.is("(")) {
        const { pos, named } = this.args();
        e = { k: "call", callee: e, pos, named, from: e.from, to: this.t[this.p - 1].to };
        continue;
      }
      if (this.is("[") || this.is("?[")) {
        this.p++;
        const index = this.expr();
        this.expect("]");
        e = { k: "index", target: e, index, from: e.from, to: this.t[this.p - 1].to };
        continue;
      }
      if (this.is("!") && !this.is("=", 1)) {
        this.p++;
        e = { k: "notnull", child: e, from: e.from, to: this.t[this.p - 1].to };
        continue;
      }
      if (this.is("++") || this.is("--")) {
        const op = this.t[this.p++].text;
        e = { k: "unary", op, child: e, postfix: true, from: e.from, to: this.t[this.p - 1].to };
        continue;
      }
      return e;
    }
  }

  /** Whether "<" at p opens type arguments (Foo<Bar>(...)) rather than a comparison. */
  typeArgumentsFollow(): boolean {
    let q = this.p;
    let depth = 0;
    while (q < this.t.length) {
      const token = this.t[q];
      if (token.text === "<") depth++;
      else if (token.text === ">") depth--;
      else if (token.text === ">>") depth -= 2;
      else if (!(token.kind === "name" || [",", "?", "."].includes(token.text))) return false;
      q++;
      if (depth <= 0) break;
    }
    return depth === 0 && ["(", "[", "{", ".", ")"].includes(this.t[q]?.text ?? "");
  }

  args(): { pos: D[]; named: [string, D][] } {
    this.expect("(");
    const pos: D[] = [];
    const named: [string, D][] = [];
    while (!this.is(")") && this.more()) {
      if (this.tok.kind === "name" && this.is(":", 1)) {
        const name = this.name();
        this.p++;
        named.push([name, this.expr()]);
      } else pos.push(this.expr());
      if (!this.eat(",")) break;
    }
    this.expect(")");
    return { pos, named };
  }

  primary(): D {
    const token = this.tok;
    const from = token.from;
    if (token.kind === "number") {
      this.p++;
      return { k: "num", raw: token.text, from, to: token.to };
    }
    if (token.kind === "string") {
      this.p++;
      const parts: (string | D)[] = token.parts!.map((part) => {
        if (typeof part === "string") return part;
        const inner = new Parser(lex(part.source, part.offset));
        const e = inner.expr();
        return e;
      });
      return { k: "str", parts, from, to: token.to };
    }
    if (token.kind === "name") {
      if (token.text === "const" || token.text === "new") {
        this.p++;
        return this.primary();
      }
      if (token.text === "true" || token.text === "false") {
        this.p++;
        return { k: "bool", value: token.text === "true", from, to: token.to };
      }
      if (token.text === "null") {
        this.p++;
        return { k: "null", from, to: token.to };
      }
      // An untyped one-parameter closure can't start with a name; a typed
      // function literal is (int a) => ..., handled at "(".
      this.p++;
      return { k: "id", name: token.text, from, to: token.to };
    }
    if (this.is("(")) {
      if (this.functionLiteralAhead()) return this.functionLiteral();
      this.p++;
      const child = this.expr();
      this.expect(")");
      return { k: "paren", child, from, to: this.t[this.p - 1].to };
    }
    if (this.is("<")) {
      this.skipBalanced();
      return this.primary();
    }
    if (this.is("[")) {
      this.p++;
      const items: El[] = [];
      while (!this.is("]") && this.more()) {
        items.push(this.element());
        if (!this.eat(",")) break;
      }
      this.expect("]");
      return { k: "list", items, from, to: this.t[this.p - 1].to };
    }
    if (this.is("{")) {
      this.p++;
      const entries: [D, D][] = [];
      while (!this.is("}") && this.more()) {
        const key = this.expr();
        if (this.eat(":")) entries.push([key, this.expr()]);
        else entries.push([key, key]);
        if (!this.eat(",")) break;
      }
      this.expect("}");
      return { k: "map", entries, from, to: this.t[this.p - 1].to };
    }
    throw new DartSyntaxError(`Unexpected "${token.text || "end of file"}".`, from);
  }

  element(): El {
    const from = this.tok.from;
    if (this.is("...") || this.is("...?")) {
      this.p++;
      const child = this.expr();
      return { k: "spread", child, from, to: child.to };
    }
    if (this.tok.kind === "name" && this.tok.text === "if" && this.is("(", 1)) {
      this.p += 2;
      const c = this.expr();
      this.expect(")");
      const then = this.element();
      const otherwise = this.eat("else") ? this.element() : undefined;
      return { k: "if", c, then, else: otherwise, from, to: this.t[this.p - 1].to };
    }
    if (this.tok.kind === "name" && this.tok.text === "for" && this.is("(", 1)) {
      this.p += 2;
      while (["final", "var", "const"].includes(this.tok.text)) this.p++;
      if (!this.is("in", 1) && this.typeThenName()) this.type();
      const name = this.name();
      if (!this.eat("in")) {
        // A counting for: for (var i = 0; i < n; i++), its start, test and step kept.
        if (this.eat("=")) {
          const start = this.expr();
          if (this.eat(";")) {
            const cond = this.expr();
            if (this.eat(";")) {
              let step = "";
              while (!this.is(")") && this.more()) step += this.t[this.p++].text;
              this.expect(")");
              const body = this.element();
              return { k: "for", name, items: start, body, count: { start, cond, step }, from, to: this.t[this.p - 1].to };
            }
          }
        }
        while (!this.is(")") && this.more()) this.p++;
        this.expect(")");
        const body = this.element();
        return { k: "unsupported", what: "a counting for loop in a list", from, to: body.to };
      }
      const items = this.expr();
      this.expect(")");
      const body = this.element();
      return { k: "for", name, items, body, from, to: this.t[this.p - 1].to };
    }
    return this.expr();
  }

  functionLiteralAhead(): boolean {
    let q = this.p;
    let depth = 0;
    while (q < this.t.length) {
      if (this.t[q].text === "(") depth++;
      else if (this.t[q].text === ")") depth--;
      q++;
      if (!depth) break;
    }
    while (["async", "sync"].includes(this.t[q]?.text ?? "")) q++;
    return this.t[q]?.text === "=>" || this.t[q]?.text === "{";
  }

  functionLiteral(): D {
    const from = this.tok.from;
    const params = this.params().map((param) => param.name);
    const body = this.functionBody(true);
    return { k: "fn", params, body: body ?? [], from, to: this.t[this.p - 1].to };
  }
}


// --- converting ------------------------------------------------------------------

/** Where something is: a node, a statement or a member. */
type At = { from: number };

class Refuse extends Error {
  constructor(
    readonly at: At,
    message: string,
  ) {
    super(message);
  }
}


const COLOR_ROLES: Record<string, string> = {
  primary: "primary",
  onPrimary: "primaryInk",
  surface: "surface",
  onSurface: "text",
  onSurfaceVariant: "textMuted",
  surfaceVariant: "surfaceAlt",
  surfaceContainer: "surfaceAlt",
  surfaceContainerLow: "surfaceAlt",
  surfaceContainerLowest: "surface",
  surfaceContainerHigh: "surfaceAlt",
  surfaceContainerHighest: "surfaceAlt",
  background: "background",
  onBackground: "text",
  outline: "border",
  outlineVariant: "border",
  error: "danger",
};
const THEME_COLORS: Record<string, string> = {
  primaryColor: "primary",
  scaffoldBackgroundColor: "background",
  cardColor: "surface",
  canvasColor: "background",
  dividerColor: "border",
  disabledColor: "textMuted",
  hintColor: "textMuted",
};
/** Roles Duet has no exact equal for: the token they become. */
const COLOR_APPROX: Record<string, string> = {
  secondary: "primary",
  tertiary: "primary",
  primaryContainer: "surfaceAlt",
  secondaryContainer: "surfaceAlt",
  tertiaryContainer: "surfaceAlt",
  onPrimaryContainer: "text",
  onSecondaryContainer: "text",
  onSecondary: "primaryInk",
  onError: "primaryInk",
  errorContainer: "danger",
  inversePrimary: "primary",
  shadow: "border",
};

/** Material 3's type scale: each textTheme style's size and weight. */
const M3_TYPE: Record<string, [number, string]> = {
  displayLarge: [57, "regular"],
  displayMedium: [45, "regular"],
  displaySmall: [36, "regular"],
  headlineLarge: [32, "regular"],
  headlineMedium: [28, "regular"],
  headlineSmall: [24, "regular"],
  titleLarge: [22, "regular"],
  titleMedium: [16, "medium"],
  titleSmall: [14, "medium"],
  bodyLarge: [16, "regular"],
  bodyMedium: [14, "regular"],
  bodySmall: [12, "regular"],
  labelLarge: [14, "medium"],
  labelMedium: [12, "medium"],
  labelSmall: [11, "medium"],
};

const FONT_WEIGHTS: Record<string, [string, boolean]> = {
  normal: ["regular", true],
  bold: ["bold", true],
  w100: ["thin", true],
  w200: ["extralight", true],
  w300: ["light", true],
  w400: ["regular", true],
  w500: ["medium", true],
  w600: ["semibold", true],
  w700: ["bold", true],
  w800: ["extrabold", true],
  w900: ["black", true],
};

/**
 * Flutter's Icons.* names a curated Duet icon is drawn as in Material: Icons.add
 * is Duet's Icons.plus. Only exact glyphs: Icons.shopping_cart is Duet's
 * Icons.basket (Material's shopping_cart), not Icons.cart (its shopping_bag).
 */
const CURATED = new Map(ICON_CATALOG.map((entry) => [entry.dart.material.replace(/^Icons\./, ""), entry.name]));

/** The Material icons nearest a name by its words: [local_pizza, pizza…] for "pizza_slice". */
function nearIcons(name: string): string[] {
  const parts = name.split("_").filter((part) => part.length > 2 && !/^(outlined|rounded|sharp|outline)$/.test(part));
  const scored: [string, number][] = [];
  for (const candidate of MATERIAL_ICONS) {
    if (candidate.endsWith("_outlined")) continue;
    const own = candidate.split("_");
    const score = parts.filter((part) => own.includes(part)).length;
    if (score) scored.push([candidate, score * 100 - candidate.length]);
  }
  return scored.sort((x, y) => y[1] - x[1]).slice(0, 5).map(([candidate]) => candidate);
}

const ENUMS: Record<string, { duet: string; values?: Record<string, string> }> = {
  MainAxisAlignment: { duet: "MainAxisAlignment" },
  CrossAxisAlignment: { duet: "CrossAxisAlignment" },
  MainAxisSize: { duet: "MainAxisSize" },
  TextAlign: { duet: "TextAlign" },
  FontStyle: { duet: "FontStyle" },
  TextOverflow: { duet: "TextOverflow" },
  TextDecoration: { duet: "TextDecoration" },
  Axis: { duet: "Axis" },
  BoxShape: { duet: "BoxShape" },
  WrapAlignment: { duet: "WrapAlignment" },
  WrapCrossAlignment: { duet: "WrapCrossAlignment" },
  StackFit: { duet: "StackFit" },
  FlexFit: { duet: "FlexFit" },
  Alignment: {
    duet: "Anchor",
    values: {
      topLeft: "topLeft",
      topCenter: "top",
      topRight: "topRight",
      centerLeft: "left",
      center: "center",
      centerRight: "right",
      bottomLeft: "bottomLeft",
      bottomCenter: "bottom",
      bottomRight: "bottomRight",
    },
  },
  AlignmentDirectional: {
    duet: "Anchor",
    values: {
      topStart: "topLeft",
      topCenter: "top",
      topEnd: "topRight",
      centerStart: "left",
      center: "center",
      centerEnd: "right",
      bottomStart: "bottomLeft",
      bottomCenter: "bottom",
      bottomEnd: "bottomRight",
    },
  },
  BoxFit: { duet: "Fit", values: { cover: "cover", contain: "contain", fill: "fill", scaleDown: "scaleDown" } },
};

/** What opens over the page, as a Dialog or a bottom Drawer. */
const OVERLAYS = ["showDialog", "showAdaptiveDialog", "showCupertinoDialog", "showModalBottomSheet", "showCupertinoModalPopup", "showBottomSheet"];

const DUET_FUNCTIONS = new Set(functions.map((fn) => fn.name));
/** Duet's actions a callback can run as Shop.addToCart(product: p): AddToCart(product: p). */
const DUET_ACTIONS = new Set(constructors.filter((c) => c.group === "Actions" && !c.name.includes(".")).map((c) => c.name));

const DATA_TYPES = new Set(["Product", "Store", "Category", "Order", "Menu", "CartLine", "Address", "Cart"]);

interface Local {
  d: D;
  ctx: Ctx;
}

interface ClassInfo {
  decl: ClassDecl;
  /** The State class, for a StatefulWidget. */
  state?: ClassDecl;
  /**
   * inline: a private helper widget (_Feature), or one whose fields a
   * component's options can't say (IconData, Widget): its build is written
   * in place at each use, its fields bound to the call's arguments.
   */
  role: "page" | "component" | "app" | "inline";
  /** Its name in Duet: PascalCase, without Dart's leading underscore. */
  duetName: string;
  /** A page's id and path. */
  id?: string;
  path?: string;
  options: OptionInfo[];
  /** A page's fields filled from its route (StorePage(storeId: state.pathParameters['storeId']!)): the $param each is. */
  routeFields: Map<string, string>;
  /** What the page or component loads: Tenant.x(...) and Client.x() it reads. */
  imports: DataImport[];
  /** The types of what it reads, by the Duet that reads it (menu: Menu, options.product: Product). */
  types: Map<string, string>;
}

interface DataImport {
  name: string;
  /** Menu, Store[], Cart. */
  type: string;
  /** Tenant.menu(store: route.storeId). */
  src: string;
  /** usingClient: the customer's own, or depending on the app's state. */
  client: boolean;
}

interface OptionInfo {
  name: string;
  kind: "string" | "number" | "bool" | "color" | "action" | "data";
  dataType?: string;
  list?: boolean;
  init?: D;
  nullable: boolean;
}

class Ctx {
  /** Names a ForEach or a lambda put in scope, as Duet writes them. */
  scope = new Map<string, string>();
  locals = new Map<string, Local>();
  /** list[index] in a builder: the item's name. */
  itemOf?: { list: string; index: string; item: string };
  ariaLabel?: string;
  /** How deep inline widgets are nested: one that uses itself stops. */
  depth = 0;
  /** Inside a FutureBuilder's builder: its snapshot's name, and the data it stands for. */
  snapshot?: { param: string; name: string };
  /** What a Text without its own says: DefaultTextStyle, an AppBar's title, a ListTile's lines. */
  textDefault?: Entry[];
  /** The colour icons and texts take without their own: an AppBar's foregroundColor, IconTheme. */
  foreground?: string;
  /** Inside a dialog or a sheet: the Bool state Navigator.pop sets back ("" for a drawer, which closes itself). */
  closes?: string;
  /** In a dialog awaited for its result: what the callback that opened it does next, given what it was closed with. */
  result?: (value: D | undefined) => string[];
  /** Inside a DefaultTabController: its TabBar and TabBarView, and the Tabs they are. */
  tabs?: { bar: number; view: number; out: string };
  /** In a grid with childAspectRatio: the next widget is a cell, a Box of that ratio. */
  cell?: string;
  /** Inside Form(key: _formKey): its Duet id, and what a validate() in a callback in it runs when the form is valid. */
  form?: { key: string; id: string; onSubmit?: string };
  /** A SizedBox's width and height, for a CustomPaint in it to draw in. */
  paintSize?: { w: number; h: number };
  /** A Scaffold's drawers, for its AppBar to put their buttons in. */
  drawers?: { left?: string; right?: string; usedLeft?: boolean; usedRight?: boolean };
  constructor(
    readonly conv: Converter,
    readonly cls: ClassInfo,
    readonly file: SourceFile,
  ) {}
  child(): Ctx {
    const next = new Ctx(this.conv, this.cls, this.file);
    next.scope = new Map(this.scope);
    next.locals = new Map(this.locals);
    next.itemOf = this.itemOf;
    next.depth = this.depth;
    next.snapshot = this.snapshot;
    next.textDefault = this.textDefault;
    next.foreground = this.foreground;
    next.closes = this.closes;
    next.result = this.result;
    next.tabs = this.tabs;
    next.drawers = this.drawers;
    next.cell = this.cell;
    next.form = this.form;
    return next;
  }
  note(at: { from: number }, severity: ImportSeverity, message: string) {
    this.conv.note(this.file, at.from, severity, message);
  }
}

/** Arguments of a call, each marked as it's read: what's left unread is reported. */
class Args {
  used = new Set<string>();
  constructor(
    readonly call: Extract<D, { k: "call" }>,
    readonly ctx: Ctx,
    readonly widget: string,
  ) {}
  get(name: string): D | undefined {
    const found = this.call.named.find(([key]) => key === name);
    if (found) this.used.add(name);
    return found?.[1];
  }
  has(name: string): boolean {
    return this.call.named.some(([key]) => key === name);
  }
  pos(i: number): D | undefined {
    return this.call.pos[i];
  }
  /** Arguments with no Duet equivalent, refused one by one. */
  done(ignore: string[] = []) {
    for (const [key, value] of this.call.named)
      if (!this.used.has(key) && key !== "key" && !ignore.includes(key))
        this.ctx.note(value, "refused", `${this.widget}'s ${key}: Duet has no equivalent. Leave it out, or say it another way.`);
  }
}

type Entry = [string, string];

/** A skipped entry: what a condition && [key, value] gives when it doesn't hold. */
type Skipped = undefined | false | null | "" | 0;

function call(name: string, entries: (Entry | Skipped)[]): string {
  const kept = entries.filter((entry): entry is Entry => Boolean(entry) && (entry as Entry)[1] !== undefined);
  return `${name}(${kept.map(([key, value]) => `${key}: ${value}`).join(", ")})`;
}

function quote(text: string): string {
  return JSON.stringify(text).replace(/\$\{/g, "\\${");
}

function kebab(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1-$2")
    .toLowerCase();
}

function words(name: string): string {
  const spaced = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/_/g, " ").trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1).toLowerCase();
}


/** The literal number a Dart expression is, if it is one. */
function numberOf(d: D | undefined): number | undefined {
  if (!d) return undefined;
  if (d.k === "num") return Number(d.raw);
  if (d.k === "unary" && d.op === "-" && d.child.k === "num") return -Number(d.child.raw);
  if (d.k === "member" && d.target.k === "id" && d.target.name === "double" && d.name === "infinity") return Infinity;
  return undefined;
}

function calleeName(d: D): string | undefined {
  if (d.k === "id") return d.name;
  if (d.k === "member" && d.target.k === "id") return `${d.target.name}.${d.name}`;
  return undefined;
}

function unconst(d: D): D {
  return d.k === "paren" ? unconst(d.child) : d;
}

/** Theme.of(context).<rest>, or a local that is it: rest's names. */
function themePath(d: D, ctx: Ctx): string[] | undefined {
  const path: string[] = [];
  let e: D = d;
  for (;;) {
    if (e.k === "notnull") e = e.child;
    else if (e.k === "member") {
      path.unshift(e.name);
      e = e.target;
    } else break;
  }
  if (e.k === "call" && calleeName(e.callee) === "Theme.of") return path;
  if (e.k === "id") {
    const local = ctx.locals.get(e.name);
    if (local) {
      const inner = themePath(local.d, local.ctx);
      if (inner) return [...inner, ...path];
    }
  }
  return undefined;
}

class Converter {
  notes: ImportNote[] = [];
  /** The project's theme, and the tokens and colours the app adds to it. */
  theme = new ThemeTokens();
  /** The page or component being written: dialogs and sheets go into its build, their states into its State. */
  writing?: ClassInfo;
  extras = new Map<ClassInfo, { states: string[]; overlays: string[] }>();

  extra(info: ClassInfo) {
    let found = this.extras.get(info);
    if (!found) this.extras.set(info, (found = { states: [], overlays: [] }));
    return found;
  }

  /** Material 3's role as a token (Color.secondaryContainer), or the fallback when the theme has no room. */
  m3(role: M3Role, fallback: string): string {
    return this.theme.m3(role) ?? fallback;
  }

  /** A Bool state of the page's own, false at first, for what Flutter opens with a call: dialog, dialog2… */
  newState(base: string, ctx: Ctx): string {
    const owner = this.writing ?? ctx.cls;
    const extra = this.extra(owner);
    const taken = (name: string) => extra.states.includes(name) || Boolean(owner.state?.members.some((member) => member.kind === "field" && stateKey(member.name) === name));
    let name = base;
    for (let n = 2; taken(name); n++) name = `${base}${n}`;
    extra.states.push(name);
    return name;
  }

  /** showDialog and showModalBottomSheet: a Dialog or bottom Drawer in the page, open while a state of its own is. */
  overlayAction(e: Extract<D, { k: "call" }>, name: string, ctx: Ctx, result?: (value: D | undefined) => string[]): string {
    const builder = named(e, "builder") ?? named(e, "pageBuilder");
    const fn = builder && unconst(builder);
    if (fn?.k !== "fn") throw new Refuse(e, `${name} needs builder: (context) => ….`);
    const sheet = /Sheet|Popup/.test(name);
    const key = this.newState(sheet ? "sheet" : "dialog", ctx);
    const inner = ctx.child();
    inner.closes = key;
    inner.result = result;
    // Dismissed (a tap outside, back): closed with nothing.
    const after = result?.(undefined) ?? [];
    const shut = call("SetState", [["state", quote(key)], ["value", "false"]]);
    const close = after.length ? call("Actions", [["actions", `[${[shut, ...after].join(", ")}]`]]) : shut;
    const open = `state.${key}`;
    const body = Array.isArray(fn.body) ? this.returned(fn.body, inner, fn) : fn.body;
    const built = unconst(body);
    const kind = built.k === "call" ? calleeName(built.callee) : undefined;
    let overlay: string;
    if (sheet) overlay = call("Drawer", [["open", open], ["onClose", close], ["side", "Side.bottom"], ["child", this.widget(body, inner)]]);
    else if (built.k === "call" && /^(AlertDialog|CupertinoAlertDialog|SimpleDialog|AlertDialog\.adaptive)$/.test(kind ?? "")) {
      const titleD = named(built, "title");
      const title = textOf(titleD);
      const parts: string[] = [];
      if (titleD && !title) parts.push(this.widget(titleD, inner));
      const icon = named(built, "icon");
      if (icon) parts.push(this.widget(icon, inner));
      const content = named(built, "content");
      if (content) parts.push(this.widget(content, inner));
      const children = named(built, "children");
      if (children) parts.push(call("Column", [["children", this.children(children, inner)]]));
      const actions = named(built, "actions");
      if (actions) parts.push(call("Row", [["mainAxisAlignment", "MainAxisAlignment.end"], ["gap", "Space.sm"], ["children", this.children(actions, inner)]]));
      overlay = call("Dialog", [["open", open], title && ["title", this.expr(title, inner)], ["onClose", close], ["child", parts.length === 1 ? parts[0] : call("Column", [["gap", "Space.md"], ["crossAxisAlignment", "CrossAxisAlignment.stretch"], ["children", `[${parts.join(", ")}]`]])]]);
    } else {
      const child = built.k === "call" && /^Dialog(\.fullscreen)?$/.test(kind ?? "") ? named(built, "child") : body;
      overlay = call("Dialog", [["open", open], ["onClose", close], ["child", child ? this.widget(child, inner) : "Empty()"]]);
    }
    if (!sheet && isFalse(named(e, "barrierDismissible"))) overlay = overlay.replace(/^Dialog\(/, "Dialog(dismissible: false, ");
    this.extra(this.writing ?? ctx.cls).overlays.push(overlay);
    return call("SetState", [["state", quote(key)], ["value", "true"]]);
  }

  /** A callback whose arguments are Duet values: onChanged: (v) => search(v), v being input.value. */
  actionScoped(d: D, values: string[], ctx: Ctx): string {
    const { d: e, ctx: at } = this.resolve(d, ctx);
    if (e.k === "fn" && e.params.length) {
      const inner = at.child();
      e.params.forEach((param, i) => values[i] && inner.scope.set(param, values[i]));
      return this.actions(Array.isArray(e.body) ? e.body : [{ s: "expr", e: e.body, from: e.body.from, to: e.body.to }], inner, e);
    }
    return this.action(d, ctx);
  }

  /** A callback with its arguments given: onDestinationSelected: (i) => …, run as if called with 2. */
  actionWith(d: D, values: D[], ctx: Ctx): string {
    const { d: e, ctx: at } = this.resolve(d, ctx);
    const body = (b: D | Stmt[]): Stmt[] => (Array.isArray(b) ? b : [{ s: "expr", e: b, from: b.from, to: b.to }]);
    if (e.k === "fn") {
      const inner = at.child();
      e.params.forEach((param, i) => values[i] && inner.locals.set(param, { d: values[i], ctx }));
      return this.actions(body(e.body), inner, e);
    }
    if (e.k === "id") {
      const method = this.method(e.name, at);
      if (method?.body) {
        const inner = at.child();
        method.params.forEach((param, i) => values[i] && inner.locals.set(param.name, { d: values[i], ctx }));
        return this.actions(body(method.body), inner, e);
      }
    }
    return this.action(d, ctx);
  }

  /** The State field a value is (_payment), if it's one. */
  boundField(d: D, ctx: Ctx): string | undefined {
    const e = unconst(d);
    return e.k === "id" ? this.stateName(e.name, ctx) : undefined;
  }

  /** The State field a callback sets, whatever to: (s) => setState(() => field = s.first). bool: only to true or false. */
  assignedState(d: D, ctx: Ctx, bool = false): string | undefined {
    const { d: e } = this.resolve(d, ctx);
    if (e.k !== "fn") return undefined;
    let body: Stmt[] = Array.isArray(e.body) ? e.body : [{ s: "expr", e: e.body, from: e.body.from, to: e.body.to }];
    if (body.length === 1 && body[0].s === "expr") {
      const inner = unconst(body[0].e);
      if (inner.k === "call" && calleeName(inner.callee) === "setState" && inner.pos[0]?.k === "fn") {
        const set = inner.pos[0];
        body = Array.isArray(set.body) ? set.body : [{ s: "expr", e: set.body, from: set.body.from, to: set.body.to }];
      }
    }
    if (body.length !== 1 || body[0].s !== "expr") return undefined;
    const assign = unconst(body[0].e);
    if (assign.k !== "assign" || assign.op !== "=") return undefined;
    if (bool && unconst(assign.value).k !== "bool") return undefined;
    const target = unconst(assign.target);
    return target.k === "id" ? this.stateName(target.name, ctx) : undefined;
  }

  /** Text.rich and RichText: each span a Text with its style, in a Row that wraps. */
  /**
   * Text.rich / RichText: one Text, its runs as Spans (each with its own
   * style and onTap), wrapping as one paragraph. A WidgetSpan among them
   * makes it a wrapping Row of Texts and widgets instead.
   */
  spans(d: D | undefined, args: Args, ctx: Ctx): string {
    if (!d) throw new Refuse(args.call, `${args.widget} needs a TextSpan.`);
    const base = args.get("style") ? this.textStyle(args.get("style")!, ctx) : [];
    type Run = { text: D; own: Entry[]; merged: Entry[]; onTap?: string } | { widget: string };
    const runs: Run[] = [];
    const walk = (span: D, inherited: Entry[], root: boolean) => {
      const s = unconst(span);
      const kind = s.k === "call" ? calleeName(s.callee) : undefined;
      if (s.k === "call" && kind === "WidgetSpan") {
        const child = named(s, "child");
        if (child) runs.push({ widget: this.widget(child, ctx) });
        return;
      }
      if (s.k !== "call" || kind !== "TextSpan") throw new Refuse(span, "A span must be TextSpan(text:, style:, children:) or WidgetSpan(child:).");
      const style = named(s, "style");
      const styled = style ? this.textStyle(style, ctx) : [];
      // The outer span's style is the whole Text's.
      if (root) for (const entry of styled) if (!base.some(([key]) => key === entry[0])) base.push(entry);
      const own = root ? inherited : [...inherited.filter(([key]) => !styled.some(([k]) => k === key)), ...styled];
      const text = named(s, "text");
      let onTap: string | undefined;
      const recognizer = named(s, "recognizer");
      if (recognizer) {
        const r = unconst(recognizer);
        const tap = r.k === "cascade" && r.target.k === "call" && calleeName(r.target.callee) === "TapGestureRecognizer" ? r.sets.find(([key]) => key === "onTap")?.[1] : undefined;
        if (tap) onTap = this.action(tap, ctx);
        else ctx.note(recognizer, "refused", "A span's recognizer must be TapGestureRecognizer()..onTap = () { … }.");
      }
      if (text) runs.push({ text, own, merged: own, onTap });
      const children = named(s, "children");
      if (children) for (const child of listItems(children, "A TextSpan's children")) walk(child, own, false);
    };
    walk(d, [], true);
    args.done(["maxLines", "overflow", "softWrap", "textScaler", "textScaleFactor", "selectionColor", "textDirection", "semanticsLabel", "textAlign"]);
    const whole = [...base, ...(ctx.textDefault ?? []).filter(([key]) => !base.some(([k]) => k === key))];
    const align = args.call.named.find(([key]) => key === "textAlign")?.[1];
    if (align) whole.push(["align", this.expr(align, ctx)]);
    const textRuns = runs.filter((run): run is Extract<Run, { text: D }> => "text" in run);
    if (runs.some((run) => "widget" in run)) {
      ctx.note(args.call, "approximated", `${args.widget} with a WidgetSpan is a wrapping Row in Duet: a run that doesn't fit moves to the next line whole.`);
      const out = runs.map((run) => {
        if ("widget" in run) return run.widget;
        const text = call("Text", [["child", this.expr(run.text, ctx)], ...run.own, ...whole.filter(([key]) => !run.own.some(([k]) => k === key))]);
        // A tappable run among widgets: its Text in a tappable Box.
        return run.onTap ? call("Box", [["onTap", run.onTap], ["ariaLabel", this.expr(run.text, ctx)], ["child", text]]) : text;
      });
      return call("Row", [["wrap", "true"], ["children", `[${out.join(", ")}]`]]);
    }
    if (!textRuns.length) throw new Refuse(d, `${args.widget} has no text.`);
    // A run's style as a Span's, where it differs from the whole Text's.
    const SPAN_KEYS = new Set(["size", "weight", "color", "fontStyle", "decoration", "background", "fontFamily", "letterSpacing"]);
    const spanOf = (run: Extract<Run, { text: D }>) => {
      const changed = run.own.filter(([key, value]) => !whole.some(([k, v]) => k === key && v === value));
      const kept = changed.filter(([key]) => SPAN_KEYS.has(key));
      const dropped = changed.filter(([key]) => !SPAN_KEYS.has(key));
      if (dropped.length) ctx.note(run.text, "approximated", `A span's ${dropped.map(([key]) => key).join(", ")}: a Span has its size, weight, colour, fontStyle, decoration, background, font and letterSpacing; the rest are the Text's.`);
      return { kept, entries: [["text", this.expr(run.text, ctx)], ...kept, run.onTap && ["onTap", run.onTap]] as (Entry | Skipped)[] };
    };
    const [first, ...rest] = textRuns;
    const firstSpan = spanOf(first);
    const plainFirst = !firstSpan.kept.length && !first.onTap;
    if (plainFirst && !rest.length) return call("Text", [["child", this.expr(first.text, ctx)], ...whole]);
    const spans = (plainFirst ? rest : textRuns).map((run) => call("Span", spanOf(run).entries));
    return call("Text", [plainFirst && ["child", this.expr(first.text, ctx)], ["spans", `[${spans.join(", ")}]`], ...whole]);
  }

  /** A field's border: OutlineInputBorder(borderRadius:, borderSide:) as its border and radius; none as no border. */
  inputBorder(d: D, ctx: Ctx): Entry[] | undefined {
    const b = unconst(d);
    const kind = b.k === "call" ? calleeName(b.callee) : b.k === "member" ? calleeName(b) : undefined;
    if (kind === "InputBorder.none") return [["border", call("Border", [["width", "0"], ["color", "Color.border"]])]];
    if (b.k === "call" && kind === "OutlineInputBorder") {
      const radius = named(b, "borderRadius");
      const side = named(b, "borderSide");
      return [
        ["border", side ? this.borderSide(side, ctx) : call("Border", [["width", "1"], ["color", "Color.border"]])],
        ["radius", radius ? this.radius(radius, ctx, true) : this.size("radii", 4, d, ctx, "OutlineInputBorder's corners")],
      ];
    }
    if (b.k === "call" && kind === "UnderlineInputBorder") {
      const side = named(b, "borderSide");
      return [["underline", "true"], ...(side ? ([["border", this.borderSide(side, ctx)]] as Entry[]) : [])];
    }
    ctx.note(d, "refused", "A field's border must be OutlineInputBorder(borderRadius:, borderSide:), UnderlineInputBorder or InputBorder.none.");
    return undefined;
  }

  /** BorderSide(color:, width:) as Duet's Border. */
  borderSide(d: D, ctx: Ctx): string {
    const b = unconst(d);
    if (b.k === "call" && calleeName(b.callee) === "BorderSide") {
      const width = named(b, "width");
      const color = named(b, "color");
      return call("Border", [["width", width ? this.expr(width, ctx) : "1"], ["color", color ? this.color(color, ctx) : "Color.border"]]);
    }
    if (b.k === "member" && calleeName(b) === "BorderSide.none") return call("Border", [["width", "0"], ["color", "Color.border"]]);
    throw new Refuse(d, "A border side must be BorderSide(color:, width:).");
  }

  /** A State field holding a TextEditingController: the String state its field is bound to. */
  controllerState(name: string, ctx: Ctx): string | undefined {
    const field = ctx.cls.state?.members.find((member) => member.kind === "field" && member.name === name && !member.isStatic);
    if (!field) return undefined;
    const init = field.init && unconst(field.init);
    return /^TextEditingController\??$/.test(field.type ?? "") || (init?.k === "call" && calleeName(init.callee) === "TextEditingController") ? stateKey(name) : undefined;
  }

  /** RadioListTiles side by side for one groupValue: a RadioGroup. */
  radioGroup(run: Extract<D, { k: "call" }>[], ctx: Ctx): string {
    // groupValue not a State field (checkout.paymentMethod), each tile's callback
    // setting it its own way (Shop.setCheckout(…, value: 'card')): a group
    // showing that value, running the callback with what was chosen.
    const group = named(run[0], "groupValue");
    if (group && !this.boundField(group, ctx)) {
      const shown = this.expr(group, ctx);
      const tiles = run.map((tile) => {
        const value = named(tile, "value");
        const changed = named(tile, "onChanged");
        if (!value) throw new Refuse(tile, "A RadioListTile needs its value.");
        if (!changed) throw new Refuse(tile, "A RadioListTile needs its onChanged.");
        const v = this.expr(value, ctx);
        const title = textOf(named(tile, "title"));
        const option = call("SelectOption", [["value", v], ["label", title ? this.expr(title, ctx) : v]]);
        const action = this.actionScoped(changed, ["input.value"], ctx);
        return { option, action, general: action.split(v).join("input.value") };
      });
      const label = quote(words(shown.replace(/^.*\./, "").replace(/_(\w)/g, (_, c: string) => c.toUpperCase())));
      if (tiles.every((tile) => tile.general === tiles[0].general))
        return call("RadioGroup", [["value", shown], ["ariaLabel", label], ["options", `[${tiles.map((t) => t.option).join(", ")}]`], ["onChanged", tiles[0].general]]);
      return tiles.map((t) => call("RadioGroup", [["value", shown], ["ariaLabel", label], ["options", `[${t.option}]`], ["onChanged", t.action]])).join(", ");
    }
    // Tiles whose callbacks do more than choose (a store action): each its own
    // one-option group on the same field, running its own.
    const changes = run.map((tile) => {
      this.bound(new Args(tile, ctx, "RadioListTile"), ctx, "RadioListTile", "groupValue", "onChanged", named(tile, "value"));
      return this.takeChange();
    });
    if (run.length > 1 && changes.some(Boolean)) return run.map((tile) => this.radioGroup([tile], ctx)).join(", ");
    const state = this.bound(new Args(run[0], ctx, "RadioListTile"), ctx, "RadioListTile", "groupValue", "onChanged", named(run[0], "value"));
    const change = this.takeChange();
    const options = run.map((tile) => {
      const value = named(tile, "value");
      if (!value) throw new Refuse(tile, "A RadioListTile needs its value.");
      const title = textOf(named(tile, "title"));
      return call("SelectOption", [["value", this.expr(value, ctx)], ["label", title ? this.expr(title, ctx) : this.expr(value, ctx)]]);
    });
    return call("RadioGroup", [["state", quote(state)], ["ariaLabel", quote(words(state))], ["options", `[${options.join(", ")}]`], change]);
  }
  /** The types of what the file being written reads, by its Duet (menu.store: Store). */
  types = new Map<string, string>();
  classes = new Map<string, ClassInfo>();
  /** CustomPainter classes, for CustomPaint to draw as pictures. */
  painters = new Map<string, ClassDecl>();
  /** Conditions answered as written (a dialog's result): a callback left with nothing by one does nothing on purpose. */
  folded = 0;
  /** ThemeData's inputDecorationTheme: every field's decoration, under the field's own. */
  fieldTheme?: { decoration: Extract<D, { k: "call" }>; file: SourceFile };

  note(file: SourceFile, offset: number, severity: ImportSeverity, message: string) {
    const before = file.source.slice(0, offset).split("\n");
    const note = { path: file.path, line: before.length, column: before[before.length - 1].length + 1, severity, message };
    // An inline widget used three times says each thing once.
    if (this.notes.some((n) => n.path === note.path && n.line === note.line && n.column === note.column && n.message === note.message)) return;
    this.notes.push(note);
  }

  // --- values

  expr(d: D, ctx: Ctx): string {
    const date = this.dateExpr(d, ctx);
    if (date !== undefined) return date;
    switch (d.k) {
      case "num": {
        if (/^0x/i.test(d.raw)) throw new Refuse(d, `${d.raw}: a hex number. Write colours as Theme.of(context).colorScheme roles.`);
        return String(Number(d.raw));
      }
      case "str":
        return this.string(d, ctx);
      case "bool":
        return String(d.value);
      case "null":
        return "null";
      case "paren":
        return `(${this.expr(d.child, ctx)})`;
      case "notnull":
        return this.expr(d.child, ctx);
      case "id":
        return this.name(d, ctx);
      case "member":
        return this.member(d, ctx);
      case "call":
        return this.valueCall(d, ctx);
      case "index": {
        const target = this.expr(d.target, ctx);
        if (ctx.itemOf && target === ctx.itemOf.list && d.index.k === "id" && d.index.name === ctx.itemOf.index) return ctx.itemOf.item;
        return `${target}[${this.expr(d.index, ctx)}]`;
      }
      case "unary":
        if (d.op === "++" || d.op === "--") throw new Refuse(d, `${d.op} changes a value: do it in a callback (onTap, onPressed), with setState.`);
        if (d.op === "~") throw new Refuse(d, "~ (bitwise not) has no Duet equivalent.");
        if (d.op === "await") throw new Refuse(d, "await: Duet's values don't wait. Load data with Tenant.… in a FutureBuilder, or do it in a callback.");
        return `${d.op}${this.expr(d.child, ctx)}`;
      case "bin": {
        const breakpoint = this.breakpoint(d, ctx);
        if (breakpoint) return breakpoint;
        if (d.op === "~/") return `floor(${this.expr(d.l, ctx)} / ${this.expr(d.r, ctx)})`;
        return `${this.expr(d.l, ctx)} ${d.op} ${this.expr(d.r, ctx)}`;
      }
      case "cond":
        return `${this.expr(d.c, ctx)} ? ${this.expr(d.y, ctx)} : ${this.expr(d.n, ctx)}`;
      case "list":
        return `[${d.items
          .map((item) => {
            if (item.k === "if" || item.k === "for" || item.k === "spread") throw new Refuse(item, "A collection if, for or spread in a list of values: only lists of widgets can have them.");
            return this.expr(item, ctx);
          })
          .join(", ")}]`;
      case "map":
        return `{ ${d.entries
          .map(([key, value]) => {
            const name = key.k === "str" && key.parts.length === 1 && typeof key.parts[0] === "string" ? key.parts[0] : undefined;
            if (!name || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new Refuse(key, "A map's keys must be plain words in quotes ('name').");
            return `${name}: ${this.expr(value, ctx)}`;
          })
          .join(", ")} }`;
      case "assign":
        throw new Refuse(d, "An assignment where a value goes: change state in a callback, with setState.");
      case "fn":
        throw new Refuse(d, "A function where a value goes.");
      case "unsupported":
        throw new Refuse(d, `${d.what} has no Duet equivalent.`);
      case "cascade":
        throw new Refuse(d, "A cascade (..): only a TextSpan's recognizer: TapGestureRecognizer()..onTap = … is said in Duet.");
    }
  }

  /** MediaQuery's width against a number: Duet's isMobile(), isDesktop(). */
  breakpoint(d: Extract<D, { k: "bin" }>, ctx: Ctx): string | undefined {
    const isWidth = (e: D): boolean => {
      const u = this.resolve(e, ctx).d;
      if (u.k !== "member" || u.name !== "width") return false;
      const t = unconst(u.target.k === "notnull" ? u.target.child : u.target);
      if (t.k === "call" && ["MediaQuery.sizeOf"].includes(calleeName(t.callee) ?? "")) return true;
      if (t.k === "member" && t.name === "size") {
        const q = unconst(t.target);
        return q.k === "call" && ["MediaQuery.of"].includes(calleeName(q.callee) ?? "");
      }
      return false;
    };
    let op = d.op;
    let n: number | undefined;
    if (isWidth(d.l)) n = numberOf(this.resolve(d.r, ctx).d);
    else if (isWidth(d.r)) {
      n = numberOf(this.resolve(d.l, ctx).d);
      op = ({ "<": ">", ">": "<", "<=": ">=", ">=": "<=" } as Record<string, string>)[op] ?? op;
    } else return undefined;
    if (n === undefined || !["<", ">", "<=", ">="].includes(op)) throw new Refuse(d, "Compare the screen's width with a number, or use isMobile(), isTablet() or isDesktop().");
    const wide = op === ">" || op === ">=";
    // Duet's breakpoints: mobile below 768, desktop from 1024.
    const desktop = n >= 896;
    const exact = (n === 1024 && op === ">=") || (n === 1024 && op === "<") || (n === 768 && op === ">=") || (n === 768 && op === "<");
    const out = desktop ? (wide ? "isDesktop()" : "!isDesktop()") : wide ? "!isMobile()" : "isMobile()";
    if (!exact) ctx.note(d, "approximated", `A width of ${n} is Duet's ${desktop ? "desktop (1024)" : "tablet (768)"} breakpoint: ${out}.`);
    return out;
  }

  string(d: Extract<D, { k: "str" }>, ctx: Ctx): string {
    let out = '"';
    for (const part of d.parts) {
      if (typeof part === "string") out += JSON.stringify(part).slice(1, -1).replace(/\$\{/g, "\\${");
      else out += "${" + this.expr(part, ctx) + "}";
    }
    return out + '"';
  }

  name(d: Extract<D, { k: "id" }>, ctx: Ctx): string {
    const scoped = ctx.scope.get(d.name);
    if (scoped !== undefined) return scoped;
    const local = ctx.locals.get(d.name);
    if (local) return this.expr(local.d, local.ctx);
    const state = this.stateName(d.name, ctx);
    if (state) {
      const field = ctx.cls.state!.members.find((member) => member.kind === "field" && member.name === d.name)!;
      const start = this.stateStart(field, ctx);
      return start ? `(state.${state} == "" ? ${start} : state.${state})` : `state.${state}`;
    }
    const param = ctx.cls.routeFields.get(d.name);
    if (param && !ctx.cls.state) return `route.${param}`;
    if (ctx.cls.role === "component" && !ctx.cls.state && ctx.cls.options.some((option) => option.name === d.name)) return `options.${d.name}`;
    const getter = this.method(d.name, ctx);
    if (getter && getter.kind === "getter" && getter.body) return this.expr(this.returned(getter.body, ctx, d), ctx);
    if (d.name === "context") throw new Refuse(d, "context: read what you need from it (Theme.of(context)…) where it's used.");
    throw new Refuse(d, `${d.name}: Duet can't read this. Values come from state (State fields), a component's fields, or a ForEach's item.`);
  }

  member(d: Extract<D, { k: "member" }>, ctx: Ctx): string {
    const target = d.target.k === "notnull" ? d.target.child : d.target;
    if (target.k === "id") {
      if (ctx.snapshot && target.name === ctx.snapshot.param) {
        if (d.name === "data" || d.name === "requireData") return ctx.snapshot.name;
        throw new Refuse(d, `snapshot.${d.name}: Duet shows its own loading and error states; read snapshot.data.`);
      }
      if (target.name === "widget") {
        const param = ctx.cls.routeFields.get(d.name);
        if (param) return `route.${param}`;
        const bound = ctx.locals.get(d.name);
        if (bound && ctx.cls.role === "inline") return this.expr(bound.d, bound.ctx);
        if (ctx.cls.options.some((option) => option.name === d.name)) return `options.${d.name}`;
        throw new Refuse(d, `widget.${d.name}: not a field of ${ctx.cls.decl.name}.`);
      }
      const theEnum = ENUMS[target.name];
      if (theEnum) {
        const value = theEnum.values ? theEnum.values[d.name] : d.name;
        if (!value) throw new Refuse(d, `${target.name}.${d.name} has no Duet equivalent.`);
        return `${theEnum.duet}.${value}`;
      }
      if (target.name === "FontWeight") return `FontWeight.${this.fontWeight(d, ctx)}`;
      if (target.name === "Icons") return this.icon(d, ctx);
      if (target.name === "Colors") return this.color(d, ctx);
      // A TextEditingController's text: the state its field is bound to.
      const controller = this.controllerState(target.name, ctx);
      if (controller && d.name === "text") return `state.${controller}`;
      if (target.name === "double" && d.name === "infinity") throw new Refuse(d, "double.infinity: say it with layout (Expanded, crossAxisAlignment: stretch) instead.");
    }
    const theme = themePath(d, ctx);
    if (theme) return this.themeValue(theme, d, ctx);
    const value = this.expr(d.target, ctx);
    switch (d.name) {
      case "length":
        return `length(${value})`;
      case "isEmpty":
        return `isEmpty(${value})`;
      case "isNotEmpty":
        return `!isEmpty(${value})`;
      case "first": {
        // A set of one, as a SegmentedButton's callback gets: the item.
        const one = /^\[([^,[\]]*)\]$/.exec(value);
        return one ? one[1] : `first(${value})`;
      }
      case "last":
        return `last(${value})`;
    }
    return this.field(value, d.name, d, ctx);
  }

  /** What a Duet expression is, when it's data: Menu, Product[], string. */
  typeOf(value: string, _ctx?: Ctx): string | undefined {
    return this.types.get(value);
  }

  /** value.name on data: Dart's camelCase as the API's snake_case, checked against the type's fields. */
  field(value: string, name: string, at: D, ctx: Ctx): string {
    const type = this.typeOf(value, ctx);
    const fields = type ? bindingFields(type) : {};
    if (!type || !Object.keys(fields).length) return `${value}.${name}`;
    const snake = name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
    const key = Object.hasOwn(fields, name) ? name : Object.hasOwn(fields, snake) ? snake : undefined;
    if (!key) throw new Refuse(at, `${type.replace(/\[\]$/, "")} has no field ${name}. Its fields: ${Object.keys(fields).join(", ")}.`);
    const out = `${value}.${key}`;
    this.types.set(out, fields[key].type.replace(/\s*\|\s*null$/, ""));
    return out;
  }

  /** Tenant.menu(store: …) or Client.cart(): the import it is, made or found. */
  dataCall(d: D, ctx: Ctx, preferred?: string): string | undefined {
    const e = unconst(d);
    if (e.k !== "call" || e.callee.k !== "member" || e.callee.target.k !== "id") return undefined;
    const source = e.callee.target.name;
    if (source !== "Tenant" && source !== "Client") return undefined;
    const resource = e.callee.name;
    let src: string;
    let type: string;
    let client = source === "Client";
    if (source === "Client") {
      if (!Object.hasOwn(CLIENT_RESOURCES, resource)) throw new Refuse(e, `Client.${resource}(): the app holds ${Object.keys(CLIENT_RESOURCES).map((r) => `Client.${r}()`).join(", ")}.`);
      if (e.pos.length || e.named.length) throw new Refuse(e, `Client.${resource}() takes no arguments.`);
      src = `Client.${resource}()`;
      type = CLIENT_RESOURCES[resource as keyof typeof CLIENT_RESOURCES].type;
    } else {
      const known = TENANT_RESOURCES[resource as TenantResource];
      if (!known) throw new Refuse(e, `Tenant.${resource}(): the API has ${Object.keys(TENANT_RESOURCES).map((r) => `Tenant.${r}`).join(", ")}.`);
      if (e.pos.length) throw new Refuse(e, `Tenant.${resource} takes named arguments: ${known.params.map((param) => param.name).join(", ") || "none"}.`);
      const params: Entry[] = [];
      for (const [key, value] of e.named) {
        const snake = key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
        const param = known.params.find((p) => p.name === key || p.name === snake);
        if (!param) throw new Refuse(value, `Tenant.${resource} has no parameter ${key}: it takes ${known.params.map((p) => p.name).join(", ") || "none"}.`);
        params.push([param.name, this.expr(value, ctx)]);
      }
      for (const param of known.params) if (param.required && !params.some(([key]) => key === param.name)) throw new Refuse(e, `Tenant.${resource} needs ${param.name}:.`);
      src = call(`Tenant.${resource}`, params);
      const declared = declaredResourceType(resource as TenantResource);
      const page = /^Page<(.+)>$/.exec(declared);
      type = page ? `${page[1]}[]` : declared;
      const clientNames = ctx.cls.imports.filter((item) => item.client).map((item) => item.name);
      client = Boolean(known.auth) || /\bstate\./.test(src) || clientNames.some((name) => new RegExp(`\\b${name}\\b`).test(src));
    }
    if (ctx.cls.role !== "page" && source === "Tenant")
      throw new Refuse(e, `${ctx.cls.decl.name} loads Tenant data: load it in the page, and pass it in as a field (final Product product;).`);
    const same = ctx.cls.imports.find((item) => item.src === src);
    if (same) return same.name;
    let base = (preferred ?? resource).replace(/^_+/, "");
    base = base.charAt(0).toLowerCase() + base.slice(1);
    if (!/^[a-z][A-Za-z0-9_]{0,39}$/.test(base) || ["state", "options", "event", "input", "route", "viewport", "imports"].includes(base)) base = resource;
    let name = base;
    for (let n = 2; ctx.cls.imports.some((item) => item.name === name) || this.stateName(name, ctx); n++) name = `${base}${n}`;
    if (ctx.cls.imports.length >= 8) throw new Refuse(e, "A page loads at most 8 pieces of data.");
    ctx.cls.imports.push({ name, type, src, client });
    ctx.cls.types.set(name, type);
    this.types.set(name, type);
    return name;
  }

  themeValue(path: string[], at: D, ctx: Ctx): string {
    if (path[0] === "colorScheme" && path.length === 2) {
      // Material 3's roles, as the app's ColorScheme (or the project's primary as its seed) works them out.
      const exact = (M3_ROLES as readonly string[]).includes(path[1]) ? this.theme.m3(path[1] as M3Role) : undefined;
      if (exact) return exact;
      const role = COLOR_ROLES[path[1]];
      if (role) return `Color.${role}`;
      // ThemeData gave this role a colour: it's a token of the project's own.
      if (COLOR_APPROX[path[1]] && this.theme.has(path[1])) return `Color.${path[1]}`;
      const near = COLOR_APPROX[path[1]];
      if (near) {
        ctx.note(at, "approximated", `colorScheme.${path[1]} is Color.${near} in Duet.`);
        return `Color.${near}`;
      }
    }
    if (path.length === 1 && THEME_COLORS[path[0]]) return `Color.${THEME_COLORS[path[0]]}`;
    throw new Refuse(at, `Theme.of(context).${path.join(".")}: Duet reads the theme's colorScheme roles and textTheme styles.`);
  }

  valueCall(d: Extract<D, { k: "call" }>, ctx: Ctx): string {
    const data = this.dataCall(d, ctx);
    if (data) return data;
    const callee = d.callee;
    // Duet's own functions, written as Dart calls: formatMoney(cents), formatDate(date), isDesktop().
    if (callee.k === "id" && DUET_FUNCTIONS.has(callee.name) && !this.method(callee.name, ctx)) {
      if (d.named.length) throw new Refuse(d, `${callee.name} takes its arguments in order, without names.`);
      return `${callee.name}(${d.pos.map((value) => this.expr(value, ctx)).join(", ")})`;
    }
    if (callee.k === "member") {
      const target = () => this.expr(callee.target, ctx);
      const arg = (i: number) => {
        const value = d.pos[i];
        if (!value) throw new Refuse(d, `${callee.name} needs an argument here.`);
        return this.expr(value, ctx);
      };
      switch (callee.name) {
        case "toUpperCase":
          return `upper(${target()})`;
        case "toLowerCase":
          return `lower(${target()})`;
        case "trim":
          return `trim(${target()})`;
        case "toString":
          return `"\${${target()}}"`;
        case "contains":
          return `contains(${target()}, ${arg(0)})`;
        case "startsWith":
          return `startsWith(${target()}, ${arg(0)})`;
        case "endsWith":
          return `endsWith(${target()}, ${arg(0)})`;
        case "join":
          return `join(${target()}, ${d.pos.length ? arg(0) : '""'})`;
        case "take":
          return `take(${target()}, ${arg(0)})`;
        case "replaceAll":
          return `replace(${target()}, ${arg(0)}, ${arg(1)})`;
        case "split":
          return `split(${target()}, ${arg(0)})`;
        case "clamp":
          return `clamp(${target()}, ${arg(0)}, ${arg(1)})`;
        case "round":
        case "floor":
        case "ceil":
        case "abs":
          return `${callee.name}(${target()})`;
        case "toInt":
          return `floor(${target()})`;
        case "toStringAsFixed":
          return `formatNumber(${target()}, ${arg(0)})`;
        case "where":
        case "any":
        case "every":
        case "firstWhere":
        case "map": {
          const fn = d.pos[0];
          if (fn?.k !== "fn" || fn.params.length !== 1 || Array.isArray(fn.body))
            throw new Refuse(d, `${callee.name} takes a one-line function: items.${callee.name}((item) => …).`);
          const list = target();
          const param = fn.params[0];
          const inner = ctx.child();
          inner.scope.set(param, param);
          const listType = this.typeOf(list, ctx);
          if (listType?.endsWith("[]")) this.types.set(param, listType.slice(0, -2));
          const duet = ({ where: "filter", any: "any", every: "all", firstWhere: "find", map: "map" } as Record<string, string>)[callee.name];
          const out = `${duet}(${list}, ${param} => ${this.expr(fn.body, inner)})`;
          if (listType && duet === "filter") this.types.set(out, listType);
          if (listType?.endsWith("[]") && duet === "find") this.types.set(out, listType.slice(0, -2));
          return out;
        }
        case "toDouble":
          return target();
        // items.where(…).toList(), [...].toList(): the list it is.
        case "toList":
          if (!d.pos.length && !d.named.length) {
            const list = target();
            const listType = this.typeOf(list, ctx);
            if (listType) this.types.set(list, listType);
            return list;
          }
          break;
        // lines.fold(0, (total, line) => total + line.x * line.quantity): sum(lines, line => …).
        case "fold": {
          const [start, fn] = d.pos;
          const zero = start && numberOf(start) === 0;
          const add = fn?.k === "fn" && fn.params.length === 2 && !Array.isArray(fn.body) ? unconst(fn.body) : undefined;
          const total = fn?.k === "fn" ? fn.params[0] : "";
          const added =
            add?.k === "bin" && add.op === "+"
              ? unconst(add.l).k === "id" && (unconst(add.l) as { name: string }).name === total
                ? add.r
                : unconst(add.r).k === "id" && (unconst(add.r) as { name: string }).name === total
                  ? add.l
                  : undefined
              : undefined;
          if (!zero || !added || fn?.k !== "fn" || mentions(added, total))
            throw new Refuse(d, "fold: Duet adds a list up: items.fold(0, (total, item) => total + item.price).");
          const list = target();
          const param = fn.params[1];
          const inner = ctx.child();
          inner.scope.set(param, param);
          const listType = this.typeOf(list, ctx);
          if (listType?.endsWith("[]")) this.types.set(param, listType.slice(0, -2));
          return `sum(${list}, ${param} => ${this.expr(added, inner)})`;
        }
      }
    }
    const name = calleeName(callee);
    if (name === "DateTime.now" && !d.pos.length && !d.named.length) return "now()";
    if (name === "min" || name === "max" || name === "math.min" || name === "math.max")
      return `${name.replace("math.", "")}(${d.pos.map((value) => this.expr(value, ctx)).join(", ")})`;
    if (callee.k === "id") {
      const method = this.method(callee.name, ctx);
      if (method?.body) return this.expr(this.returned(method.body, this.bind(method, d, ctx), d), this.bind(method, d, ctx));
    }
    throw new Refuse(d, `${name ?? "This call"}(...): Duet can't call this.`);
  }

  // --- tokens

  space(d: D, ctx: Ctx, what: string): string {
    const c = unconst(d);
    if (c.k === "cond") return `${this.expr(c.c, ctx)} ? ${this.space(c.y, ctx, what)} : ${this.space(c.n, ctx, what)}`;
    const n = numberOf(d);
    if (n === undefined) throw new Refuse(d, `${what} must be a number.`);
    return this.size("spacing", n, d, ctx, what);
  }

  /** A size as a token: the project's, or a new one of its own; the nearest only when it has 24 already. */
  size(group: SizeGroup, n: number, d: { from: number }, ctx: Ctx, what: string): string {
    const { token, near } = this.theme.size(group, n);
    if (near) ctx.note(d, "approximated", `${what} ${n} is ${near}: the project has 24 tokens of its own in this family already.`);
    return token;
  }

  insets(d: D, _ctx?: Ctx): string {
    const n = numberOf(d);
    if (n !== undefined) return this.spaceOrInsets(n);
    const e = unconst(d);
    if (e.k === "member" && calleeName(e) === "EdgeInsets.zero") return "Space.none";
    if (e.k !== "call") throw new Refuse(d, "Padding must be EdgeInsets.all, .symmetric, .only or .fromLTRB, with numbers.");
    const name = calleeName(e.callee);
    const num = (value: D | undefined) => {
      if (!value) return undefined;
      const n = numberOf(value);
      if (n === undefined) throw new Refuse(value, "Padding takes numbers.");
      return String(n);
    };
    const named = (key: string) => e.named.find(([k]) => k === key)?.[1];
    switch (name) {
      case "EdgeInsets.all": {
        const n = numberOf(e.pos[0]);
        if (n === undefined) throw new Refuse(e, "EdgeInsets.all takes a number.");
        return this.spaceOrInsets(n);
      }
      case "EdgeInsets.symmetric":
        return call("Insets", [named("horizontal") && ["x", num(named("horizontal"))!], named("vertical") && ["y", num(named("vertical"))!]]);
      case "EdgeInsets.only":
      case "EdgeInsetsDirectional.only":
        return call("Insets", [
          ["top", num(named("top"))!],
          ["right", num(named("right") ?? named("end"))!],
          ["bottom", num(named("bottom"))!],
          ["left", num(named("left") ?? named("start"))!],
        ]);
      case "EdgeInsets.fromLTRB": {
        const [l, t, r, b] = e.pos.map(num);
        return call("Insets", [["top", t!], ["right", r!], ["bottom", b!], ["left", l!]]);
      }
    }
    throw new Refuse(d, `${name ?? "This"}: padding must be EdgeInsets.all, .symmetric, .only or .fromLTRB.`);
  }

  /** Padding all round: a spacing token with that value, else Insets of the number (exact either way). */
  spaceOrInsets(n: number): string {
    const same = this.theme.sizes("spacing").find(([, value]) => value === n);
    return same ? `Space.${same[0]}` : `Insets(x: ${n}, y: ${n})`;
  }

  /** A radius: a Radius token, or Corners(...) for corners of their own (uniform: a field's, one number). */
  radius(d: D, ctx: Ctx, uniform = false): string {
    const e = unconst(d);
    let n = numberOf(e);
    if (n === undefined && e.k === "call") {
      const name = calleeName(e.callee);
      if (name === "BorderRadius.circular" || name === "Radius.circular") n = numberOf(e.pos[0]);
      else if (name === "BorderRadius.all" && e.pos[0]) return this.radius(e.pos[0], ctx, uniform);
      else if (name === "BorderRadius.only" || name === "BorderRadius.vertical" || name === "BorderRadius.horizontal") {
        const corners: [string, number][] = [];
        for (const [key, value] of e.named) {
          const r = this.radiusNumber(value);
          if (r === undefined) throw new Refuse(value, `${name}'s ${key} must be Radius.circular(n).`);
          corners.push([key, r]);
        }
        const values = corners.map(([, r]) => r);
        const whole = name === "BorderRadius.only" ? corners.length === 4 : corners.length === 2;
        if (whole && values.every((r) => r === values[0])) n = values[0];
        else if (uniform) {
          n = Math.max(0, ...values);
          ctx.note(d, "approximated", `${name}: a field's corners are rounded the same in Duet (${n}).`);
        } else
          return call(
            "Corners",
            corners.map(([key, r]) => [key, r >= 999 ? "Radius.full" : this.size("radii", r, d, ctx, "Radius")]),
          );
      }
    }
    if (n === undefined) throw new Refuse(d, "A radius must be BorderRadius.circular(n).");
    if (n >= 999) return "Radius.full";
    return this.size("radii", n, d, ctx, "Radius");
  }

  /** Offset(dx, dy) (or Offset.zero) as two numbers. */
  offset(d: D | undefined): [number, number] | undefined {
    if (!d) return [0, 0];
    const e = unconst(d);
    if (e.k === "member" && calleeName(e) === "Offset.zero") return [0, 0];
    if (e.k === "call" && calleeName(e.callee) === "Offset") {
      const x = evalNumber(e.pos[0]), y = evalNumber(e.pos[1]);
      if (x !== undefined && y !== undefined) return [x, y];
    }
    return undefined;
  }

  /** BoxShadow(...)/Shadow(...) as Duet's BoxShadow; a list as a list of them. */
  shadows(d: D, ctx: Ctx, text = false): string {
    const list = unconst(d);
    const items = list.k === "list" ? (list.items as D[]) : [list];
    const kind = text ? "Shadow" : "BoxShadow";
    const out = items.map((item) => {
      const f = unconst(item);
      if (f.k !== "call" || !["Shadow", "BoxShadow"].includes(calleeName(f.callee) ?? ""))
        throw new Refuse(item, `${text ? "shadows" : "boxShadow"} must be a list of ${kind}(color:, blurRadius:, offset:${text ? "" : ", spreadRadius:"}).`);
      const number = (key: string) => {
        const value = named(f, key);
        if (!value) return undefined;
        const n = evalNumber(value);
        if (n === undefined) throw new Refuse(value, `${kind}'s ${key} must be a number.`);
        return n;
      };
      const offset = this.offset(named(f, "offset"));
      if (!offset) throw new Refuse(named(f, "offset")!, `${kind}'s offset must be Offset(dx, dy).`);
      const color = named(f, "color");
      const blur = number("blurRadius") ?? 0;
      const spread = number("spreadRadius") ?? 0;
      if (named(f, "blurStyle")) ctx.note(named(f, "blurStyle")!, "approximated", "BoxShadow's blurStyle: Duet's shadows are BlurStyle.normal.");
      return call("BoxShadow", [
        ["color", color ? this.color(color, ctx) : this.colorToken(materialColor("black")!, f, ctx)],
        blur && ["blur", String(blur)],
        offset[0] && ["x", String(offset[0])],
        offset[1] && ["y", String(offset[1])],
        spread && ["spread", String(spread)],
      ]);
    });
    if (!out.length) return "[]";
    return out.length === 1 ? out[0] : `[${out.join(", ")}]`;
  }

  /** Border.all / Border(top:, ...) / Border.symmetric / BorderDirectional as Duet's Border. */
  border(d: D, ctx: Ctx): string {
    const b = unconst(d);
    const name = b.k === "call" ? calleeName(b.callee) : undefined;
    if (b.k !== "call") throw new Refuse(d, "A border must be Border.all(color:, width:) or Border(top:, bottom:, ...).");
    if (name === "Border.all") {
      const width = named(b, "width");
      const bc = named(b, "color");
      return call("Border", [["width", width ? this.expr(width, ctx) : "1"], ["color", bc ? this.color(bc, ctx) : "Color.border"]]);
    }
    if (name === "Border.fromBorderSide" && b.pos[0]) return this.borderSide(b.pos[0], ctx);
    const sides: [string, D][] = [];
    if (name === "Border" || name === "BorderDirectional") {
      for (const [key, value] of b.named) {
        const side = ({ top: "top", bottom: "bottom", left: "left", right: "right", start: "left", end: "right" } as Record<string, string>)[key];
        if (!side) throw new Refuse(value, `${name}'s ${key} isn't a side.`);
        sides.push([side, value]);
      }
      if (name === "BorderDirectional") ctx.note(d, "approximated", "BorderDirectional: start is the left and end the right in Duet, in either text direction.");
    } else if (name === "Border.symmetric") {
      for (const [key, value] of b.named) {
        if (key === "vertical") sides.push(["left", value], ["right", value]);
        else if (key === "horizontal") sides.push(["top", value], ["bottom", value]);
        else throw new Refuse(value, `Border.symmetric's ${key} isn't vertical or horizontal.`);
      }
    } else throw new Refuse(d, "A border must be Border.all(color:, width:) or Border(top:, bottom:, ...).");
    const drawn = sides.filter(([, side]) => !(unconst(side).k === "member" && calleeName(unconst(side)) === "BorderSide.none"));
    if (!drawn.length) return call("Border", [["width", "0"], ["color", "Color.border"]]);
    const looks = drawn.map(([, side]) => this.borderSide(side, ctx));
    if (looks.some((look) => look !== looks[0]))
      ctx.note(d, "approximated", "A border's sides differ in colour or width: Duet draws every side it names like the first.");
    const base = looks[0].replace(/\)$/, "");
    const names = [...new Set(drawn.map(([side]) => side))];
    return base + ", " + names.map((side) => `${side}: true`).join(", ") + ")";
  }

  radiusNumber(d: D): number | undefined {
    const e = unconst(d);
    if (e.k === "call" && calleeName(e.callee) === "Radius.circular") return numberOf(e.pos[0]);
    return numberOf(e);
  }

  color(d: D, ctx: Ctx): string {
    const e = unconst(d);
    if (e.k === "cond") return `${this.expr(e.c, ctx)} ? ${this.color(e.y, ctx)} : ${this.color(e.n, ctx)}`;
    const flutter = flutterColor(e);
    if (flutter) return this.colorToken(flutter, d, ctx);
    // A theme colour made see-through: a token of its own, light and dark, at that opacity.
    if (e.k === "call" && e.callee.k === "member" && OPACITY.has(e.callee.name)) {
      const base = this.color(e.callee.target, ctx);
      const role = /^Color\.([A-Za-z0-9]+)$/.exec(base)?.[1];
      const hex = role && this.theme.palette()[role];
      const alpha = opacityOf(e);
      if (!hex || alpha === undefined) throw new Refuse(d, `${e.callee.name} needs a number, on a colour of the theme's.`);
      const dark = this.theme.darkPalette()[role] ?? this.theme.scheme?.dark?.[(Object.entries(DUET_OF_M3).find(([, duet]) => duet === role)?.[0] ?? role) as M3Role];
      return this.colorToken({ hex, alpha, name: `${role}${Math.round(alpha * 100)}` }, d, ctx, dark);
    }
    if (e.k === "id" && ctx.cls.options.some((option) => option.name === e.name && option.kind === "color")) return this.expr(e, ctx);
    const value = this.expr(e, ctx);
    if (!/^(Color\.|options\.|state\.)/.test(value)) throw new Refuse(d, "A colour must be a Theme.of(context).colorScheme role, Colors.…, or Color(0x…).");
    return value;
  }

  /** A Flutter colour as the project's colour token, saying how it differs when it does. */
  colorToken(color: FlutterColor, d: { from: number }, ctx: Ctx, dark?: string): string {
    const { token, near } = this.theme.color(color, dark);
    if (near) ctx.note(d, "approximated", `This colour is ${near}: the project has 24 colours of its own already.`);
    return token;
  }

  fontSize(d: D, ctx: Ctx): string {
    // strong ? 18 : 15: a size each way.
    const c = unconst(d);
    if (c.k === "cond") return `${this.expr(c.c, ctx)} ? ${this.fontSize(c.y, ctx)} : ${this.fontSize(c.n, ctx)}`;
    const n = numberOf(d);
    if (n === undefined) throw new Refuse(d, "fontSize must be a number.");
    return this.size("fontSizes", n, d, ctx, "fontSize");
  }

  /** A fontWeight as Duet writes it: FontWeight.bold, or one each way of a condition. */
  weight(d: D, ctx: Ctx): string {
    const e = unconst(d);
    if (e.k === "cond") return `${this.expr(e.c, ctx)} ? ${this.weight(e.y, ctx)} : ${this.weight(e.n, ctx)}`;
    return `FontWeight.${this.fontWeight(d, ctx)}`;
  }

  fontWeight(d: D, ctx: Ctx): string {
    const e = unconst(d);
    if (e.k === "member" && e.target.k === "id" && e.target.name === "FontWeight") {
      const found = FONT_WEIGHTS[e.name];
      if (!found) throw new Refuse(d, `FontWeight.${e.name} has no Duet equivalent.`);
      if (!found[1]) ctx.note(d, "approximated", `FontWeight.${e.name} is FontWeight.${found[0]}.`);
      return found[0];
    }
    throw new Refuse(d, "fontWeight must be FontWeight.w400…w900, normal or bold.");
  }

  /**
   * Icons.<name> as Duet draws the same glyph: a curated icon where it is
   * exactly that one (Icons.plus for Icons.add, which follows the project's
   * icon library), else Material's own by its name (MaterialIcons.local_pizza).
   */
  icon(d: Extract<D, { k: "member" }>, ctx: Ctx): string {
    const name = d.name;
    const curated = CURATED.get(name);
    if (curated) return `Icons.${curated}`;
    if (MATERIAL_ICONS.has(name)) return `MaterialIcons.${name}`;
    // Rounded and sharp: the web draws Material's filled and outlined styles only.
    const variant = /^(.+)_(rounded|sharp)$/.exec(name);
    if (variant && (CURATED.has(variant[1]) || MATERIAL_ICONS.has(variant[1]))) {
      ctx.note(d, "approximated", `Icons.${name}: Duet draws Material's filled and outlined icons, so it is Icons.${variant[1]}, its square-cornered twin.`);
      return CURATED.has(variant[1]) ? `Icons.${CURATED.get(variant[1])}` : `MaterialIcons.${variant[1]}`;
    }
    const near = nearIcons(name);
    throw new Refuse(d, `Icons.${name} isn't one of Material's icons Duet draws.${near.length ? ` Nearest: ${near.map((n) => `Icons.${n}`).join(", ")}.` : ""}`);
  }

  /** A TextStyle, a textTheme style, or one copied with changes: Text's arguments. */
  textStyle(d: D, ctx: Ctx): Entry[] {
    const e = unconst(d.k === "notnull" ? d.child : d);
    const out = new Map<string, string>();
    const apply = (entries: [string, D][], widget: string) => {
      for (const [key, value] of entries) {
        switch (key) {
          case "fontSize":
            out.set("size", this.fontSize(value, ctx));
            break;
          case "fontWeight":
            out.set("weight", this.weight(value, ctx));
            break;
          case "color":
            out.set("color", this.color(value, ctx));
            break;
          case "fontStyle":
            out.set("fontStyle", this.expr(value, ctx));
            break;
          case "letterSpacing":
            out.set("letterSpacing", this.expr(value, ctx));
            break;
          case "height":
            out.set("lineHeight", this.expr(value, ctx));
            break;
          case "decoration":
            out.set("decoration", this.expr(value, ctx));
            break;
          case "fontFamily":
            out.set("fontFamily", this.expr(value, ctx));
            break;
          case "shadows":
            out.set("shadow", this.shadows(value, ctx, true));
            break;
          case "decorationColor":
            out.set("decorationColor", this.color(value, ctx));
            break;
          case "decorationStyle":
            out.set("decorationStyle", this.expr(value, ctx));
            break;
          case "decorationThickness":
            out.set("decorationThickness", this.expr(value, ctx));
            break;
          case "wordSpacing":
            out.set("wordSpacing", this.expr(value, ctx));
            break;
          case "backgroundColor":
            out.set("background", this.color(value, ctx));
            break;
          case "overflow":
            out.set("overflow", this.expr(value, ctx));
            break;
          case "leadingDistribution":
          case "textBaseline":
          case "fontFeatures":
          case "fontVariations":
          case "fontFamilyFallback":
          case "package":
          case "inherit":
          case "debugLabel":
          case "locale":
            break;
          default:
            ctx.note(value, "refused", `${widget}'s ${key}: Duet has no equivalent.`);
        }
      }
    };
    if (e.k === "call" && calleeName(e.callee) === "TextStyle") {
      apply(e.named, "TextStyle");
      return [...out];
    }
    // GoogleFonts.lato(fontSize: …) or GoogleFonts.getFont('Lato', …): a TextStyle in that family.
    const google = e.k === "call" ? googleFont(e) : undefined;
    if (e.k === "call" && google) {
      out.set("fontFamily", quote(google));
      const textStyle = named(e, "textStyle");
      if (textStyle) for (const [key, value] of this.textStyle(textStyle, ctx)) out.set(key, value);
      apply(e.named.filter(([key]) => key !== "textStyle"), "GoogleFonts");
      return [...out];
    }
    if (e.k === "call" && e.callee.k === "member" && e.callee.name === "copyWith") {
      const base = this.textStyle(e.callee.target, ctx);
      for (const [key, value] of base) out.set(key, value);
      apply(e.named, "copyWith");
      return [...out];
    }
    const theme = themePath(e, ctx);
    if (theme && theme[0] === "textTheme" && theme.length === 2) {
      const style = M3_TYPE[theme[1]];
      if (!style) throw new Refuse(d, `textTheme.${theme[1]} isn't a Material 3 text style.`);
      out.set("size", this.size("fontSizes", style[0], d, ctx, `textTheme.${theme[1]}`));
      if (style[1] !== "regular") out.set("weight", `FontWeight.${style[1]}`);
      return [...out];
    }
    if (e.k === "id") {
      const local = ctx.locals.get(e.name);
      if (local) return this.textStyle(local.d, local.ctx);
    }
    throw new Refuse(d, "A style must be TextStyle(...) or Theme.of(context).textTheme.<style>, optionally .copyWith(...).");
  }

  // --- widgets

  widget(d: D, ctx: Ctx): string {
    if (ctx.cell !== undefined) {
      const inner = ctx.child();
      inner.cell = undefined;
      // A grid's cell: its childAspectRatio, or "height:" and mainAxisExtent.
      if (ctx.cell.startsWith("height:")) return call("Box", [["height", ctx.cell.slice(7)], ["child", this.widget(d, inner)]]);
      return call("Box", [["aspectRatio", ctx.cell], ["child", this.widget(d, inner)]]);
    }
    try {
      return this.widgetOrThrow(d, ctx);
    } catch (error) {
      if (!(error instanceof Refuse)) throw error;
      ctx.note(error.at, "refused", error.message);
      return "Empty()";
    }
  }

  widgetOrThrow(d: D, ctx: Ctx): string {
    const e = unconst(d);
    if (e.k === "cond") {
      // cart.count > 0 ? FloatingActionButton(…) : null: shown only when it's so.
      const none = (b: D) => unconst(b).k === "null";
      if (none(e.n) && !none(e.y)) return call("If", [["condition", this.expr(e.c, ctx)], ["then", this.widget(e.y, ctx)]]);
      if (none(e.y) && !none(e.n)) return call("If", [["condition", `!(${this.expr(e.c, ctx)})`], ["then", this.widget(e.n, ctx)]]);
      return call("If", [["condition", this.expr(e.c, ctx)], ["then", this.widget(e.y, ctx)], ["else", this.widget(e.n, ctx)]]);
    }
    if (e.k === "notnull") return this.widget(e.child, ctx);
    if (e.k === "id") {
      const local = ctx.locals.get(e.name);
      if (local) return this.widget(local.d, local.ctx);
      const getter = this.method(e.name, ctx);
      if (getter?.kind === "getter" && getter.body) return this.widget(this.returned(getter.body, ctx, e), ctx);
    }
    if (e.k === "member" && e.target.k === "id" && e.target.name === "widget")
      throw new Refuse(e, `widget.${e.name}: a widget passed in. Pass data instead, and build the widget here.`);
    if (e.k !== "call") throw new Refuse(d, "A widget must be a constructor call, like Text('Hi').");
    const name = calleeName(e.callee);
    if (!name) throw new Refuse(d, "A widget must be a constructor call, like Text('Hi').");
    // A helper method that returns a widget: _buildHeader(...).
    if (e.callee.k === "id") {
      const method = this.method(e.callee.name, ctx);
      if (method?.body) {
        const inner = this.bind(method, e, ctx);
        return this.widgetFromBody(method.body, inner, e);
      }
    }
    const handler = WIDGETS[name];
    if (handler) return handler.call(this, new Args(e, ctx, name), ctx);
    const component = this.classes.get(name);
    if (component && component.role === "component") return this.componentUse(component, e, ctx);
    if (component && component.role === "inline") return this.inlineUse(component, e, ctx);
    if (component && component.role === "page")
      throw new Refuse(d, `${name} is a page: navigate to it (context.go('${component.path}')) rather than putting it inside another.`);
    throw new Refuse(d, `${name}: not a widget Duet has. ${SUGGEST[name] ?? ""}`.trim());
  }

  /** A build or helper body's widget: its return, with if/return pairs as If. */
  widgetFromBody(body: D | Stmt[], ctx: Ctx, at: At): string {
    if (!Array.isArray(body)) return this.widget(body, ctx);
    const run = (stmts: Stmt[]): string | undefined => {
      for (let i = 0; i < stmts.length; i++) {
        const stmt = stmts[i];
        if (stmt.s === "var") {
          const data = stmt.init && this.dataCall(stmt.init, ctx, stmt.name);
          if (data) ctx.scope.set(stmt.name, data);
          else if (stmt.init) ctx.locals.set(stmt.name, { d: stmt.init, ctx: ctx.child() });
          continue;
        }
        if (stmt.s === "if" && ctx.snapshot && mentions(stmt.c, ctx.snapshot.param)) {
          ctx.note(stmt, "approximated", "The loading and error branches are Duet's own: it shows the page once its data has loaded.");
          continue;
        }
        if (stmt.s === "return") {
          if (!stmt.e) throw new Refuse(stmt, "A build must return a widget.");
          return this.widget(stmt.e, ctx);
        }
        if (stmt.s === "if" && stmt.c.k === "bool" && stmt.c.value) {
          const inner = run(stmt.then);
          if (inner) return inner;
          continue;
        }
        if (stmt.s === "if") {
          const yes = run(stmt.then);
          const no = stmt.else ? run(stmt.else) : run(stmts.slice(i + 1));
          if (!yes || !no) throw new Refuse(stmt, "Each branch of an if in build must return a widget.");
          return call("If", [["condition", this.expr(stmt.c, ctx)], ["then", yes], ["else", no]]);
        }
        throw new Refuse(stmt, stmt.s === "unsupported" ? `${stmt.what} in build: build only declares values and returns a widget.` : "A statement in build: build only declares values and returns a widget.");
      }
      return undefined;
    };
    const out = run(body);
    if (!out) throw new Refuse(at, "This build doesn't return a widget.");
    return out;
  }

  /** The value a getter or helper returns. */
  returned(body: D | Stmt[], ctx: Ctx, at: At): D {
    if (!Array.isArray(body)) return body;
    for (const stmt of body) {
      if (stmt.s === "var" && stmt.init) ctx.locals.set(stmt.name, { d: stmt.init, ctx: ctx.child() });
      else if (stmt.s === "return" && stmt.e) return stmt.e;
      else throw new Refuse(stmt, "A helper with statements: Duet can only use one that declares values and returns.");
    }
    throw new Refuse(at, "This helper doesn't return anything.");
  }

  method(name: string, ctx: Ctx): Member | undefined {
    const classes = [ctx.cls.state, ctx.cls.decl].filter((decl): decl is ClassDecl => Boolean(decl));
    for (const decl of classes) {
      const found = decl.members.find((member) => (member.kind === "method" || member.kind === "getter") && member.name === name && member.name !== "build");
      if (found) return found;
    }
    return undefined;
  }

  /** A helper's context: its parameters bound to the call's arguments. */
  bind(method: Member, d: Extract<D, { k: "call" }>, ctx: Ctx): Ctx {
    const inner = ctx.child();
    method.params.forEach((param, i) => {
      const arg = d.named.find(([key]) => key === param.name)?.[1] ?? d.pos[i] ?? param.init;
      if (arg) inner.locals.set(param.name, { d: arg, ctx });
      else inner.locals.delete(param.name);
    });
    return inner;
  }

  children(d: D | undefined, ctx: Ctx): string {
    if (!d) return "[]";
    const e = unconst(d);
    const mapped = this.mappedList(e, ctx);
    if (mapped) return `[${mapped}]`;
    if (e.k !== "list") throw new Refuse(d, "children must be a list [...] or items.map((item) => ...).toList().");
    // RadioListTiles side by side: one RadioGroup.
    const out: string[] = [];
    let run: Extract<D, { k: "call" }>[] = [];
    const flush = () => {
      if (!run.length) return;
      try {
        out.push(this.radioGroup(run, ctx));
      } catch (error) {
        if (!(error instanceof Refuse)) throw error;
        ctx.note(error.at, "refused", error.message);
      }
      run = [];
    };
    for (const item of e.items) {
      const u = item.k === "if" || item.k === "for" || item.k === "spread" ? undefined : unconst(item as D);
      if (u?.k === "call" && calleeName(u.callee) === "RadioListTile") {
        run.push(u);
        continue;
      }
      flush();
      out.push(this.element(item, ctx));
    }
    flush();
    return `[${out.join(", ")}]`;
  }

  element(item: El, ctx: Ctx): string {
    if (item.k === "if") {
      // if (x) ...[a, b]: several widgets, one branch.
      const one = (el: El) => {
        const isList = el.k === "spread" && unconst(el.child).k === "list";
        const out = this.element(el, ctx);
        return isList ? call("Column", [["children", `[${out}]`]]) : out;
      };
      try {
        return call("If", [["condition", this.expr(item.c, ctx)], ["then", one(item.then)], item.else && ["else", one(item.else)]]);
      } catch (error) {
        if (!(error instanceof Refuse)) throw error;
        ctx.note(error.at, "refused", error.message);
        return "Empty()";
      }
    }
    if (item.k === "for" && item.count) return this.countEach(item.name, item.count, item.body, ctx, item);
    if (item.k === "for") return this.forEach(item.items, item.name, item.body, ctx, item);
    if (item.k === "spread") {
      const spread = unconst(item.child);
      if (spread.k === "list") return spread.items.map((inner) => this.element(inner, ctx)).join(", ");
      const mapped = this.mappedList(spread, ctx);
      if (mapped) return mapped;
      ctx.note(item, "refused", "A spread (...) of something other than items.map((item) => widget).");
      return "Empty()";
    }
    return this.widget(item, ctx);
  }

  /** items.map((item) => widget).toList(), as a ForEach. */
  mappedList(e: D, ctx: Ctx): string | undefined {
    let m = e;
    if (m.k === "call" && m.callee.k === "member" && m.callee.name === "toList" && m.pos.length === 0) m = m.callee.target;
    if (m.k === "call" && m.callee.k === "member" && m.callee.name === "map" && m.pos[0]?.k === "fn") {
      const fn = m.pos[0];
      if (fn.params.length !== 1) return undefined;
      return this.forEach(m.callee.target, fn.params[0], fn.body, ctx, m);
    }
    return undefined;
  }

  forEach(items: D, name: string, body: El | Stmt[], ctx: Ctx, at: At): string {
    try {
      const list = this.expr(items, ctx);
      const inner = ctx.child();
      const as = name === "_" ? "item" : name;
      inner.scope.set(name, as);
      const listType = this.typeOf(list, ctx);
      if (listType?.endsWith("[]")) this.types.set(as, listType.slice(0, -2));
      const several = !Array.isArray(body) && (body as El).k === "spread" && unconst(((body as El) as { child: D }).child).k === "list";
      let child = Array.isArray(body) ? this.widgetFromBody(body, inner, at) : this.element(body as El, inner);
      // for (…) ...[a, b]: several widgets an item.
      if (several) child = call("Column", [["children", `[${child}]`]]);
      return call("ForEach", [["items", list], ["as", quote(as)], ["child", child]]);
    } catch (error) {
      if (!(error instanceof Refuse)) throw error;
      ctx.note(error.at, "refused", error.message);
      return "Empty()";
    }
  }

  /**
   * for (var i = 0; i < n; i++) W: a ForEach over the numbers it counts
   * (n written out, up to 100), or over a list's places (i < items.length),
   * items[i] being its item.
   */
  countEach(name: string, count: { start: D; cond: D; step: string }, body: El, ctx: Ctx, at: At): string {
    try {
      if (!new RegExp(`^(${name}\\+\\+|\\+\\+${name}|${name}\\+=1)$`).test(count.step))
        throw new Refuse(at, `A counting for in a list goes up by one: for (var ${name} = 0; ${name} < n; ${name}++).`);
      const start = numberOf(count.start);
      const c = unconst(count.cond);
      const bound = c.k === "bin" && (c.op === "<" || c.op === "<=") && unconst(c.l).k === "id" && (unconst(c.l) as { name: string }).name === name ? c : undefined;
      if (start === undefined || !Number.isInteger(start) || !bound) throw new Refuse(count.cond, `A counting for in a list counts from a whole number while ${name} < a number or a list's length.`);
      const limit = unconst(bound.r);
      if (start === 0 && bound.op === "<" && limit.k === "member" && limit.name === "length") {
        // Over a list's places: i is the index, items[i] the item.
        const list = this.expr(limit.target, ctx);
        const inner = ctx.child();
        inner.itemOf = { list, index: name, item: "item" };
        inner.scope.set(name, "index");
        const listType = this.typeOf(list, ctx);
        if (listType?.endsWith("[]")) this.types.set("item", listType.slice(0, -2));
        const child = this.element(body, inner);
        const usesIndex = /\bindex\b/.test(child.replace(/"(?:[^"\\]|\\.)*"/g, (text) => (text.match(/\$\{[^}]*\}/g) ?? []).join(" ")));
        return call("ForEach", [["items", list], ["as", '"item"'], usesIndex && ["indexAs", '"index"'], ["child", child]]);
      }
      const end = numberOf(bound.r);
      const last = end === undefined ? undefined : bound.op === "<" ? end - 1 : end;
      if (last === undefined || !Number.isInteger(last) || last - start + 1 > 100)
        throw new Refuse(bound.r, `A counting for in a list goes up to a whole number (100 items at most) or a list's length.`);
      const inner = ctx.child();
      inner.scope.set(name, name);
      const numbers = last >= start ? Array.from({ length: last - start + 1 }, (_, i) => start + i) : [];
      return call("ForEach", [["items", `[${numbers.join(", ")}]`], ["as", quote(name)], ["child", this.element(body, inner)]]);
    } catch (error) {
      if (!(error instanceof Refuse)) throw error;
      ctx.note(error.at, "refused", error.message);
      return "Empty()";
    }
  }

  /** itemCount: list.length, itemBuilder: (context, i) => W(list[i]): a ForEach. */
  builder(args: Args, ctx: Ctx, what: string, separator?: Extract<D, { k: "fn" }>, horizontal?: boolean): string {
    const count = args.get("itemCount");
    const build = args.get("itemBuilder");
    if (!count || !build || build.k !== "fn" || build.params.length !== 2)
      throw new Refuse(args.call, `${what} needs itemCount: items.length and itemBuilder: (context, index) => ….`);
    const c = unconst(count);
    // A fixed count (itemCount: 4): the indices themselves are the list.
    const fixed = numberOf(count);
    if ((c.k !== "member" || c.name !== "length") && !(fixed !== undefined && Number.isInteger(fixed) && fixed >= 0 && fixed <= 100))
      throw new Refuse(count, "itemCount must be a list's length (items.length) or a whole number up to 100.");
    const list = fixed !== undefined && (c.k !== "member" || c.name !== "length") ? `[${Array.from({ length: fixed }, (_, i) => i).join(", ")}]` : this.expr((c as Extract<D, { k: "member" }>).target, ctx);
    const inner = ctx.child();
    const index = build.params[1];
    inner.itemOf = { list, index, item: "item" };
    inner.scope.set(index, "index");
    const listType = this.typeOf(list, ctx);
    if (listType?.endsWith("[]")) this.types.set("item", listType.slice(0, -2));
    let child = Array.isArray(build.body) ? this.widgetFromBody(build.body, inner, build) : this.widget(build.body, inner);
    if (separator) {
      // ListView.separated: the separator above each item but the first (separator i sits after item i).
      const between = ctx.child();
      between.itemOf = inner.itemOf;
      if (separator.params[1]) between.scope.set(separator.params[1], "(index - 1)");
      const line = Array.isArray(separator.body) ? this.widgetFromBody(separator.body, between, separator) : this.widget(separator.body, between);
      child = call(horizontal ? "Row" : "Column", [["crossAxisAlignment", "CrossAxisAlignment.stretch"], ["children", `[${call("If", [["condition", "index > 0"], ["then", line]])}, ${child}]`]]);
    }
    // index outside strings, or inside one's ${…}.
    const usesIndex = /\bindex\b/.test(child.replace(/"(?:[^"\\]|\\.)*"/g, (text) => (text.match(/\$\{[^}]*\}/g) ?? []).join(" ")));
    return call("ForEach", [["items", list], ["as", '"item"'], usesIndex && ["indexAs", '"index"'], ["child", child]]);
  }

  /** An inline widget's build, its fields bound to this call's arguments. */
  inlineUse(info: ClassInfo, d: Extract<D, { k: "call" }>, ctx: Ctx): string {
    if (ctx.depth > 8) throw new Refuse(d, `${info.decl.name} uses itself: Duet can't write that in place.`);
    const inner = new Ctx(this, info, info.decl.file);
    inner.depth = ctx.depth + 1;
    const ctor = info.decl.members.find((member) => member.kind === "constructor");
    const positional = (ctor?.params ?? []).filter((param) => !d.named.some(([key]) => key === param.name));
    let next = 0;
    for (const field of info.decl.members) {
      if (field.kind !== "field" || field.isStatic) continue;
      const param = ctor?.params.find((p) => p.name === field.name);
      let arg = d.named.find(([key]) => key === field.name)?.[1];
      if (!arg && param && positional.includes(param) && next < d.pos.length && !d.named.some(([key]) => key === field.name)) {
        // Positional parameters come first in the constructor, in order.
        const index = ctor!.params.indexOf(param);
        if (index < d.pos.length) {
          arg = d.pos[index];
          next++;
        }
      }
      if (arg) inner.locals.set(field.name, { d: arg, ctx });
      else if (param?.init) inner.locals.set(field.name, { d: param.init, ctx: inner });
      else if (field.init) inner.locals.set(field.name, { d: field.init, ctx: inner });
      else inner.locals.set(field.name, { d: { k: "null", from: d.from, to: d.to }, ctx });
    }
    for (const [key, value] of d.named)
      if (key !== "key" && !info.decl.members.some((member) => member.kind === "field" && member.name === key)) ctx.note(value, "refused", `${info.decl.name} has no field ${key}.`);
    const build = info.decl.members.find((member) => member.kind === "method" && member.name === "build");
    if (!build?.body) throw new Refuse(d, `${info.decl.name} has no build method.`);
    return this.widgetFromBody(build.body, inner, build);
  }

  /** Where a name leads, through locals: the expression it stands for. */
  resolve(d: D, ctx: Ctx): { d: D; ctx: Ctx } {
    let e = unconst(d);
    let at = ctx;
    for (let i = 0; i < 20; i++) {
      if (e.k === "id" && at.locals.has(e.name)) {
        const local = at.locals.get(e.name)!;
        e = unconst(local.d);
        at = local.ctx;
      } else if (e.k === "member" && e.target.k === "id" && e.target.name === "widget" && at.cls.role === "inline" && at.locals.has(e.name)) {
        const local = at.locals.get(e.name)!;
        e = unconst(local.d);
        at = local.ctx;
      } else break;
    }
    return { d: e, ctx: at };
  }

  componentUse(component: ClassInfo, d: Extract<D, { k: "call" }>, ctx: Ctx): string {
    if (d.pos.length) throw new Refuse(d, `${component.decl.name} takes named arguments only (${component.options.map((option) => option.name).join(", ")}:).`);
    const entries: Entry[] = [];
    for (const [key, value] of d.named) {
      if (key === "key") continue;
      const option = component.options.find((o) => o.name === key);
      if (!option) {
        ctx.note(value, "refused", `${component.decl.name} has no field ${key}.`);
        continue;
      }
      try {
        entries.push([key, option.kind === "action" ? this.action(value, ctx) : option.kind === "color" ? this.color(value, ctx) : this.expr(value, ctx)]);
      } catch (error) {
        if (!(error instanceof Refuse)) throw error;
        ctx.note(error.at, "refused", error.message);
      }
    }
    return call(component.duetName, entries);
  }

  // --- actions

  /**
   * A RefreshIndicator's onRefresh: Refetch for each piece of the store's
   * data it asks for again (_menu = Tenant.menu(…), or the field holding
   * it); an empty one refetches all the page's data.
   */
  refreshAction(d: D, ctx: Ctx): string {
    const names: string[] = [];
    const add = (source: D) => {
      try {
        const name = this.dataCall(source, ctx);
        if (name && !names.includes(name)) names.push(name);
        return Boolean(name);
      } catch (error) {
        if (!(error instanceof Refuse)) throw error;
        return false;
      }
    };
    const walk = (value: unknown) => {
      if (!value || typeof value !== "object") return;
      const node = value as D;
      if (node.k === "call" && add(node)) return;
      if (node.k === "id" && ctx.cls.state) {
        const field = ctx.cls.state.members.find((member) => member.kind === "field" && member.name === node.name);
        if (field?.init && add(field.init)) return;
      }
      for (const child of Object.values(value)) walk(child);
    };
    walk(d);
    const refetch = (list: string[]) => list.map((name) => call("Refetch", [["data", quote(name)]]));
    const e = unconst(d);
    const empty = e.k === "fn" && Array.isArray(e.body) && e.body.length === 0;
    if (!names.length && !empty) {
      try {
        return this.action(d, ctx);
      } catch (error) {
        if (!(error instanceof Refuse)) throw error;
        ctx.note(error.at, "approximated", `onRefresh: ${error.message} Pulled, it refetches the page's data instead.`);
      }
    }
    const all = refetch(names.length ? names : ctx.cls.imports.map((item) => item.name));
    if (!names.length && !all.length) return "Actions(actions: [])";
    return all.length === 1 ? all[0] : `Actions(actions: [${all.join(", ")}])`;
  }

  /** A button's onPressed: its onTap, or disabled when it's null, or both for cond ? () => … : null. */
  callback(d: D | undefined, ctx: Ctx): Entry[] {
    try {
      return this.callbackOrThrow(d, ctx);
    } catch (error) {
      if (!(error instanceof Refuse)) throw error;
      // Said once, as the refusal: the button keeps an onTap that does nothing.
      ctx.note(error.at, "refused", error.message);
      return [["onTap", "Actions(actions: [])"]];
    }
  }

  callbackOrThrow(d: D | undefined, ctx: Ctx): Entry[] {
    if (!d) return [["disabled", "true"]];
    const { d: e, ctx: at } = this.resolve(d, ctx);
    if (e.k === "null") return [["disabled", "true"]];
    if (e.k === "cond") {
      const yes = this.resolve(e.y, at).d;
      const no = this.resolve(e.n, at).d;
      if (no.k === "null") return [["onTap", this.action(e.y, at)], ["disabled", `!(${this.expr(e.c, at)})`]];
      if (yes.k === "null") return [["onTap", this.action(e.n, at)], ["disabled", this.expr(e.c, at)]];
    }
    return [["onTap", this.action(d, ctx)]];
  }

  action(d: D, ctx: Ctx): string {
    const e = unconst(d);
    if (e.k === "fn") {
      if (e.params.length) {
        const inner = ctx.child();
        for (const param of e.params) inner.scope.set(param, "__param__");
        return this.actions(Array.isArray(e.body) ? e.body : [{ s: "expr", e: e.body, from: e.body.from, to: e.body.to }], inner, e);
      }
      return this.actions(Array.isArray(e.body) ? e.body : [{ s: "expr", e: e.body, from: e.body.from, to: e.body.to }], ctx, e);
    }
    if (e.k === "id") {
      const method = this.method(e.name, ctx);
      if (method?.body) return this.actions(Array.isArray(method.body) ? method.body : [{ s: "expr", e: method.body, from: method.body.from, to: method.body.to }], ctx, e);
      if (ctx.cls.options.some((option) => option.name === e.name && option.kind === "action")) return `options.${e.name}`;
      const local = ctx.locals.get(e.name);
      if (local) return this.action(local.d, local.ctx);
    }
    if (e.k === "member" && e.target.k === "id" && e.target.name === "widget" && ctx.cls.options.some((option) => option.name === e.name && option.kind === "action"))
      return `options.${e.name}`;
    if (e.k === "member" && e.target.k === "id" && e.target.name === "widget" && ctx.locals.has(e.name)) {
      const local = ctx.locals.get(e.name)!;
      return this.action(local.d, local.ctx);
    }
    throw new Refuse(d, "A callback must be a function, () => … or () { … }, or a method of this class.");
  }

  actions(stmts: Stmt[], ctx: Ctx, at: At): string {
    const out: string[] = [];
    const folded = this.folded;
    for (let i = 0; i < stmts.length; i++) {
      const stmt = stmts[i];
      // final picked = await showDatePicker(…); if (picked != null) setState(() => _date = picked);
      if (stmt.s === "var" && stmt.init) {
        let init = unconst(stmt.init);
        if (init.k === "unary" && init.op === "await") init = unconst(init.child);
        if (init.k === "call" && PICKERS.has(calleeName(init.callee) ?? "")) {
          const { action, used } = this.pickerAction(init, stmt.name, stmts.slice(i + 1), ctx);
          out.push(action);
          i += used;
          continue;
        }
        // final ok = await showDialog<bool>(…); if (ok == true) …: the rest runs as the dialog closes, with what it closed with.
        const overlay = init.k === "call" ? calleeName(init.callee) : undefined;
        if (init.k === "call" && overlay && OVERLAYS.includes(overlay)) {
          const rest = stmts.slice(i + 1);
          const name = stmt.name;
          const next = (value: D | undefined): string[] => {
            if (!rest.length) return [];
            const cont = ctx.child();
            cont.closes = undefined;
            cont.result = undefined;
            cont.locals.set(name, { d: value ?? { k: "null", from: stmt.from, to: stmt.from }, ctx });
            const done = this.actions(rest, cont, at);
            return done === call("Actions", [["actions", "[]"]]) ? [] : [done];
          };
          out.push(this.overlayAction(init, overlay, ctx, next));
          break;
        }
      }
      // if (!_formKey.currentState!.validate()) return; …: the rest is the form's onSubmit.
      const guard = stmt.s === "if" && !stmt.else && unconst(stmt.c).k === "unary" ? (unconst(stmt.c) as Extract<D, { k: "unary" }>) : undefined;
      if (guard && guard.op === "!" && isValidate(guard.child) && stmt.s === "if" && stmt.then.every((inner) => inner.s === "return" && !inner.e)) {
        const form = this.formOf(guard.child, ctx);
        if (form) {
          const rest = stmts.slice(i + 1);
          out.push(this.submitForm(form, rest.length ? this.actions(rest, ctx, at) : call("Actions", [["actions", "[]"]]), guard, ctx));
          break;
        }
      }
      // if (cart.isEmpty) { showSnackBar(…); return; } …: the guard's actions, or the rest.
      if (stmt.s === "if" && !stmt.else && stmt.then.length && isBareReturn(stmt.then[stmt.then.length - 1]) && i < stmts.length - 1 && !isValidate(stmt.c)) {
        const condition = this.actionCondition(stmt, out, ctx);
        const rest = stmts.slice(i + 1);
        const known = constantCondition(condition);
        if (known !== undefined) this.folded++;
        const chosen =
          known === undefined ? `${condition} ? ${this.branch(stmt.then.slice(0, -1), ctx, stmt)} : ${this.branch(rest, ctx, at)}` : known ? this.branch(stmt.then.slice(0, -1), ctx, stmt) : this.branch(rest, ctx, at);
        if (chosen !== "null") out.push(chosen);
        break;
      }
      out.push(...this.statementActions(stmt, ctx, out));
    }
    // () {}: a button that does nothing yet, as in the Flutter.
    if (!out.length && (!stmts.length || this.folded > folded)) return call("Actions", [["actions", "[]"]]);
    if (!out.length) throw new Refuse(at, "This callback does nothing Duet can do.");
    return out.length === 1 ? out[0] : call("Actions", [["actions", `[${out.join(", ")}]`]]);
  }

  /**
   * A validator, (value) { if (…) return 'msg'; return null; }, as Duet's
   * error: the message when it fails, else "". Undefined when it says more
   * than ifs and returns.
   */
  validatorCheck(d: D, value: string, ctx: Ctx): string | undefined {
    const fn = unconst(d);
    if (fn.k !== "fn" || fn.params.length !== 1) return undefined;
    const inner = ctx.child();
    inner.scope.set(fn.params[0], value);
    const message = (e: D | undefined): string => (!e || unconst(e).k === "null" ? '""' : this.expr(e, inner));
    const result = (e: D): string => {
      const x = unconst(e);
      if (x.k === "cond") return `${this.expr(x.c, inner)} ? ${result(x.y)} : ${result(x.n)}`;
      return message(x);
    };
    const chain = (stmts: Stmt[]): string => {
      if (!stmts.length) return '""';
      const [first, ...rest] = stmts;
      if (first.s === "return") return first.e ? result(first.e) : '""';
      if (first.s === "var" && first.init) {
        inner.locals.set(first.name, { d: first.init, ctx: inner.child() });
        return chain(rest);
      }
      if (first.s === "if") {
        const then = first.then.length === 1 && first.then[0].s === "return" ? first.then[0] : undefined;
        if (!then) throw new Refuse(first, "A validator's if returns a message.");
        const otherwise = first.else ? chain(first.else) : chain(rest);
        return `${this.expr(first.c, inner)} ? ${then.e ? result(then.e) : '""'} : ${otherwise}`;
      }
      throw new Refuse(first, "A validator only checks and returns a message.");
    };
    try {
      return Array.isArray(fn.body) ? chain(fn.body) : result(fn.body);
    } catch (error) {
      if (!(error instanceof Refuse)) throw error;
      return undefined;
    }
  }

  /** The Form a validate() call checks: the one it's inside, by its key. */
  formOf(d: D, ctx: Ctx): NonNullable<Ctx["form"]> | undefined {
    let e = unconst(d);
    if (e.k === "bin" && e.op === "??") e = unconst(e.l);
    if (e.k !== "call" || e.callee.k !== "member") return undefined;
    let t = unconst(e.callee.target);
    if (t.k === "notnull") t = unconst(t.child);
    const key = t.k === "member" && t.name === "currentState" && unconst(t.target).k === "id" ? (unconst(t.target) as Extract<D, { k: "id" }>).name : undefined;
    return key && ctx.form?.key === key ? ctx.form : undefined;
  }

  /** A validate() that guards actions: they're the Duet form's onSubmit, and the button submits it. */
  submitForm(form: NonNullable<Ctx["form"]>, onSubmit: string, at: At, ctx: Ctx): string {
    if (form.onSubmit && form.onSubmit !== onSubmit) ctx.note(at, "refused", `Form ${form.id} is validated by two buttons that do different things: a Duet form has one onSubmit. Give each its own Form.`);
    form.onSubmit ??= onSubmit;
    return call("SubmitForm", [["form", quote(form.id)]]);
  }

  /** Some statements as one action, or null for none (a bare return). */
  branch(stmts: Stmt[], ctx: Ctx, at: At): string {
    const doing = stmts.filter((stmt) => !isBareReturn(stmt));
    if (!doing.length) return "null";
    return this.actions(doing, ctx, at);
  }

  /** An if's condition in a callback, as Duet: checked when the action runs. */
  actionCondition(stmt: Extract<Stmt, { s: "if" }>, before: string[], ctx: Ctx): string {
    const condition = this.expr(stmt.c, ctx);
    // Changed earlier in the same callback: not every runtime reads the new value yet.
    const done = before.join(" ");
    for (const [, name] of condition.matchAll(/\bstate\.(\w+)/g))
      if (done.includes(`state: "${name}"`))
        throw new Refuse(stmt.c, `This if reads ${name} after the callback changed it: test the value it was set to instead, or set ${name} after the if.`);
    return condition.includes("?") ? `(${condition})` : condition;
  }

  statementActions(stmt: Stmt, ctx: Ctx, before: string[] = []): string[] {
    switch (stmt.s) {
      case "expr":
        return this.exprActions(stmt.e, ctx);
      case "return":
        return stmt.e ? this.exprActions(stmt.e, ctx) : [];
      case "var":
        if (stmt.init) ctx.locals.set(stmt.name, { d: stmt.init, ctx: ctx.child() });
        return [];
      case "if":
        if (stmt.c.k === "bool" && stmt.c.value) return stmt.then.flatMap((inner) => this.statementActions(inner, ctx));
        if (isValidate(stmt.c) && this.formOf(stmt.c, ctx)) {
          const form = this.formOf(stmt.c, ctx)!;
          if (stmt.else) ctx.note(stmt.else[0] ?? stmt, "approximated", "validate()'s else: Duet's form shows each field's message itself; the rest of the else is left out.");
          return [this.submitForm(form, this.actions(stmt.then, ctx, stmt), stmt.c, ctx)];
        }
        if (isValidate(stmt.c)) {
          ctx.note(stmt.c, "approximated", "validate(): Duet's fields check themselves (required, minLength) as they're filled in; the rest runs on tap.");
          return stmt.then.flatMap((inner) => this.statementActions(inner, ctx));
        }
        {
          // if (…) { … } else { … }: one action or the other, chosen as it runs.
          const condition = this.actionCondition(stmt, before, ctx);
          const known = constantCondition(condition);
          // Its value written out (a dialog's result): the branch it takes.
          if (known !== undefined) {
            this.folded++;
            const taken = known ? stmt.then : (stmt.else ?? []);
            return taken.flatMap((inner) => this.statementActions(inner, ctx));
          }
          const yes = this.branch(stmt.then, ctx, stmt);
          const no = stmt.else ? this.branch(stmt.else, ctx, stmt) : "null";
          if (yes === "null" && no === "null") return [];
          return [`${condition} ? ${yes} : ${no}`];
        }
      case "unsupported":
        throw new Refuse(stmt, `${stmt.what} in a callback has no Duet equivalent.`);
    }
  }

  exprActions(d: D, ctx: Ctx): string[] {
    const e = unconst(d);
    // In a callback, await is the call itself: Duet's actions run in order.
    if (e.k === "unary" && e.op === "await") return this.exprActions(e.child, ctx);
    if (e.k === "call" && e.callee.k === "member" && e.callee.name === "then" && e.pos[0]) {
      const picker = unconst(e.callee.target);
      const fn = unconst(e.pos[0]);
      if (picker.k === "call" && PICKERS.has(calleeName(picker.callee) ?? "") && fn.k === "fn" && fn.params.length === 1) {
        const body = Array.isArray(fn.body) ? fn.body : [{ s: "expr" as const, e: fn.body, from: fn.body.from, to: fn.body.to }];
        const { action, used } = this.pickerAction(picker, fn.params[0], body, ctx);
        if (used < body.length) throw new Refuse(body[used], `After ${calleeName(picker.callee)}, only keeping what's picked is said in Duet.`);
        return [action];
      }
    }
    if (e.k === "call") {
      const name = calleeName(e.callee);
      if (name === "setState" || (e.callee.k === "id" && e.callee.name === "setState")) {
        const fn = e.pos[0];
        if (!fn || fn.k !== "fn") throw new Refuse(e, "setState takes a function: setState(() { … }).");
        const body = Array.isArray(fn.body) ? fn.body : [{ s: "expr" as const, e: fn.body, from: fn.body.from, to: fn.body.to }];
        return body.flatMap((stmt) => this.statementActions(stmt, ctx));
      }
      const path = this.navigation(e, ctx);
      if (path) return [call("Navigate", [["to", path]])];
      if (e.callee.k === "member" && e.callee.target.k === "id" && e.callee.target.name === "Shop") {
        const action = e.callee.name.charAt(0).toUpperCase() + e.callee.name.slice(1);
        if (!DUET_ACTIONS.has(action)) throw new Refuse(e, `Shop.${e.callee.name}: Duet's store actions are ${[...DUET_ACTIONS].map((a) => `Shop.${a.charAt(0).toLowerCase()}${a.slice(1)}`).join(", ")}.`);
        if (e.pos.length) throw new Refuse(e, `Shop.${e.callee.name} takes named arguments.`);
        return [call(action, e.named.map(([key, value]) => [key, this.expr(value, ctx)] as Entry))];
      }
      if (name === "Navigator.pop" || name === "Navigator.maybePop" || (e.callee.k === "member" && (e.callee.name === "pop" || e.callee.name === "maybePop"))) {
        // Closing the dialog or sheet it's in; awaited, with what's next for the value it's closed with.
        if (ctx.closes !== undefined) {
          const close = ctx.closes ? [call("SetState", [["state", quote(ctx.closes)], ["value", "false"]])] : [];
          const value = name === "Navigator.pop" || name === "Navigator.maybePop" ? e.pos[1] : e.pos[0];
          return ctx.result ? [...close, ...ctx.result(value)] : close;
        }
        // Going back a page (a result handed back isn't Duet's).
        if (e.pos.length > 1 || (e.callee.k === "member" && e.callee.name === "pop" && e.pos.length === 1 && name !== "Navigator.pop"))
          ctx.note(e, "approximated", "Going back with a result: Duet goes back; the result isn't handed to the page before.");
        return [call("GoBack", [])];
      }
      if (name && OVERLAYS.includes(name)) return [this.overlayAction(e, name, ctx)];
      if (name && PICKERS.has(name))
        throw new Refuse(e, `${name}: keep what's picked in a field: final picked = await ${name}(…); if (picked != null) setState(() => _date = picked);`);
      if (e.callee.k === "member" && e.callee.name === "clear" && unconst(e.callee.target).k === "id") {
        const controller = this.controllerState((unconst(e.callee.target) as { name: string }).name, ctx);
        if (controller) return [call("SetState", [["state", quote(controller)], ["value", '""']])];
      }
      if (e.callee.k === "member" && (e.callee.name === "dispose" || e.callee.name === "unfocus" || e.callee.name === "requestFocus")) return [];
      if (e.callee.k === "member" && e.callee.name === "showSnackBar") {
        const bar = e.pos[0] && unconst(e.pos[0]);
        const content = bar?.k === "call" ? unconst(bar.named.find(([key]) => key === "content")?.[1] ?? bar) : undefined;
        if (content?.k === "call" && calleeName(content.callee) === "Text" && content.pos[0]) return [call("ShowMessage", [["message", this.expr(content.pos[0], ctx)]])];
        throw new Refuse(e, "showSnackBar: Duet shows SnackBar(content: Text('…')) as a message.");
      }
      if (name === "launchUrl" || name === "launchUrlString") {
        let url = e.pos[0] && unconst(e.pos[0]);
        if (url?.k === "call" && calleeName(url.callee) === "Uri.parse") url = url.pos[0];
        if (url) return [call("OpenUrl", [["url", this.expr(url, ctx)]])];
      }
      if (name === "Clipboard.setData") {
        const data = e.pos[0] && unconst(e.pos[0]);
        const text = data?.k === "call" ? data.named.find(([key]) => key === "text")?.[1] : undefined;
        if (text) return [call("CopyText", [["text", this.expr(text, ctx)]])];
      }
      if (name === "Share.share" && e.pos[0]) return [call("Share", [["text", this.expr(e.pos[0], ctx)]])];
      if (e.callee.k === "member" && (e.callee.name === "add" || e.callee.name === "removeAt")) {
        const target = unconst(e.callee.target);
        const state = target.k === "id" ? this.stateName(target.name, ctx) : undefined;
        if (state && e.pos[0])
          return [e.callee.name === "add" ? call("Append", [["state", quote(state)], ["value", this.expr(e.pos[0], ctx)]]) : call("RemoveAt", [["state", quote(state)], ["index", this.expr(e.pos[0], ctx)]])];
      }
      // _selected.remove(id): the list without it; _selected.clear(): empty.
      if (e.callee.k === "member" && (e.callee.name === "remove" || e.callee.name === "clear")) {
        const target = unconst(e.callee.target);
        const state = target.k === "id" ? this.stateName(target.name, ctx) : undefined;
        if (state && e.callee.name === "clear" && !e.pos.length) return [call("SetState", [["state", quote(state)], ["value", "[]"]])];
        if (state && e.callee.name === "remove" && e.pos.length === 1)
          return [call("SetState", [["state", quote(state)], ["value", `filter(state.${state}, item => item != ${this.expr(e.pos[0], ctx)})`]])];
      }
      if (e.callee.k === "id") {
        const method = this.method(e.callee.name, ctx);
        if (method?.body) {
          const inner = this.bind(method, e, ctx);
          const body = Array.isArray(method.body) ? method.body : [{ s: "expr" as const, e: method.body, from: method.body.from, to: method.body.to }];
          return body.flatMap((stmt) => this.statementActions(stmt, inner));
        }
        const own = e.callee.name;
        if (ctx.cls.options.some((option) => option.name === own && option.kind === "action")) return [`options.${own}`];
      }
      if (e.callee.k === "member" && e.callee.target.k === "id" && e.callee.target.name === "widget" && ctx.cls.options.some((option) => option.name === (e.callee as { name: string }).name && option.kind === "action"))
        return [`options.${e.callee.name}`];
      throw new Refuse(e, `${name ?? "This call"}(...) in a callback: Duet can't run it.`);
    }
    if (e.k === "assign") {
      const target = unconst(e.target);
      if (target.k === "member" && target.name === "text" && unconst(target.target).k === "id") {
        const controller = this.controllerState((unconst(target.target) as { name: string }).name, ctx);
        if (controller && e.op === "=") return [call("SetState", [["state", quote(controller)], ["value", this.expr(e.value, ctx)]])];
      }
      const state = target.k === "id" ? this.stateName(target.name, ctx) : undefined;
      if (!state) throw new Refuse(e, "Only a State field can be changed, in setState.");
      const value = unconst(e.value);
      if (e.op === "=" && value.k === "unary" && value.op === "!" && unconst(value.child).k === "id" && (unconst(value.child) as { name: string }).name === (target as { name: string }).name)
        return [call("Toggle", [["state", quote(state)]])];
      const ops: Record<string, string> = { "+=": "+", "-=": "-", "*=": "*", "/=": "/", "%=": "%" };
      if (e.op !== "=" && !ops[e.op]) throw new Refuse(e, `${e.op} has no Duet equivalent.`);
      const v = this.expr(e.value, ctx);
      if (v.includes("__param__")) throw new Refuse(e.value, "A callback's argument: bind the field to state instead (onChanged: (v) => setState(() => field = v)).");
      return [call("SetState", [["state", quote(state)], ["value", e.op === "=" ? v : `state.${state} ${ops[e.op]} ${v}`]])];
    }
    if (e.k === "unary" && (e.op === "++" || e.op === "--")) {
      const target = unconst(e.child);
      const state = target.k === "id" ? this.stateName(target.name, ctx) : undefined;
      if (!state) throw new Refuse(e, "Only a State field can be changed, in setState.");
      return [call("SetState", [["state", quote(state)], ["value", `state.${state} ${e.op[0]} 1`]])];
    }
    throw new Refuse(d, "This, in a callback, has no Duet equivalent.");
  }

  /** context.go('/x'), Navigator.pushNamed(context, '/x'), Navigator.push(… XPage()): the path. */
  navigation(e: Extract<D, { k: "call" }>, ctx: Ctx): string | undefined {
    if (e.callee.k !== "member") return undefined;
    const method = e.callee.name;
    const target = unconst(e.callee.target);
    const onContext = target.k === "id" && target.name === "context";
    const onRouter = target.k === "call" && ["GoRouter.of", "Navigator.of"].includes(calleeName(target.callee) ?? "");
    const onNavigator = target.k === "id" && target.name === "Navigator";
    if ((onContext || onRouter) && ["go", "push", "pushReplacement", "replace", "pushNamed", "pushReplacementNamed"].includes(method) && e.pos[0]) {
      const page = this.pageRoute(e.pos[0]);
      return page ?? this.expr(e.pos[0], ctx);
    }
    if (onNavigator && ["pushNamed", "pushReplacementNamed", "push", "pushReplacement"].includes(method) && e.pos[1]) {
      const page = this.pageRoute(e.pos[1]);
      if (page) return page;
      if (method.endsWith("Named")) return this.expr(e.pos[1], ctx);
      throw new Refuse(e.pos[1], "Navigator.push to a widget that isn't a page: give it a route (GoRoute) and navigate to its path.");
    }
    return undefined;
  }

  /** MaterialPageRoute(builder: (_) => XPage()) or XPage(): X's path. */
  pageRoute(d: D): string | undefined {
    let e = unconst(d);
    if (e.k === "call" && /PageRoute$/.test(calleeName(e.callee) ?? "")) {
      const builder = e.named.find(([key]) => key === "builder")?.[1];
      if (builder?.k === "fn" && !Array.isArray(builder.body)) e = unconst(builder.body);
    }
    if (e.k === "call") {
      const page = this.classes.get(calleeName(e.callee) ?? "");
      if (page?.role === "page") return quote(page.path!);
    }
    return undefined;
  }

  /** A State field that holds a DateTime or a TimeOfDay: kept as ISO text ("2026-12-10", "14:30"). */
  dateKind(d: D, ctx: Ctx): "date" | "time" | undefined {
    let e = unconst(d);
    while (e.k === "notnull" || e.k === "paren") e = unconst(e.child);
    const name = e.k === "id" ? e.name : e.k === "member" && e.target.k === "id" && e.target.name === "this" ? e.name : undefined;
    const field = name && ctx.cls.state?.members.find((member) => member.kind === "field" && member.name === name && !member.isStatic);
    const type = field && field.kind === "field" ? (field.type ?? "").replace(/\?$/, "") : "";
    return type === "DateTime" ? "date" : type === "TimeOfDay" ? "time" : undefined;
  }

  /** What Duet says for a date or time read: null checks, its parts, DateFormat. Undefined when it isn't one. */
  dateExpr(d: D, ctx: Ctx): string | undefined {
    const e = unconst(d);
    // date == null: the state empty.
    if (e.k === "bin" && (e.op === "==" || e.op === "!=")) {
      const [value, other] = unconst(e.l).k === "null" ? [e.r, e.l] : [e.l, e.r];
      if (unconst(other).k === "null" && this.dateKind(value, ctx)) return `${this.expr(value, ctx)} ${e.op} ""`;
      return undefined;
    }
    if (e.k === "member") {
      const kind = this.dateKind(e.target, ctx);
      if (!kind) return undefined;
      const value = this.expr(e.target, ctx);
      // A day's parts by formatDate; a time's ("14:30") by splitting it.
      const dayParts: Record<string, string> = { day: "d", month: "M", year: "yyyy", weekday: "EEEE" };
      const timeParts: Record<string, number> = { hour: 0, minute: 1 };
      if (kind === "date" && dayParts[e.name]) return `formatDate(${value}, ${quote(dayParts[e.name])})`;
      if (kind === "time" && e.name in timeParts) return `split(${value}, ":")[${timeParts[e.name]}]`;
      throw new Refuse(e, `${kind === "date" ? "A DateTime" : "A TimeOfDay"}'s ${e.name}: Duet keeps it as text ("${kind === "date" ? "2026-12-10" : "14:30"}"); show it with DateFormat(…).format(…).`);
    }
    if (e.k === "call" && e.callee.k === "member") {
      const method = e.callee.name;
      const kind = this.dateKind(e.callee.target, ctx);
      if (kind) {
        const value = this.expr(e.callee.target, ctx);
        if (["toIso8601String", "toString", "toLocal"].includes(method)) return value;
        // As the platform shows it: 2:30 PM.
        if (kind === "time" && method === "format") return `formatDate(${value}, "h:mm a")`;
        throw new Refuse(e, `${method}(): Duet keeps the ${kind} as text; show it with DateFormat(…).format(…).`);
      }
      // DateFormat('d MMM').format(date), DateFormat.yMMMd().format(date): formatDate.
      const format = unconst(e.callee.target);
      if (method === "format" && format.k === "call" && e.pos[0]) {
        const name = calleeName(format.callee) ?? "";
        const pattern =
          name === "DateFormat" ? (format.pos[0] ? stringOf(unconst(format.pos[0])) : undefined) : name.startsWith("DateFormat.") ? DATE_SKELETONS[name.slice(11)] : undefined;
        if (name === "DateFormat" || name.startsWith("DateFormat.")) {
          if (pattern === undefined) throw new Refuse(format, `${name}: Duet's formatDate takes a pattern ('d MMM yyyy') or ${Object.keys(DATE_SKELETONS).slice(0, 6).join(", ")}….`);
          if (format.pos[name === "DateFormat" ? 1 : 0]) ctx.note(format, "approximated", "DateFormat's locale: Duet's formatDate writes English month and day names.");
          return `formatDate(${this.expr(e.pos[0], ctx)}, ${quote(pattern)})`;
        }
      }
    }
    return undefined;
  }

  /** A DateTime value as Duet's ISO text: DateTime(2026, 1, 31), DateTime.now(), DateTime.now().add(Duration(days: 30)). */
  dateValue(d: D, ctx: Ctx): string | undefined {
    const e = unconst(d);
    if (e.k === "call") {
      const name = calleeName(e.callee);
      if (name === "DateTime" && e.pos.length) {
        const [y, m = 1, day = 1] = e.pos.map((part) => evalNumber(part));
        if ([y, m, day].every((n) => n !== undefined)) return quote(`${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`);
      }
      if (name === "DateTime.now") return "today()";
      if (e.callee.k === "member" && (e.callee.name === "add" || e.callee.name === "subtract") && e.pos[0]) {
        const base = this.dateValue(e.callee.target, ctx);
        const span = unconst(e.pos[0]);
        const days = span.k === "call" && calleeName(span.callee) === "Duration" ? evalNumber(named(span, "days")) : undefined;
        if (base && days !== undefined) return `addDays(${base}, ${e.callee.name === "add" ? days : -days})`;
      }
    }
    if (this.dateKind(e, ctx)) return this.expr(e, ctx);
    return undefined;
  }

  /**
   * showDatePicker / showTimePicker, with what's picked set into a field:
   * PickDate(state:) / PickTime(state:). The statements after the picker
   * that only check and keep what's picked are its own.
   */
  pickerAction(call_: Extract<D, { k: "call" }>, picked: string, rest: Stmt[], ctx: Ctx): { action: string; used: number } {
    const name = calleeName(call_.callee)!;
    if (name === "showDateRangePicker") throw new Refuse(call_, "showDateRangePicker: pick the two days with PickDate twice (showDatePicker for each).");
    // The field the picked value is set into, and how many statements are the picker's own.
    let target: string | undefined;
    let used = 0;
    const assigns = (stmt: Stmt): boolean => {
      if (stmt.s === "if") {
        const c = unconst(stmt.c);
        const guard = c.k === "bin" && (c.op === "!=" || c.op === "==") && [c.l, c.r].some((side) => unconst(side).k === "id" && (unconst(side) as { name: string }).name === picked);
        if (!guard) return false;
        if ((c as { op: string }).op === "==") return stmt.then.every((inner) => inner.s === "return");
        return stmt.then.length > 0 && stmt.then.every(assigns);
      }
      if (stmt.s === "return" && !stmt.e) return false;
      const e = stmt.s === "expr" ? unconst(stmt.e) : undefined;
      if (!e || e.k !== "call" || calleeName(e.callee) !== "setState") return false;
      const fn = e.pos[0];
      if (!fn || fn.k !== "fn") return false;
      const body = Array.isArray(fn.body) ? fn.body : [{ s: "expr" as const, e: fn.body, from: fn.body.from, to: fn.body.to }];
      return body.every((inner) => {
        const a = inner.s === "expr" ? unconst(inner.e) : undefined;
        if (a?.k !== "assign" || a.op !== "=") return false;
        let value = unconst(a.value);
        while (value.k === "notnull") value = unconst(value.child);
        if (!(value.k === "id" && value.name === picked)) return false;
        const field = unconst(a.target);
        const fieldName = field.k === "id" ? field.name : field.k === "member" && field.target.k === "id" && field.target.name === "this" ? field.name : undefined;
        if (!fieldName || !this.stateName(fieldName, ctx)) return false;
        target = this.stateName(fieldName, ctx);
        return true;
      });
    };
    for (const stmt of rest) {
      if (!assigns(stmt)) break;
      used++;
    }
    if (!target) throw new Refuse(call_, `${name}: keep what's picked in a DateTime${name === "showTimePicker" ? " (a TimeOfDay)" : ""} field: if (picked != null) setState(() => _date = picked).`);
    const entries: (Entry | Skipped)[] = [["state", quote(target)]];
    if (name === "showDatePicker") {
      for (const [key, as] of [["firstDate", "first"], ["lastDate", "last"]] as const) {
        const value = named(call_, key);
        if (!value) continue;
        const iso = this.dateValue(value, ctx);
        if (iso) entries.push([as, iso]);
        else ctx.note(value, "approximated", `showDatePicker's ${key}: only DateTime(y, m, d), DateTime.now() and .add(Duration(days:)) are said in Duet; left out.`);
      }
    }
    return { action: call(name === "showDatePicker" ? "PickDate" : "PickTime", entries), used };
  }

  /**
   * A date or time State that starts at a value worked out as the page opens
   * (DateTime.now(), .add(Duration(days: 1)), TimeOfDay.now()): what it is
   * read as while it's still "".
   */
  stateStart(field: Member, ctx: Ctx): string | undefined {
    const type = (field.type ?? "").replace(/\?$/, "");
    const init = field.init && unconst(field.init);
    if (!init || init.k === "null") return undefined;
    if (type === "TimeOfDay") return init.k === "call" && calleeName(init.callee) === "TimeOfDay.now" ? 'formatDate(now(), "HH:mm")' : undefined;
    if (type !== "DateTime") return undefined;
    if (init.k === "call" && calleeName(init.callee) === "DateTime.now") return "now()";
    try {
      const start = this.dateValue(init, ctx);
      return start && !start.startsWith('"') ? start : undefined;
    } catch (error) {
      if (!(error instanceof Refuse)) throw error;
      return undefined;
    }
  }

  stateName(name: string, ctx: Ctx): string | undefined {
    const state = ctx.cls.state;
    if (!state) return undefined;
    const field = state.members.find((member) => member.kind === "field" && member.name === name && !member.isStatic);
    return field ? stateKey(name) : undefined;
  }

  /** A two-way bound input's state: onChanged: (v) => setState(() => field = v). */
  /**
   * What a bound input's callback did besides setting its field (a store
   * action, another state): its onChanged, for the widget to take (takeChange).
   */
  boundChange?: string;
  takeChange(): Entry | false {
    const change = this.boundChange;
    this.boundChange = undefined;
    return change ? ["onChanged", change] : false;
  }

  bound(args: Args, ctx: Ctx, widget: string, valueKey?: string, onKey = "onChanged", sameAs?: D): string {
    this.boundChange = undefined;
    // controller: _name, a TextEditingController: the String state it is.
    const controllerD = args.get("controller");
    const controllerE = controllerD && unconst(controllerD);
    const controller = controllerE?.k === "id" ? this.controllerState(controllerE.name, ctx) : undefined;
    if (controller && !args.call.named.some(([key]) => key === onKey)) return controller;
    const onChanged = args.get(onKey);
    const fn = onChanged && unconst(onChanged);
    if (fn?.k === "fn" && fn.params.length === 1) {
      const param = fn.params[0];
      let body: Stmt[] = Array.isArray(fn.body) ? fn.body : [{ s: "expr", e: fn.body, from: fn.body.from, to: fn.body.to }];
      if (body.length === 1 && body[0].s === "expr") {
        const inner = unconst(body[0].e);
        if (inner.k === "call" && calleeName(inner.callee) === "setState" && inner.pos[0]?.k === "fn") {
          const set = inner.pos[0];
          body = Array.isArray(set.body) ? set.body : [{ s: "expr", e: set.body, from: set.body.from, to: set.body.to }];
        }
      }
      if (body.length === 1 && body[0].s === "expr") {
        const assign = unconst(body[0].e);
        if (assign.k === "assign" && assign.op === "=") {
          let value = unconst(assign.value);
          if (value.k === "notnull") value = unconst(value.child);
          if (value.k === "bin" && value.op === "??") value = unconst(value.l);
          const target = unconst(assign.target);
          const state = target.k === "id" ? this.stateName(target.name, ctx) : undefined;
          if (state && value.k === "id" && value.name === param) {
            if (valueKey) args.get(valueKey);
            return state;
          }
        }
      }
    }
    // (v) { Shop.setCheckout(…); setState(() => _field = v); }: bound to the
    // field (or, for a radio, set to its own value), the rest its onChanged.
    if (fn?.k === "fn" && fn.params.length === 1) {
      const param = fn.params[0];
      const flat: Stmt[] = [];
      for (const st of Array.isArray(fn.body) ? fn.body : [{ s: "expr" as const, e: fn.body, from: fn.body.from, to: fn.body.to }]) {
        const inner = st.s === "expr" ? unconst(st.e) : undefined;
        if (inner?.k === "call" && calleeName(inner.callee) === "setState" && inner.pos[0]?.k === "fn") {
          const set = inner.pos[0];
          flat.push(...(Array.isArray(set.body) ? set.body : [{ s: "expr" as const, e: set.body, from: set.body.from, to: set.body.to }]));
        } else flat.push(st);
      }
      const same = sameAs && this.expr(sameAs, ctx);
      let state: string | undefined;
      const rest = flat.filter((st) => {
        if (state || st.s !== "expr") return true;
        const assign = unconst(st.e);
        if (assign.k !== "assign" || assign.op !== "=") return true;
        let value = unconst(assign.value);
        if (value.k === "notnull") value = unconst(value.child);
        if (value.k === "bin" && value.op === "??") value = unconst(value.l);
        const target = unconst(assign.target);
        const field = target.k === "id" ? this.stateName(target.name, ctx) : undefined;
        if (!field || !((value.k === "id" && value.name === param) || (same !== undefined && this.expr(value, ctx) === same))) return true;
        state = field;
        return false;
      });
      if (state) {
        if (valueKey) args.get(valueKey);
        if (rest.length) this.boundChange = this.actionScoped({ ...fn, body: rest }, ["input.value"], ctx);
        return state;
      }
    }
    throw new Refuse(onChanged ?? args.call, `${widget}: bind it to a State field, onChanged: (value) => setState(() => field = value).`);
  }

  // --- files

  pageSource(info: ClassInfo): string {
    this.types = new Map(info.types);
    this.writing = info;
    const header = call("Page", [["name", quote(words(info.decl.name.replace(/(Page|Screen)$/, "") || info.decl.name))], ["route", call("Route", [["path", quote(info.path!)]])], ["seo", call("Seo", [["title", quote(words(info.decl.name.replace(/(Page|Screen)$/, "") || info.decl.name))]])]]);
    // Build first: a dialog it opens adds a state.
    const build = this.build(info);
    const states = this.stateBlock(info);
    return withData(tidy([header, states, `Build(\n  ${build}\n)`].filter(Boolean).join("\n\n") + "\n"), this.dataBlocks(info));
  }

  /** usingServer and usingClient, from what build read (so after it). */
  dataBlocks(info: ClassInfo): string[] {
    const block = (name: string, items: DataImport[]) =>
      items.length ? `${name}(\n${items.map((item) => `  ${item.name}<${item.type}>(src: ${item.src}),`).join("\n")}\n)` : "";
    // An import that reads a client one goes to the client too.
    let moved = true;
    while (moved) {
      moved = false;
      for (const item of info.imports)
        if (!item.client && info.imports.some((other) => other.client && new RegExp(`\\b${other.name}\\b`).test(item.src))) {
          item.client = true;
          moved = true;
        }
    }
    if (info.role !== "page") return [block("usingClient", info.imports)];
    return [block("usingServer", info.imports.filter((item) => !item.client)), block("usingClient", info.imports.filter((item) => item.client))];
  }

  componentSource(info: ClassInfo): string {
    this.types = new Map(info.types);
    const header = call("Component", [["id", quote(`app/${kebab(info.duetName)}`)], ["name", quote(info.duetName)], ["kind", "Kind.section"], ["description", quote(`${words(info.duetName)}.`)]]);
    this.writing = info;
    const options = info.options.length ? `Options(\n${info.options.map((option) => `  ${this.optionSource(option, info)},`).join("\n")}\n)` : "";
    const build = this.build(info);
    const states = this.stateBlock(info);
    return withData(tidy([header, options, states, `Build(\n  ${build}\n)`].filter(Boolean).join("\n\n") + "\n"), this.dataBlocks(info));
  }

  optionSource(option: OptionInfo, info: ClassInfo): string {
    const label = quote(words(option.name));
    const ctx = new Ctx(this, info, info.decl.file);
    const init = option.init;
    const literal = (fallback: string) => {
      if (!init) return fallback;
      try {
        return option.kind === "color" ? this.color(init, ctx) : this.expr(init, ctx);
      } catch (error) {
        if (!(error instanceof Refuse)) throw error;
        ctx.note(error.at, "refused", error.message);
        return fallback;
      }
    };
    switch (option.kind) {
      case "string":
        return `${option.name}: String(label: ${label}, maxLength: 200, default: ${literal('""')})`;
      case "number": {
        const n = numberOf(init) ?? 0;
        return `${option.name}: Number(label: ${label}, min: ${Math.min(0, n)}, max: ${Math.max(1000, n)}, default: ${literal("0")})`;
      }
      case "bool":
        return `${option.name}: Bool(label: ${label}, default: ${literal("false")})`;
      case "color":
        return `${option.name}: Color(label: ${label}, default: ${literal("Color.primary")})`;
      case "action":
        return `${option.name}: Action(label: ${label})`;
      case "data":
        return `${option.name}<${option.dataType}${option.list ? "[]" : ""}>(required: ${!option.nullable})`;
    }
  }

  stateBlock(info: ClassInfo): string {
    const entries: string[] = [];
    const extra = this.extras.get(info)?.states ?? [];
    if (!info.state) return extra.length ? `State(\n${extra.map((name) => `  ${name}: Bool(default: false),`).join("\n")}\n)` : "";
    const ctx = new Ctx(this, info, info.state.file);
    for (const field of info.state.members) {
      if (field.kind !== "field" || field.isStatic) continue;
      const type = (field.type ?? "").replace(/\?$/, "");
      const key = stateKey(field.name);
      const init = field.init;
      const kind = /^(int|double|num)$/.test(type)
        ? "Number"
        : type === "String" || type === "DateTime" || type === "TimeOfDay"
          ? "String"
          : type === "bool"
            ? "Bool"
            : /^List\b/.test(type)
              ? "List"
              : !type && init?.k === "num"
                ? "Number"
                : !type && init?.k === "str"
                  ? "String"
                  : !type && init?.k === "bool"
                    ? "Bool"
                    : !type && init?.k === "list"
                      ? "List"
                      : undefined;
      // A future of the store's data (late Future<Menu> _menu = Tenant.menu(…)): the page's import, not State.
      const source = init && unconst(init);
      if (/^Future\b/.test(type) || (source?.k === "call" && source.callee.k === "member" && source.callee.target.k === "id" && ["Tenant", "Client"].includes(source.callee.target.name))) continue;
      // A form's key: Duet's fields check themselves (see validate()). Focus and scrolling are Duet's own.
      if (/^(GlobalKey|FocusNode|ScrollController|PageController|TabController|AnimationController)\b/.test(type) || (init?.k === "call" && /^(GlobalKey|FocusNode|ScrollController|PageController)$/.test(calleeName(init.callee) ?? ""))) continue;
      // A text field's controller: the text, as a String state.
      if (this.controllerState(field.name, ctx)) {
        const text = init?.k === "call" ? named(init, "text") : undefined;
        entries.push(`  ${key}: String(default: ${text ? this.expr(text, ctx) : '""'}),`);
        continue;
      }
      if (!kind) {
        ctx.note(field, "refused", `${field.name}: a State field must be an int, double, String, bool or List. ${type ? `(${type})` : ""}`.trim());
        continue;
      }
      const fallback = { Number: "0", String: '""', Bool: "false", List: "[]" }[kind];
      let value = fallback;
      // A date as its ISO text; one worked out as the page opens starts empty.
      if ((type === "DateTime" || type === "TimeOfDay") && init && init.k !== "null") {
        const iso = type === "DateTime" ? this.dateValue(init, ctx) : timeOfDay(init);
        if (iso?.startsWith('"')) value = iso;
        // Worked out as the page opens (DateTime.now()): empty here, and read as that until one is picked (see stateStart).
        else if (!this.stateStart(field, ctx)) ctx.note(init, "approximated", `${field.name} starts empty in Duet (a State's starting value is a constant): it's "" until one is picked.`);
      } else if (init && init.k !== "null") {
        try {
          value = this.expr(init, ctx);
        } catch (error) {
          if (!(error instanceof Refuse)) throw error;
          ctx.note(error.at, "refused", `${field.name}'s starting value: ${error.message}`);
        }
      }
      entries.push(`  ${key}: ${kind}(default: ${value}),`);
    }
    for (const name of extra) entries.push(`  ${name}: Bool(default: false),`);
    return entries.length ? `State(\n${entries.join("\n")}\n)` : "";
  }

  build(info: ClassInfo): string {
    const owner = info.state ?? info.decl;
    const ctx = new Ctx(this, info, owner.file);
    const build = owner.members.find((member) => member.kind === "method" && member.name === "build");
    if (!build?.body) {
      ctx.note({ from: owner.from }, "refused", `${owner.name} has no build method.`);
      return "Empty()";
    }
    for (const member of owner.members)
      if (member.kind === "method" && ["initState", "dispose", "didChangeDependencies", "didUpdateWidget"].includes(member.name) && !onlyHousekeeping(member))
        ctx.note(member, "refused", `${member.name}: Duet pages have no lifecycle. Load data with usingServer/usingClient; start-up values are State defaults.`);
    try {
      const root = this.widgetFromBody(build.body, ctx, build);
      // Dialogs and sheets it opens: over the page, each shown while its state is true.
      const overlays = this.extras.get(info)?.overlays ?? [];
      return overlays.length ? call("Stack", [["children", `[${[root, ...overlays].join(", ")}]`]]) : root;
    } catch (error) {
      if (!(error instanceof Refuse)) throw error;
      ctx.note(error.at, "refused", error.message);
      return "Empty()";
    }
  }
}

/** A dispose or initState that only frees controllers and calls super: nothing Duet needs. */
function onlyHousekeeping(member: Member): boolean {
  const body = Array.isArray(member.body) ? member.body : member.body ? [{ s: "expr" as const, e: member.body, from: member.body.from, to: member.body.to }] : [];
  return body.every((stmt) => {
    if (stmt.s !== "expr") return false;
    const e = unconst(stmt.e);
    if (e.k !== "call" || e.callee.k !== "member") return false;
    const target = unconst(e.callee.target);
    return (target.k === "id" && target.name === "super") || ["dispose", "cancel", "removeListener"].includes(e.callee.name);
  });
}

/** Whether an expression reads a name (snapshot.hasData mentions snapshot). */
function mentions(d: D, name: string): boolean {
  let found = false;
  const walk = (value: unknown) => {
    if (found || !value || typeof value !== "object") return;
    const node = value as { k?: string; name?: string };
    if (node.k === "id" && node.name === name) found = true;
    else for (const child of Object.values(value)) walk(child);
  };
  walk(d);
  return found;
}

/** A label-less Checkbox or Switch's name for screen readers: a Semantics label over it, else its field's words ("isBusy" is "Is busy"). */
function controlName(state: string, ctx: Ctx): string {
  if (ctx.ariaLabel) {
    const label = ctx.ariaLabel;
    ctx.ariaLabel = undefined;
    return label;
  }
  const words = state.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/_/g, " ").toLowerCase().trim();
  return quote(words.charAt(0).toUpperCase() + words.slice(1));
}

/** A condition over written-out values only (true != true, null == true, !false): its answer; else undefined. */
function constantCondition(condition: string): boolean | undefined {
  const value = (text: string): unknown => {
    const t = text.trim();
    if (t === "true") return true;
    if (t === "false") return false;
    if (t === "null") return null;
    if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
    if (/^"[^"\\$]*"$/.test(t)) return t.slice(1, -1);
    return undefined;
  };
  const c = condition.trim().replace(/^\((.*)\)$/, "$1");
  if (c.startsWith("!")) {
    const v = value(c.slice(1));
    return typeof v === "boolean" ? !v : undefined;
  }
  const whole = value(c);
  if (typeof whole === "boolean") return whole;
  const m = /^(.+?)\s*(==|!=)\s*(.+)$/.exec(c);
  if (!m) return undefined;
  const [a, b] = [value(m[1]), value(m[3])];
  if (a === undefined || b === undefined) return undefined;
  return m[2] === "==" ? a === b : a !== b;
}

function isBareReturn(stmt: Stmt): boolean {
  return stmt.s === "return" && !stmt.e;
}

/** _formKey.currentState!.validate() or ?.validate() ?? false. */
function isValidate(d: D): boolean {
  let e = unconst(d);
  if (e.k === "bin" && e.op === "??") e = unconst(e.l);
  return e.k === "call" && e.callee.k === "member" && e.callee.name === "validate";
}

function stateKey(name: string): string {
  return name.replace(/^_+/, "") || name;
}

/** What to write instead, for widgets people reach for that Duet says differently. */
const SUGGEST: Record<string, string> = {
  "Transform": "Use Transform.rotate(angle:) or Transform.scale(scale:), which Duet has.",
  ReorderableListView: "Duet's lists aren't dragged into order: give each row up and down buttons.",
  Draggable: "Duet has no dragging: use buttons that change the state instead.",
  InteractiveViewer: "Duet has no pinch zoom: show the image at a fixed size.",
  ClipPath: "Duet clips to round corners only: ClipRRect(borderRadius:).",
  FutureBuilder: "Duet loads data with usingServer/usingClient, not futures.",
  StreamBuilder: "Duet loads data with usingServer/usingClient, not streams.",
  LayoutBuilder: "Use isMobile(), isTablet() or isDesktop() in a condition.",
  AnimatedBuilder: "Use Animate(child:, effect:).",
};

type Handler = (this: Converter, args: Args, ctx: Ctx) => string;

function boxArgs(this: Converter, args: Args, ctx: Ctx): Entry[] {
  const out = new Map<string, string>();
  const set = (key: string, value: string | undefined) => {
    if (value !== undefined) out.set(key, value);
  };
  const try_ = (fn: () => void) => {
    try {
      fn();
    } catch (error) {
      if (!(error instanceof Refuse)) throw error;
      ctx.note(error.at, "refused", error.message);
    }
  };
  const padding = args.get("padding");
  if (padding) try_(() => set("padding", this.insets(padding, ctx)));
  const margin = args.get("margin");
  if (margin) try_(() => set("margin", this.insets(margin, ctx)));
  const color = args.get("color") ?? args.get("backgroundColor");
  if (color) try_(() => set("background", this.color(color, ctx)));
  const alignment = args.get("alignment");
  if (alignment) try_(() => set("alignment", this.expr(alignment, ctx)));
  for (const key of ["width", "height"]) {
    const value = args.get(key);
    if (!value) continue;
    // double.infinity: all the parent offers, Duet's whole share.
    if (numberOf(value) === Infinity) {
      set(key === "width" ? "widthFactor" : "heightFactor", "1");
      continue;
    }
    try_(() => set(key, this.expr(value, ctx)));
  }
  const constraints = args.get("constraints");
  if (constraints) {
    const c = unconst(constraints);
    if (c.k === "call" && calleeName(c.callee) === "BoxConstraints") {
      for (const [key, value] of c.named) {
        if (["minWidth", "maxWidth", "minHeight", "maxHeight"].includes(key)) {
          if (numberOf(value) === Infinity) continue;
          try_(() => set(key, this.expr(value, ctx)));
        } else ctx.note(value, "refused", `BoxConstraints's ${key}: Duet has no equivalent.`);
      }
    } else ctx.note(constraints, "refused", "constraints must be BoxConstraints(minWidth:, maxWidth:, minHeight:, maxHeight:).");
  }
  const clip = args.get("clipBehavior");
  if (clip) {
    const c = unconst(clip);
    if (!(c.k === "member" && c.name === "none")) set("clip", "true");
  }
  const decoration = args.get("decoration");
  if (decoration) {
    const dec = unconst(decoration);
    if (dec.k === "call" && calleeName(dec.callee) === "BoxDecoration") {
      for (const [key, value] of dec.named) {
        try_(() => {
          switch (key) {
            case "color":
              set("background", this.color(value, ctx));
              break;
            case "borderRadius":
              set("radius", this.radius(value, ctx));
              break;
            case "border":
              set("border", this.border(value, ctx));
              break;
            case "boxShadow":
              set("shadow", this.shadows(value, ctx));
              break;
            case "image": {
              const img = unconst(value);
              const provider = img.k === "call" && calleeName(img.callee) === "DecorationImage" ? named(img, "image") : undefined;
              const p = provider && unconst(provider);
              const kind = p?.k === "call" ? calleeName(p.callee) : undefined;
              if (!p || p.k !== "call" || !p.pos[0] || !/^(NetworkImage|AssetImage|CachedNetworkImageProvider)$/.test(kind ?? ""))
                throw new Refuse(value, "BoxDecoration's image must be DecorationImage(image: NetworkImage(url) or AssetImage(path)).");
              const fit = img.k === "call" ? named(img, "fit") : undefined;
              const src = kind === "AssetImage" ? call("Asset", [["name", this.expr(p.pos[0], ctx)]]) : this.expr(p.pos[0], ctx);
              let picture = call("Image", [["src", src], ["fit", fit ? this.expr(fit, ctx) : "Fit.cover"], ["alt", '""'], ["decorative", "true"]]);
              const opacity = img.k === "call" ? named(img, "opacity") : undefined;
              if (opacity) picture = call("Box", [["opacity", this.expr(opacity, ctx)], ["child", picture]]);
              set("__image", picture);
              // ColorFilter.mode(colour, mode): a tint laid over the picture, where that's what the mode draws.
              const filter = img.k === "call" ? named(img, "colorFilter") : undefined;
              if (filter) {
                const f = unconst(filter);
                const [tint, modeD] = f.k === "call" && calleeName(f.callee) === "ColorFilter.mode" ? f.pos : [];
                const mode = modeD && unconst(modeD).k === "member" ? (unconst(modeD) as { name: string }).name : undefined;
                let black = false;
                try {
                  black = !!tint && /^#000000/i.test(flutterColor(tint)?.hex ?? "");
                } catch (error) {
                  if (!(error instanceof Refuse)) throw error;
                }
                // srcOver and srcATop lay it over the picture; darken and multiply with black do the same.
                if (tint && mode && (["srcOver", "srcATop"].includes(mode) || (black && ["darken", "multiply"].includes(mode)))) set("__tint", call("Box", [["background", this.color(tint, ctx)]]));
                else ctx.note(filter, "approximated", "DecorationImage's colorFilter: Duet lays a colour over a picture (ColorFilter.mode(c, BlendMode.srcOver), or black with darken or multiply); this one is left out.");
              }
              break;
            }
            case "shape":
              set("shape", this.expr(value, ctx));
              break;
            case "gradient": {
              const g = unconst(value);
              if (g.k !== "call" || !/Gradient$/.test(calleeName(g.callee) ?? "")) throw new Refuse(value, "A gradient must be LinearGradient(colors: [a, b]).");
              const colors = unconst(g.named.find(([k]) => k === "colors")?.[1] ?? g);
              if (colors.k !== "list" || colors.items.length < 2) throw new Refuse(value, "A gradient needs colors: [a, b].");
              const [from, ...rest] = colors.items as D[];
              const to = rest.pop()!;
              const begin = g.named.find(([k]) => k === "begin")?.[1];
              const end = g.named.find(([k]) => k === "end")?.[1];
              if (calleeName(g.callee) !== "LinearGradient") ctx.note(value, "approximated", `${calleeName(g.callee)} is a linear gradient in Duet.`);
              set(
                "gradient",
                call("Gradient", [
                  ["from", this.color(from, ctx)],
                  ["to", this.color(to, ctx)],
                  rest.length > 0 && ["via", `[${rest.map((c) => this.color(c, ctx)).join(", ")}]`],
                  begin && ["begin", this.expr(begin, ctx)],
                  end && ["end", this.expr(end, ctx)],
                ]),
              );
              break;
            }
            default:
              throw new Refuse(value, `BoxDecoration's ${key}: Duet has no equivalent.`);
          }
        });
      }
    } else ctx.note(decoration, "refused", "decoration must be BoxDecoration(...).");
  }
  return [...out];
}

/** A Box's onTap needs an ariaLabel: a Semantics label above it, or its first text. */
function labelFor(this: Converter, d: D | undefined, ctx: Ctx): string | undefined {
  if (ctx.ariaLabel) {
    const label = ctx.ariaLabel;
    ctx.ariaLabel = undefined;
    return label;
  }
  const find = (e: D | El | undefined): D | undefined => {
    if (!e) return undefined;
    const u = e.k === "if" || e.k === "for" || e.k === "spread" ? undefined : unconst(e as D);
    if (!u) return undefined;
    if (u.k === "call") {
      if (calleeName(u.callee) === "Text" && u.pos[0]) return u.pos[0];
      for (const value of [...u.pos, ...u.named.map(([, v]) => v)]) {
        const found = value.k === "list" ? value.items.map(find).find(Boolean) : find(value);
        if (found) return found;
      }
    }
    return undefined;
  };
  const text = find(d);
  if (!text) return undefined;
  try {
    return this.expr(text, ctx);
  } catch {
    return undefined;
  }
}

function withChild(this: Converter, name: string, entries: (Entry | Skipped)[], child: D | undefined, ctx: Ctx): string {
  return call(name, [...entries, child && ["child", this.widget(child, ctx)]]);
}

function tappable(this: Converter, args: Args, ctx: Ctx, entries: Entry[], child: D | undefined): Entry[] {
  const out = [...entries];
  for (const [flutter, duet] of [["onTap", "onTap"], ["onPressed", "onTap"], ["onLongPress", "onLongPress"]]) {
    const value = args.get(flutter);
    if (!value || this.resolve(value, ctx).d.k === "null") continue;
    try {
      out.push([duet, this.action(value, ctx)]);
    } catch (error) {
      if (!(error instanceof Refuse)) throw error;
      ctx.note(error.at, "refused", error.message);
    }
  }
  if (out.some(([key]) => key === "onTap" || key === "onLongPress")) {
    const label = labelFor.call(this, child, ctx);
    if (label) out.push(["ariaLabel", label]);
    else ctx.note(args.call, "refused", `A tappable ${args.widget} needs a label: wrap it in Semantics(label: '…') or put a Text in it.`);
  }
  return out;
}

/**
 * Flutter's defaults where Duet's differ: a Row or Column centres its
 * children across (Duet's stretch them), and a Column takes the height it's
 * given (Duet's hugs its children), which shows when its children are
 * centred, at the end or spaced out along it.
 */
function flutterFlexDefaults(entries: Entry[], column: boolean): Entry[] {
  const out = [...entries];
  const has = (key: string) => out.some(([k]) => k === key);
  if (!has("crossAxisAlignment")) out.push(["crossAxisAlignment", "CrossAxisAlignment.center"]);
  const main = out.find(([k]) => k === "mainAxisAlignment")?.[1];
  if (column && main && main !== "MainAxisAlignment.start" && !has("mainAxisSize")) out.push(["mainAxisSize", "MainAxisSize.max"]);
  return out;
}

/**
 * A grid's gridDelegate: a column count (…WithFixedCrossAxisCount) or a
 * widest column (…WithMaxCrossAxisExtent), its spacings, and the shape of its
 * cells (childAspectRatio) for what goes in them.
 */
function gridLayout(this: Converter, delegate: D | undefined, at: D, ctx: Ctx, what: string): { entries: Entry[]; cells: Ctx } {
  const d = delegate && unconst(delegate);
  if (d?.k !== "call") throw new Refuse(at, `${what} needs a gridDelegate.`);
  const get = (key: string) => d.named.find(([k]) => k === key)?.[1];
  const entries: Entry[] = [];
  const name = calleeName(d.callee);
  if (name === "SliverGridDelegateWithFixedCrossAxisCount" && get("crossAxisCount")) entries.push(["cols", this.expr(get("crossAxisCount")!, ctx)]);
  else if (name === "SliverGridDelegateWithMaxCrossAxisExtent" && get("maxCrossAxisExtent")) entries.push(["maxItemWidth", this.expr(get("maxCrossAxisExtent")!, ctx)]);
  else throw new Refuse(d, `${name}: a grid's delegate must be SliverGridDelegateWithFixedCrossAxisCount(crossAxisCount:) or …WithMaxCrossAxisExtent(maxCrossAxisExtent:).`);
  entries.push(...gridGaps.call(this, numberOf(get("mainAxisSpacing")), numberOf(get("crossAxisSpacing")), d, ctx));
  const cells = ctx.child();
  if (get("childAspectRatio")) cells.cell = this.expr(get("childAspectRatio")!, ctx);
  if (get("mainAxisExtent")) cells.cell = "height:" + this.expr(get("mainAxisExtent")!, ctx);
  return { entries, cells };
}

/** A grid's spacing: crossAxisSpacing between its columns (gap), mainAxisSpacing between its rows (rowGap). */
function gridGaps(this: Converter, main: number | undefined, cross: number | undefined, at: D, ctx: Ctx): Entry[] {
  const space = (n: number) => this.space({ k: "num", raw: String(n), from: at.from, to: at.to }, ctx, "Grid spacing");
  const out: Entry[] = [];
  if (cross) out.push(["gap", space(cross)]);
  if ((main ?? 0) !== (cross ?? 0)) out.push(["rowGap", main ? space(main) : "Space.none"]);
  return out;
}

function flexArgs(this: Converter, args: Args, ctx: Ctx): Entry[] {
  const out: Entry[] = [];
  for (const key of ["mainAxisAlignment", "crossAxisAlignment", "mainAxisSize"]) {
    const value = args.get(key);
    if (!value) continue;
    try {
      out.push([key, this.expr(value, ctx)]);
    } catch (error) {
      if (!(error instanceof Refuse)) throw error;
      ctx.note(error.at, "refused", error.message);
    }
  }
  const spacing = args.get("spacing");
  if (spacing) out.unshift(["gap", this.space(spacing, ctx, "spacing")]);
  args.get("textDirection");
  args.get("verticalDirection");
  args.get("textBaseline");
  return out;
}

function buttonLabel(this: Converter, d: D | undefined, ctx: Ctx, widget: string): string {
  const e = d && unconst(d);
  if (e?.k === "call" && calleeName(e.callee) === "Text" && e.pos[0]) {
    if (e.named.some(([key]) => key === "style")) ctx.note(e, "approximated", `${widget}'s label style is the button's own in Duet.`);
    return this.expr(e.pos[0], ctx);
  }
  throw new Refuse(d ?? { from: 0 }, `${widget}'s child must be Text('…'). For an icon and a label, use ${widget}.icon(icon:, label:).`);
}

function button(style: string): Handler {
  return function (this: Converter, args, ctx) {
    const isIcon = args.widget.endsWith(".icon");
    const label = buttonLabel.call(this, isIcon ? args.get("label") : args.get("child"), ctx, args.widget);
    const entries: Entry[] = [["label", label], ["style", `ButtonStyle.${style}`]];
    if (isIcon) {
      const icon = args.get("icon");
      const i = icon && unconst(icon);
      if (i?.k === "call" && calleeName(i.callee) === "Icon" && i.pos[0]) entries.push(["icon", this.expr(i.pos[0], ctx)]);
      else if (icon) ctx.note(icon, "refused", "A button's icon must be Icon(Icons.…).");
    }
    const onPressed = args.get("onPressed");
    try {
      entries.push(...this.callback(onPressed, ctx));
    } catch (error) {
      if (!(error instanceof Refuse)) throw error;
      ctx.note(error.at, "refused", error.message);
    }
    if (ctx.ariaLabel) {
      entries.push(["ariaLabel", ctx.ariaLabel]);
      ctx.ariaLabel = undefined;
    }
    const styled = args.get("style");
    if (styled) ctx.note(styled, "approximated", `${args.widget}'s style: Duet's buttons take their look from ButtonStyle.${style} and the theme.`);
    args.done(["onLongPress", "autofocus", "focusNode"]);
    return call("Button", entries);
  };
}

function inputCommon(this: Converter, args: Args, ctx: Ctx, entries: Entry[]) {
  const decoration = args.get("decoration");
  const dec = decoration && unconst(decoration);
  if (decoration && !(dec?.k === "call" && calleeName(dec.callee) === "InputDecoration")) {
    ctx.note(decoration, "refused", "decoration must be InputDecoration(...).");
    return;
  }
  const own: [string, D, Ctx][] = dec?.k === "call" ? dec.named.map(([key, value]) => [key, value, ctx]) : [];
  // The theme's inputDecorationTheme, for what the field's own decoration doesn't say (its notes are the theme's file's).
  const theme = this.fieldTheme;
  if (theme) {
    const themeCtx = new Ctx(this, ctx.cls, theme.file);
    const said = new Set(own.map(([key]) => key));
    const borders = ["border", "enabledBorder"];
    for (const [key, value] of theme.decoration.named)
      if (!said.has(key) && !(borders.includes(key) && borders.some((k) => said.has(k)))) own.push([key, value, themeCtx]);
  }
  const has = (key: string) => own.some(([k]) => k === key);
  for (const [key, value, ctx] of own) {
        const map: Record<string, string> = { labelText: "label", hintText: "placeholder", helperText: "helperText" };
        const styleColor = (style: D, into: string) => {
          const color = this.textStyle(style, ctx).find(([k]) => k === "color")?.[1];
          if (color) entries.push([into, color]);
        };
        if (map[key]) entries.push([map[key], this.expr(value, ctx)]);
        else if (key === "label" && textOf(value)) entries.push(["label", this.expr(textOf(value)!, ctx)]);
        else if (key === "prefixText" || key === "suffixText") entries.push([key, this.expr(value, ctx)]);
        else if (key === "prefixIcon" || key === "suffixIcon") {
          // Icon(Icons.…), or an IconButton (a password's eye): its icon; the tap isn't the field's.
          const icon = unconst(value);
          const kind = icon.k === "call" ? calleeName(icon.callee) : undefined;
          const glyph = icon.k === "call" && kind === "Icon" ? icon.pos[0] : icon.k === "call" && kind === "IconButton" ? (() => {
            const inner = named(icon, "icon");
            const i = inner && unconst(inner);
            return i?.k === "call" && calleeName(i.callee) === "Icon" ? i.pos[0] : undefined;
          })() : undefined;
          if (!glyph) ctx.note(value, "refused", `InputDecoration's ${key} must be Icon(Icons.…).`);
          else {
            entries.push([key, this.expr(glyph, ctx)]);
            const pressed = icon.k === "call" && kind === "IconButton" ? named(icon, "onPressed") : undefined;
            if (key === "suffixIcon" && pressed && this.resolve(pressed, ctx).d.k !== "null") {
              entries.push(["onSuffixTap", this.action(pressed, ctx)]);
              const tooltip = icon.k === "call" ? named(icon, "tooltip") : undefined;
              entries.push(["suffixLabel", tooltip ? this.expr(tooltip, ctx) : quote(iconWords(flutterIconName(glyph) ?? this.expr(glyph, ctx)))]);
            } else if (kind === "IconButton")
              ctx.note(value, "approximated", `InputDecoration's ${key}: an IconButton's icon is shown; only a suffix icon is tappable in Duet. Put a button beside the field.`);
          }
        } else if (["prefix", "suffix", "icon"].includes(key))
          ctx.note(value, "approximated", `InputDecoration's ${key}: a widget beside the text isn't said in Duet; use prefixIcon or prefixText.`);
        else if (key === "border" || key === "enabledBorder") {
          const border = this.inputBorder(value, ctx);
          if (border && !entries.some(([k]) => k === "border" || k === "underline")) entries.push(...border);
        } else if (key === "focusedBorder") {
          const border = this.inputBorder(value, ctx);
          const color = border?.find(([k]) => k === "border")?.[1].match(/color: ([^)]+)\)/)?.[1];
          if (color) entries.push(["focusColor", color]);
        } else if (key === "fillColor") entries.push(["background", this.color(value, ctx)]);
        else if (key === "filled") {
          if (isTrue(value) && !has("fillColor")) entries.push(["background", "Color.surfaceAlt"]);
        } else if (key === "contentPadding") entries.push(["padding", this.insets(value, ctx)]);
        else if (key === "isDense") {
          if (isTrue(value) && !has("contentPadding")) entries.push(["padding", "Insets(x: 12, y: 8)"]);
        } else if (key === "labelStyle" || key === "floatingLabelStyle") styleColor(value, "labelColor");
        else if (key === "hintStyle") styleColor(value, "placeholderColor");
        else if (key === "helperStyle") styleColor(value, "helperColor");
        else if (key === "focusColor") entries.push(["focusColor", this.color(value, ctx)]);
        // Duet's labels sit above the field, and its counters are its own.
        else if (["alignLabelWithHint", "floatingLabelBehavior", "counterText", "counter", "hoverColor", "constraints", "isCollapsed", "errorMaxLines", "helperMaxLines", "hintMaxLines"].includes(key)) continue;
        else ctx.note(value, "refused", `InputDecoration's ${key}: Duet has no equivalent.`);
  }
  // Material's own field, with no border said: a line under it, unfilled.
  if (/^TextField|^TextFormField/.test(args.widget) && !own.some(([key]) => key === "border" || key === "enabledBorder") && !entries.some(([k]) => k === "underline"))
    entries.push(["underline", "true"]);
}

const WIDGETS: Record<string, Handler> = {
  Text(args, ctx) {
    const data = args.pos(0);
    if (!data) throw new Refuse(args.call, "Text needs its text.");
    const entries: Entry[] = [["child", this.expr(data, ctx)]];
    const style = args.get("style");
    if (style)
      try {
        entries.push(...this.textStyle(style, ctx));
      } catch (error) {
        if (!(error instanceof Refuse)) throw error;
        ctx.note(error.at, "refused", error.message);
      }
    for (const key of ["textAlign", "maxLines", "overflow", "softWrap"]) {
      const value = args.get(key);
      if (value) entries.push([key === "textAlign" ? "align" : key, this.expr(value, ctx)]);
    }
    const semantics = args.get("semanticsLabel");
    if (semantics) entries.push(["semanticsLabel", this.expr(semantics, ctx)]);
    // What it inherits: DefaultTextStyle, an AppBar title's size, a ListTile's colours.
    for (const [key, value] of ctx.textDefault ?? []) if (!entries.some(([k]) => k === key)) entries.push([key, value]);
    args.done(["textScaler", "textScaleFactor", "textWidthBasis", "selectionColor", "strutStyle", "locale", "textDirection"]);
    return call("Text", entries);
  },
  SelectableText(args, ctx) {
    return WIDGETS.Text.call(this, args, ctx);
  },
  Column(args, ctx) {
    const entries = flutterFlexDefaults(flexArgs.call(this, args, ctx), true);
    const out = call("Column", [...entries, ["children", this.children(args.get("children"), ctx)]]);
    args.done();
    return out;
  },
  Row(args, ctx) {
    const entries = flutterFlexDefaults(flexArgs.call(this, args, ctx), false);
    const out = call("Row", [...entries, ["children", this.children(args.get("children"), ctx)]]);
    args.done();
    return out;
  },
  Wrap(args, ctx) {
    const entries: Entry[] = [];
    const spacing = args.get("spacing");
    if (spacing) entries.push(["spacing", this.space(spacing, ctx, "spacing")]);
    const run = args.get("runSpacing");
    if (run) entries.push(["runSpacing", this.space(run, ctx, "runSpacing")]);
    for (const key of ["alignment", "runAlignment", "crossAxisAlignment", "direction"]) {
      const value = args.get(key);
      if (value) entries.push([key, this.expr(value, ctx)]);
    }
    entries.push(["children", this.children(args.get("children"), ctx)]);
    args.done();
    return call("Wrap", entries);
  },
  Padding(args, ctx) {
    const padding = args.get("padding");
    const out = withChild.call(this, "Box", [padding && ["padding", this.insets(padding, ctx)]], args.get("child"), ctx);
    args.done();
    return out;
  },
  Center(args, ctx) {
    const out = withChild.call(this, "Box", [["alignment", "Anchor.center"]], args.get("child"), ctx);
    args.done(["widthFactor", "heightFactor"]);
    return out;
  },
  Align(args, ctx) {
    const alignment = args.get("alignment");
    const out = withChild.call(this, "Box", [["alignment", alignment ? this.expr(alignment, ctx) : "Anchor.center"]], args.get("child"), ctx);
    args.done();
    return out;
  },
  Container(args, ctx) {
    const child = args.get("child");
    const entries = tappable.call(this, args, ctx, boxArgs.call(this, args, ctx), child);
    // A decoration image: under the child, filling the box.
    const image = entries.find(([key]) => key === "__image")?.[1];
    if (image) {
      const sized = entries.some(([key]) => key === "height" || key === "aspectRatio");
      const tint = entries.find(([key]) => key === "__tint")?.[1];
      const fill = (layer: string) => call("Positioned", [["top", "0"], ["left", "0"], ["right", "0"], ["bottom", "0"], ["child", layer]]);
      const layers = [fill(image), tint && fill(tint), child && this.widget(child, ctx)].filter(Boolean);
      const rest = entries.filter(([key]) => key !== "__image" && key !== "__tint");
      if (!rest.some(([key]) => key === "clip")) rest.push(["clip", "true"]);
      args.done();
      return call("Box", [...rest, ["child", call("Stack", [sized && ["fit", "StackFit.expand"], ["children", `[${layers.join(", ")}]`]])]]);
    }
    const out = withChild.call(this, "Box", entries, child, ctx);
    args.done();
    return out;
  },
  DecoratedBox(args, ctx) {
    return WIDGETS.Container.call(this, args, ctx);
  },
  AnimatedContainer(args, ctx) {
    const ms = durationMs(args.get("duration"));
    args.get("curve");
    args.get("onEnd");
    const out = WIDGETS.Container.call(this, args, ctx);
    if (!ms) return out;
    // A Box with transition: its colour, size, padding, corners and the rest change smoothly.
    const rest = out.startsWith("Box(") ? out.slice(4) : out.startsWith("SizedBox(") ? out.slice(9) : undefined;
    if (rest !== undefined) return `Box(transition: ${ms}${rest === ")" ? "" : ", "}${rest}`;
    return out;
  },
  Material(args, ctx) {
    args.get("elevation");
    args.get("type");
    const radius = args.get("borderRadius");
    const entries = boxArgs.call(this, args, ctx);
    if (radius) entries.push(["radius", this.radius(radius, ctx)], ["clip", "true"]);
    const out = withChild.call(this, "Box", entries, args.get("child"), ctx);
    args.done();
    return out;
  },
  Card(args, ctx) {
    // Material 3's Card: surface, 12 round, a margin of 4, elevation 1 (outlined: a border; filled: no shadow).
    const variant = args.widget === "Card.outlined" ? "outlined" : args.widget === "Card.filled" ? "filled" : "elevated";
    const child = args.get("child");
    const color = args.get("color");
    const entries: Entry[] = [["background", color ? this.color(color, ctx) : variant === "filled" ? "Color.surfaceAlt" : "Color.surface"]];
    const margin = args.get("margin");
    entries.push(["margin", margin ? this.insets(margin, ctx) : "Space.xs"]);
    let radius = this.size("radii", 12, args.call, ctx, "Card radius");
    let border = variant === "outlined" ? call("Border", [["width", "1"], ["color", "Color.border"]]) : undefined;
    const shape = args.get("shape");
    if (shape) {
      const sh = unconst(shape);
      if (sh.k === "call" && calleeName(sh.callee) === "RoundedRectangleBorder") {
        const r = named(sh, "borderRadius");
        radius = r ? this.radius(r, ctx) : "Radius.none";
        const side = named(sh, "side");
        if (side) border = this.borderSide(side, ctx);
      } else ctx.note(shape, "approximated", "Card's shape: only RoundedRectangleBorder(borderRadius:, side:) is said in Duet.");
    }
    entries.push(["radius", radius]);
    if (border) entries.push(["border", border]);
    const elevation = numberOf(args.get("elevation")) ?? (variant === "elevated" ? 1 : 0);
    if (elevation > 0) entries.push(["shadow", elevation <= 2 ? "Shadow.sm" : elevation <= 6 ? "Shadow.md" : "Shadow.lg"]);
    args.get("clipBehavior");
    entries.push(["clip", "true"]);
    const out = withChild.call(this, "Box", entries, child, ctx);
    args.done(["surfaceTintColor", "shadowColor", "semanticContainer", "borderOnForeground"]);
    return out;
  },
  "Card.outlined"(args, ctx) {
    return WIDGETS.Card.call(this, args, ctx);
  },
  "Card.filled"(args, ctx) {
    return WIDGETS.Card.call(this, args, ctx);
  },
  SizedBox(args, ctx) {
    const child = args.get("child");
    const width = args.get("width");
    const height = args.get("height");
    if (numberOf(width) === Infinity) {
      const inner = child && unconst(child);
      const out = child ? this.widget(child, ctx) : "Empty()";
      if (out.startsWith("Button(")) {
        args.done();
        return out.replace(/\)$/, ", fullWidth: true)");
      }
      // All the width it's offered: Duet's whole share of it.
      void inner;
      args.done();
      const tall = height && numberOf(height) === Infinity;
      return call("Box", [["widthFactor", "1"], height && (tall ? ["heightFactor", "1"] : ["height", this.expr(height, ctx)]), ["child", out]]);
    }
    const w = numberOf(width);
    const h = numberOf(height);
    const inner = ctx.child();
    if (w !== undefined && h !== undefined) inner.paintSize = { w, h };
    inner.ariaLabel = ctx.ariaLabel;
    const out = withChild.call(this, "SizedBox", [width && ["width", this.expr(width, ctx)], height && ["height", this.expr(height, ctx)]], child, inner);
    ctx.ariaLabel = inner.ariaLabel;
    args.done();
    return out;
  },
  "SizedBox.shrink"(args) {
    args.done();
    return "Empty()";
  },
  "SizedBox.square"(args, ctx) {
    const dim = args.get("dimension");
    const inner = ctx.child();
    const side = numberOf(dim);
    if (side !== undefined) inner.paintSize = { w: side, h: side };
    inner.ariaLabel = ctx.ariaLabel;
    const out = withChild.call(this, "SizedBox", [dim && ["width", this.expr(dim, ctx)], dim && ["height", this.expr(dim, ctx)]], args.get("child"), inner);
    ctx.ariaLabel = inner.ariaLabel;
    args.done();
    return out;
  },
  ConstrainedBox(args, ctx) {
    const out = withChild.call(this, "Box", boxArgs.call(this, args, ctx), args.get("child"), ctx);
    args.done();
    return out;
  },
  AspectRatio(args, ctx) {
    const ratio = args.get("aspectRatio");
    const out = withChild.call(this, "Box", [ratio && ["aspectRatio", this.expr(ratio, ctx)]], args.get("child"), ctx);
    args.done();
    return out;
  },
  Opacity(args, ctx) {
    const opacity = args.get("opacity");
    const out = withChild.call(this, "Box", [opacity && ["opacity", this.expr(opacity, ctx)]], args.get("child"), ctx);
    args.done();
    return out;
  },
  ClipRRect(args, ctx) {
    const radius = args.get("borderRadius");
    args.get("clipBehavior");
    const out = withChild.call(this, "Box", [radius && ["radius", this.radius(radius, ctx)], ["clip", "true"]], args.get("child"), ctx);
    args.done();
    return out;
  },
  ClipOval(args, ctx) {
    const out = withChild.call(this, "Box", [["shape", "BoxShape.circle"], ["clip", "true"]], args.get("child"), ctx);
    args.done();
    return out;
  },
  GestureDetector(args, ctx) {
    const child = args.get("child");
    const entries = tappable.call(this, args, ctx, [], child);
    const out = withChild.call(this, "Box", entries, child, ctx);
    args.done(["behavior"]);
    return out;
  },
  InkWell(args, ctx) {
    const child = args.get("child");
    const radius = args.get("borderRadius");
    const entries = tappable.call(this, args, ctx, radius ? [["radius", this.radius(radius, ctx)]] : [], child);
    const out = withChild.call(this, "Box", entries, child, ctx);
    args.done(["splashColor", "highlightColor", "customBorder"]);
    return out;
  },
  Semantics(args, ctx) {
    const label = args.get("label");
    const inner = ctx.child();
    if (label) inner.ariaLabel = this.expr(label, ctx);
    const child = args.get("child");
    args.done(["button", "header", "image", "link"]);
    return child ? this.widget(child, inner) : "Empty()";
  },
  SafeArea(args, ctx) {
    const child = args.get("child");
    args.done(["top", "bottom", "left", "right", "minimum"]);
    return child ? this.widget(child, ctx) : "Empty()";
  },
  Hero(args, ctx) {
    args.get("tag");
    const child = args.get("child");
    ctx.note(args.call, "approximated", "Hero: the shared-element animation is left out.");
    args.done();
    return child ? this.widget(child, ctx) : "Empty()";
  },
  Expanded(args, ctx) {
    const flex = args.get("flex");
    const out = withChild.call(this, "Expanded", [flex && ["flex", this.expr(flex, ctx)]], args.get("child"), ctx);
    args.done();
    return out;
  },
  Flexible(args, ctx) {
    const flex = args.get("flex");
    const fit = args.get("fit");
    const out = withChild.call(this, "Flexible", [flex && ["flex", this.expr(flex, ctx)], fit && ["fit", this.expr(fit, ctx)]], args.get("child"), ctx);
    args.done();
    return out;
  },
  Spacer(args, ctx) {
    const flex = args.get("flex");
    args.done();
    return call("Spacer", [flex && ["flex", this.expr(flex, ctx)]]);
  },
  Divider(args, ctx) {
    const color = args.get("color");
    const thickness = args.get("thickness");
    args.get("height");
    args.done(["indent", "endIndent"]);
    return call("Divider", [color && ["color", this.color(color, ctx)], thickness && ["thickness", this.expr(thickness, ctx)]]);
  },
  Stack(args, ctx) {
    const alignment = args.get("alignment");
    const fit = args.get("fit");
    const clip = args.get("clipBehavior");
    const out = call("Stack", [
      alignment && ["alignment", this.expr(alignment, ctx)],
      fit && ["fit", this.expr(fit, ctx)],
      clip && ["clip", unconst(clip).k === "member" && (unconst(clip) as { name: string }).name === "none" ? "false" : "true"],
      ["children", this.children(args.get("children"), ctx)],
    ]);
    args.done();
    return out;
  },
  Positioned(args, ctx) {
    const entries: Entry[] = [];
    for (const key of ["top", "right", "bottom", "left", "width", "height"]) {
      const value = args.get(key);
      if (value) entries.push([key, this.expr(value, ctx)]);
    }
    const out = withChild.call(this, "Positioned", entries, args.get("child"), ctx);
    args.done();
    return out;
  },
  "Positioned.fill"(args, ctx) {
    const out = withChild.call(this, "Positioned", [["top", "0"], ["right", "0"], ["bottom", "0"], ["left", "0"]], args.get("child"), ctx);
    args.done();
    return out;
  },
  SingleChildScrollView(args, ctx) {
    const direction = args.get("scrollDirection");
    const padding = args.get("padding");
    const out = withChild.call(this, "ScrollView", [direction && ["direction", this.expr(direction, ctx)], padding && ["padding", this.insets(padding, ctx)]], args.get("child"), ctx);
    args.done(["physics", "controller"]);
    return out;
  },
  ListView(args, ctx) {
    const direction = args.get("scrollDirection");
    const horizontal = direction && this.expr(direction, ctx) === "Axis.horizontal";
    const padding = args.get("padding");
    const shrink = args.get("shrinkWrap");
    const physics = args.get("physics");
    const still = (shrink && unconst(shrink).k === "bool" && (unconst(shrink) as { value: boolean }).value) || (physics && /NeverScrollable/.test(calleeName(unconst(physics).k === "call" ? (unconst(physics) as { callee: D }).callee : unconst(physics)) ?? ""));
    const list = call(horizontal ? "Row" : "Column", [!still ? false : padding && ["padding", this.insets(padding, ctx)], ["children", this.children(args.get("children"), ctx)]]);
    args.done(["controller", "primary"]);
    if (still) return list;
    return call("ScrollView", [direction && ["direction", this.expr(direction, ctx)], padding && ["padding", this.insets(padding, ctx)], ["child", list]]);
  },
  "ListView.builder"(args, ctx) {
    const direction = args.get("scrollDirection");
    const horizontal = direction && this.expr(direction, ctx) === "Axis.horizontal";
    const padding = args.get("padding");
    const shrink = args.get("shrinkWrap");
    const physics = args.get("physics");
    const still = Boolean(shrink) || Boolean(physics);
    const list = call(horizontal ? "Row" : "Column", [["children", `[${this.builder(args, ctx, args.widget)}]`]]);
    args.done(["controller", "primary", "itemExtent"]);
    if (still) return padding ? call("Box", [["padding", this.insets(padding, ctx)], ["child", list]]) : list;
    return call("ScrollView", [direction && ["direction", this.expr(direction, ctx)], padding && ["padding", this.insets(padding, ctx)], ["child", list]]);
  },
  "ListView.separated"(args, ctx) {
    const separator = args.get("separatorBuilder");
    let gap: Entry | undefined;
    if (separator?.k === "fn" && !Array.isArray(separator.body)) {
      const s = unconst(separator.body);
      const height = s.k === "call" && calleeName(s.callee) === "SizedBox" ? s.named.find(([k]) => k === "height" || k === "width")?.[1] : undefined;
      if (height) gap = ["gap", this.space(height, ctx, "The separator's size")];
    }
    if (separator?.k === "fn" && !gap) {
      // Any other separator (a Divider): drawn between the items.
      const direction = args.call.named.find(([k]) => k === "scrollDirection")?.[1];
      const horizontal = Boolean(direction && this.expr(direction, ctx) === "Axis.horizontal");
      const scrolls = !args.has("shrinkWrap") && !args.has("physics");
      const padding = args.get("padding");
      args.get("scrollDirection");
      args.get("shrinkWrap");
      args.get("physics");
      const list = call(horizontal ? "Row" : "Column", [["children", `[${this.builder(args, ctx, args.widget, separator, horizontal)}]`]]);
      args.done(["controller", "primary", "itemExtent"]);
      if (!scrolls) return padding ? call("Box", [["padding", this.insets(padding, ctx)], ["child", list]]) : list;
      return call("ScrollView", [direction && ["direction", this.expr(direction, ctx)], padding && ["padding", this.insets(padding, ctx)], ["child", list]]);
    }
    const out = WIDGETS["ListView.builder"].call(this, args, ctx);
    return gap ? out.replace(/(Column|Row)\(children:/, `$1(${gap[0]}: ${gap[1]}, children:`) : out;
  },
  "GridView.count"(args, ctx) {
    const count = args.get("crossAxisCount");
    const main = numberOf(args.get("mainAxisSpacing"));
    const cross = numberOf(args.get("crossAxisSpacing"));
    const padding = args.get("padding");
    const ratio = args.get("childAspectRatio");
    const cells = ctx.child();
    if (ratio) cells.cell = this.expr(ratio, ctx);
    const out = call("Grid", [
      count && ["cols", this.expr(count, ctx)],
      ...gridGaps.call(this, main, cross, args.call, ctx),
      padding && ["padding", this.insets(padding, ctx)],
      ["children", this.children(args.get("children"), cells)],
    ]);
    args.done(["shrinkWrap", "physics", "controller", "primary"]);
    return out;
  },
  "GridView.builder"(args, ctx) {
    const { entries, cells } = gridLayout.call(this, args.get("gridDelegate"), args.call, ctx, "GridView.builder");
    const padding = args.get("padding");
    if (padding) entries.push(["padding", this.insets(padding, ctx)]);
    entries.push(["children", `[${this.builder(args, cells, args.widget)}]`]);
    args.done(["shrinkWrap", "physics", "controller", "primary"]);
    return call("Grid", entries);
  },
  GridView(args, ctx) {
    const { entries, cells } = gridLayout.call(this, args.get("gridDelegate"), args.call, ctx, "GridView");
    const padding = args.get("padding");
    if (padding) entries.push(["padding", this.insets(padding, ctx)]);
    entries.push(["children", this.children(args.get("children"), cells)]);
    args.done(["shrinkWrap", "physics", "controller", "primary"]);
    return call("Grid", entries);
  },
  "GridView.extent"(args, ctx) {
    const extent = args.get("maxCrossAxisExtent");
    if (!extent) throw new Refuse(args.call, "GridView.extent needs maxCrossAxisExtent.");
    const ratio = args.get("childAspectRatio");
    const cells = ctx.child();
    if (ratio) cells.cell = this.expr(ratio, ctx);
    const padding = args.get("padding");
    const out = call("Grid", [
      ["maxItemWidth", this.expr(extent, ctx)],
      ...gridGaps.call(this, numberOf(args.get("mainAxisSpacing")), numberOf(args.get("crossAxisSpacing")), args.call, ctx),
      padding && ["padding", this.insets(padding, ctx)],
      ["children", this.children(args.get("children"), cells)],
    ]);
    args.done(["shrinkWrap", "physics", "controller", "primary"]);
    return out;
  },
  "Image.network"(args, ctx) {
    const src = args.pos(0);
    if (!src) throw new Refuse(args.call, "Image.network needs a URL.");
    const entries: Entry[] = [["src", this.expr(src, ctx)]];
    for (const key of ["fit", "width", "height"]) {
      const value = args.get(key);
      // A width of double.infinity is Duet's own: an image fills the width it's given.
      if (value && numberOf(value) === Infinity && key === "width") continue;
      if (value) entries.push([key, this.expr(value, ctx)]);
    }
    const alt = args.get("semanticLabel");
    if (alt) entries.push(["alt", this.expr(alt, ctx)]);
    // Without a semanticLabel, Flutter's image is decorative.
    else entries.push(["alt", '""'], ["decorative", "true"]);
    args.done(["errorBuilder", "loadingBuilder"]);
    return call("Image", entries);
  },
  "Image.asset"(args, ctx) {
    const src = args.pos(0);
    const s = src && unconst(src);
    if (!(s?.k === "str" && s.parts.length === 1 && typeof s.parts[0] === "string")) throw new Refuse(args.call, "Image.asset needs the asset's path, in quotes.");
    const name = (s.parts[0] as string).split("/").pop()!;
    ctx.note(args.call, "approximated", `Image.asset('${s.parts[0]}') is the project asset "${name}": add it in Studio's assets.`);
    const label = args.get("semanticLabel");
    const entries: Entry[] = [["src", call("Asset", [["name", quote(name)]])], ...(label ? [["alt", this.expr(label, ctx)] as Entry] : [["alt", '""'] as Entry, ["decorative", "true"] as Entry])];
    for (const key of ["fit", "width", "height"]) {
      const value = args.get(key);
      if (value) entries.push([key, this.expr(value, ctx)]);
    }
    args.done();
    return call("Image", entries);
  },
  CircleAvatar(args, ctx) {
    const image = args.get("backgroundImage");
    const radius = numberOf(args.get("radius"));
    const child = args.get("child");
    const entries: Entry[] = [];
    const i = image && unconst(image);
    if (i?.k === "call" && calleeName(i.callee) === "NetworkImage" && i.pos[0]) entries.push(["src", this.expr(i.pos[0], ctx)]);
    else if (image) ctx.note(image, "refused", "CircleAvatar's backgroundImage must be NetworkImage(url).");
    const c = child && unconst(child);
    if (c?.k === "call" && calleeName(c.callee) === "Text" && c.pos[0]) entries.push(["name", this.expr(c.pos[0], ctx)]);
    else if (child) ctx.note(child, "refused", "CircleAvatar's child: Duet's Avatar shows initials from a name (Text('AB')).");
    if (radius !== undefined) entries.push(["size", String(radius * 2)]);
    args.done(["backgroundColor", "foregroundColor"]);
    return call("Avatar", entries);
  },
  Icon(args, ctx) {
    const icon = args.pos(0);
    if (!icon) throw new Refuse(args.call, "Icon needs Icons.….");
    const entries: Entry[] = [["name", this.expr(icon, ctx)]];
    const size = numberOf(args.get("size"));
    if (size !== undefined) entries.push(["size", this.size("iconSizes", size, args.call, ctx, "Icon size")]);
    const color = args.get("color");
    if (color) entries.push(["color", this.color(color, ctx)]);
    else if (ctx.foreground) entries.push(["color", ctx.foreground]);
    args.done(["semanticLabel", "shadows", "fill", "weight", "grade", "opticalSize", "applyTextScaling"]);
    return call("Icon", entries);
  },
  ElevatedButton: button("primary"),
  FilledButton: button("primary"),
  "ElevatedButton.icon": button("primary"),
  "FilledButton.icon": button("primary"),
  // Material 3's filled, tonal and outlined icon buttons: an icon Button in Duet's styles.
  "IconButton.filled": iconButton("primary"),
  "IconButton.filledTonal": iconButton("secondary"),
  "IconButton.outlined": iconButton("secondary"),
  OutlinedButton: button("secondary"),
  "OutlinedButton.icon": button("secondary"),
  "FilledButton.tonal": button("secondary"),
  TextButton: button("ghost"),
  "TextButton.icon": button("ghost"),
  IconButton(args, ctx) {
    const icon = args.get("icon");
    const i = icon && unconst(icon);
    if (!icon) throw new Refuse(args.call, "IconButton needs its icon: Icon(Icons.…).");
    if (!(i?.k === "call" && calleeName(i.callee) === "Icon" && i.pos[0])) {
      // Another widget for its icon (a Badge over a cart icon): that widget, tappable.
      const tooltip = args.get("tooltip");
      const tap = this.callback(args.get("onPressed"), ctx);
      const disabled = tap.find(([key]) => key === "disabled")?.[1];
      const onTap = tap.find(([key]) => key === "onTap")?.[1];
      const label = ctx.ariaLabel ?? (tooltip ? this.expr(tooltip, ctx) : undefined);
      ctx.ariaLabel = undefined;
      args.done(["padding", "constraints", "style", "splashRadius", "visualDensity", "alignment", "highlightColor", "splashColor", "hoverColor", "focusColor", "disabledColor", "mouseCursor", "focusNode", "autofocus", "enableFeedback", "isSelected", "selectedIcon", "color", "iconSize"]);
      return call("Box", [
        ["padding", "Space.sm"],
        ["radius", "Radius.full"],
        onTap && ["onTap", disabled ? `${disabled} ? Actions(actions: []) : ${onTap}` : onTap],
        disabled && ["opacity", `${disabled} ? 0.38 : 1`],
        label && ["ariaLabel", label],
        ["child", this.widget(icon, ctx)],
      ]);
    }
    const name = this.expr(i.pos[0], ctx);
    const tooltip = args.get("tooltip");
    const label = ctx.ariaLabel ?? (tooltip ? this.expr(tooltip, ctx) : quote(iconWords(name)));
    ctx.ariaLabel = undefined;
    const colorD = args.get("color");
    const iconColor = i.named.find(([key]) => key === "color")?.[1];
    const color = colorD ? this.color(colorD, ctx) : iconColor ? this.color(iconColor, ctx) : ctx.foreground;
    const iconSize = numberOf(args.get("iconSize")) ?? numberOf(i.named.find(([key]) => key === "size")?.[1]);
    // A coloured icon button: the icon in a round tappable Box, as Duet's Button has no colour.
    if (color || iconSize !== undefined) {
      const tap = this.callback(args.get("onPressed"), ctx);
      const disabled = tap.find(([key]) => key === "disabled")?.[1];
      const onTap = tap.find(([key]) => key === "onTap")?.[1];
      const glyph = call("Icon", [["name", name], iconSize !== undefined && ["size", this.size("iconSizes", iconSize, args.call, ctx, "Icon size")], color && ["color", color]]);
      args.done(["padding", "constraints", "style", "splashRadius", "visualDensity", "alignment", "highlightColor", "splashColor", "hoverColor", "focusColor", "disabledColor", "mouseCursor", "focusNode", "autofocus", "enableFeedback", "isSelected", "selectedIcon"]);
      return call("Box", [
        ["padding", "Space.sm"],
        ["radius", "Radius.full"],
        onTap && ["onTap", disabled ? `${disabled} ? Actions(actions: []) : ${onTap}` : onTap],
        disabled && ["opacity", `${disabled} ? 0.38 : 1`],
        ["ariaLabel", label],
        ["child", glyph],
      ]);
    }
    const entries: Entry[] = [["icon", name], ["ariaLabel", label], ["style", "ButtonStyle.ghost"]];
    entries.push(...this.callback(args.get("onPressed"), ctx));
    args.done(["padding", "constraints", "style", "splashRadius", "visualDensity", "alignment", "highlightColor", "splashColor", "hoverColor", "focusColor", "disabledColor", "mouseCursor", "focusNode", "autofocus", "enableFeedback"]);
    return call("Button", entries);
  },
  Scaffold(args, ctx) {
    const entries: Entry[] = [];
    const appBar = args.get("appBar");
    if (appBar) entries.push(["appBar", this.widget(appBar, ctx)]);
    const body = args.get("body");
    if (body) entries.push(["body", this.widget(body, ctx)]);
    const bottom = args.get("bottomNavigationBar");
    if (bottom) entries.push(["bottomNavigationBar", this.widget(bottom, ctx)]);
    const background = args.get("backgroundColor");
    if (background) entries.push(["background", this.color(background, ctx)]);
    args.done(["resizeToAvoidBottomInset", "extendBody", "extendBodyBehindAppBar"]);
    return call("Scaffold", entries);
  },
  Chip(args, ctx) {
    // Material 3's chip: 8 round, outlined, a 14 medium label, an avatar before it and a delete button after.
    const label = args.get("label");
    if (!label) throw new Refuse(args.call, "Chip needs a label.");
    const inner = ctx.child();
    const labelColor = args.get("labelStyle");
    inner.textDefault = [["size", this.size("fontSizes", M3.labelLarge, args.call, ctx, "A chip's label")], ["weight", "FontWeight.medium"], ["color", "Color.textMuted"]];
    if (labelColor) inner.textDefault = [...this.textStyle(labelColor, ctx), ...inner.textDefault];
    inner.foreground = "Color.textMuted";
    const avatar = args.get("avatar");
    const deleted = args.get("onDeleted");
    const parts = [
      avatar && this.widget(avatar, inner),
      this.widget(label, inner),
      deleted && this.resolve(deleted, ctx).d.k !== "null" && call("Box", [["onTap", this.action(deleted, ctx)], ["ariaLabel", '"Remove"'], ["child", call("Icon", [["name", "Icons.close"], ["size", this.size("iconSizes", 18, args.call, ctx, "A chip's delete icon")], ["color", "Color.textMuted"]])]]),
    ].filter(Boolean);
    const background = args.get("backgroundColor");
    const side = args.get("side");
    const shape = args.get("shape");
    const sh = shape && unconst(shape);
    let radius = "Radius.md";
    if (sh?.k === "call" && calleeName(sh.callee) === "RoundedRectangleBorder" && named(sh, "borderRadius")) radius = this.radius(named(sh, "borderRadius")!, ctx);
    else if (sh?.k === "call" && calleeName(sh.callee) === "StadiumBorder") radius = "Radius.full";
    else if (shape) ctx.note(shape, "approximated", "Chip's shape: only RoundedRectangleBorder(borderRadius:) or StadiumBorder is said in Duet.");
    const padding = args.get("padding");
    args.done(["deleteIcon", "deleteIconColor", "deleteButtonTooltipMessage", "elevation", "shadowColor", "surfaceTintColor", "materialTapTargetSize", "visualDensity", "clipBehavior", "labelPadding", "color", "iconTheme", "avatarBoxConstraints", "deleteIconBoxConstraints", "chipAnimationStyle", "autofocus", "focusNode"]);
    return call("Box", [
      ["padding", padding ? this.insets(padding, ctx) : "Insets(x: 12, y: 6)"],
      ["radius", radius],
      ["border", side ? this.borderSide(side, ctx) : call("Border", [["width", "1"], ["color", "Color.border"]])],
      background && ["background", this.color(background, ctx)],
      ["child", call("Row", [["gap", "Space.sm"], ["mainAxisSize", "MainAxisSize.min"], ["crossAxisAlignment", "CrossAxisAlignment.center"], ["children", `[${parts.join(", ")}]`]])],
    ]);
  },
  ChoiceChip(args, ctx) {
    // Material 3's choice and filter chips: 32 high, 8 round, outlined; selected, filled in secondaryContainer with a check.
    const label = args.get("label");
    if (!label) throw new Refuse(args.call, `${args.widget} needs a label.`);
    const selected = args.get("selected");
    const on = selected ? this.expr(selected, ctx) : undefined;
    const container = this.m3("secondaryContainer", "Color.surfaceAlt");
    const onContainer = this.m3("onSecondaryContainer", "Color.text");
    const selectedColor = args.get("selectedColor");
    const backgroundColor = args.get("backgroundColor");
    const fill = selectedColor ? this.color(selectedColor, ctx) : container;
    const rest = backgroundColor ? this.color(backgroundColor, ctx) : undefined;
    const inner = ctx.child();
    inner.foreground = pick(on, onContainer, "Color.textMuted");
    inner.textDefault = [["size", this.size("fontSizes", M3.labelLarge, args.call, ctx, "A chip's label")], ["weight", "FontWeight.medium"], ["color", inner.foreground]];
    const labelStyle = args.get("labelStyle");
    if (labelStyle) inner.textDefault = [...this.textStyle(labelStyle, ctx), ...inner.textDefault];
    const check = args.widget !== "ActionChip" && !isFalse(args.get("showCheckmark"));
    const avatar = args.get("avatar");
    const glyph = avatar
      ? this.widget(avatar, inner)
      : check && on && call("If", [["condition", on], ["then", call("Icon", [["name", "Icons.check"], ["size", this.size("iconSizes", 18, args.call, ctx, "A chip's check")], ["color", onContainer]])]]);
    const text = this.widget(label, inner);
    const tap = args.get("onSelected") ?? args.get("onPressed");
    const words_ = textOf(label);
    const entries: Entry[] = [
      ["minHeight", "32"],
      ["padding", "Insets(x: 12)"],
      ["alignment", "Anchor.center"],
      ["radius", "Radius.md"],
      ["background", on ? `${on} ? ${fill} : ${rest ?? "Color.surface"}` : (rest ?? "Color.surface")],
      ["border", on ? `${on} ? ${call("Border", [["width", "0"], ["color", "Color.border"]])} : ${call("Border", [["width", "1"], ["color", "Color.border"]])}` : call("Border", [["width", "1"], ["color", "Color.border"]])],
    ];
    if (tap && this.resolve(tap, ctx).d.k !== "null") entries.push(["onTap", this.actionWith(tap, [{ k: "bool", value: true, from: tap.from, to: tap.to } as D], ctx)], ["ariaLabel", words_ ? this.expr(words_, ctx) : '"Chip"']);
    args.done(["side", "shape", "padding", "elevation", "pressElevation", "shadowColor", "surfaceTintColor", "selectedShadowColor", "checkmarkColor", "iconTheme", "materialTapTargetSize", "visualDensity", "labelPadding", "clipBehavior", "tooltip", "disabledColor", "autofocus", "focusNode", "color", "avatarBorder", "avatarBoxConstraints", "chipAnimationStyle", "onDeleted", "deleteIcon"]);
    return call("Box", [...entries, ["child", call("Row", [["gap", "Space.sm"], ["mainAxisSize", "MainAxisSize.min"], ["crossAxisAlignment", "CrossAxisAlignment.center"], ["children", `[${[glyph, text].filter(Boolean).join(", ")}]`]])]]);
  },
  FilterChip(args, ctx) {
    return WIDGETS.ChoiceChip.call(this, args, ctx);
  },
  ActionChip(args, ctx) {
    return WIDGETS.ChoiceChip.call(this, args, ctx);
  },
  Badge(args, ctx) {
    // Material 3's Badge: a small label over its child, in the error colour (Duet's danger).
    const label = args.get("label");
    const l = label && unconst(label);
    const text = l?.k === "call" && calleeName(l.callee) === "Text" && l.pos[0] ? this.expr(l.pos[0], ctx) : undefined;
    if (label && text === undefined) throw new Refuse(label, "Badge's label must be Text('…').");
    const visible = args.get("isLabelVisible");
    const child = args.get("child");
    const badge = call("Badge", [["label", text ?? '""'], ["tone", "Tone.danger"]]);
    const shown = visible ? call("If", [["condition", this.expr(visible, ctx)], ["then", badge]]) : badge;
    args.done(["backgroundColor", "textColor", "offset", "alignment", "smallSize", "largeSize"]);
    if (!child) return shown;
    ctx.note(args.call, "approximated", "Badge over a widget is a Stack in Duet: the widget, and the badge at its top right.");
    return call("Stack", [["children", `[${this.widget(child, ctx)}, ${call("Positioned", [["top", "-6"], ["right", "-6"], ["child", shown]])}]`]]);
  },
  "Badge.count"(args, ctx) {
    const count = args.get("count");
    const child = args.get("child");
    const visible = args.get("isLabelVisible");
    const plain = call("Badge", [["label", count ? `"\${${this.expr(count, ctx)}}"` : '""'], ["tone", "Tone.danger"]]);
    const badge = visible ? call("If", [["condition", this.expr(visible, ctx)], ["then", plain]]) : plain;
    args.done(["backgroundColor", "textColor"]);
    if (!child) return badge;
    ctx.note(args.call, "approximated", "Badge over a widget is a Stack in Duet: the widget, and the badge at its top right.");
    return call("Stack", [["children", `[${this.widget(child, ctx)}, ${call("Positioned", [["top", "-6"], ["right", "-6"], ["child", badge]])}]`]]);
  },
  FutureBuilder(args, ctx) {
    const future = args.get("future");
    const builder = args.get("builder");
    args.done(["initialData"]);
    if (!future || !builder || builder.k !== "fn" || builder.params.length !== 2)
      throw new Refuse(args.call, "FutureBuilder needs future: Tenant.…(…) and builder: (context, snapshot) { … }.");
    let source = this.resolve(future, ctx).d;
    // A State field holding the future: late final _menu = Tenant.menu(…).
    if (source.k === "id" && ctx.cls.state) {
      const name = source.name;
      const field = ctx.cls.state.members.find((member) => member.kind === "field" && member.name === name);
      if (field?.init) source = unconst(field.init);
    }
    const body: Stmt[] = Array.isArray(builder.body) ? builder.body : [{ s: "return", e: builder.body, from: builder.body.from, to: builder.body.to }];
    const snapshot = builder.params[1];
    // final menu = snapshot.data!: the import's name.
    const named = body.find((stmt): stmt is Extract<Stmt, { s: "var" }> => stmt.s === "var" && Boolean(stmt.init) && mentions(stmt.init!, snapshot));
    const data = this.dataCall(source, ctx, named?.name);
    if (!data) throw new Refuse(future, "A FutureBuilder's future must be Tenant.…(…): Duet loads the store's data itself.");
    const inner = ctx.child();
    inner.snapshot = { param: snapshot, name: data };
    if (named) inner.scope.set(named.name, data);
    return this.widgetFromBody(body.filter((stmt) => stmt !== named), inner, builder);
  },
  Form(args, ctx) {
    const child = args.get("child");
    const key = args.get("key");
    args.done(["autovalidateMode", "onChanged"]);
    const k = key && unconst(key);
    if (!child) return "Empty()";
    if (k?.k === "id") {
      // Form(key: _formKey): a Duet Form; a button's if (_formKey.currentState!.validate()) { … } is its onSubmit.
      const inner = ctx.child();
      inner.form = { key: k.name, id: stateKey(k.name) };
      const out = this.widget(child, inner);
      if (inner.form.onSubmit) return call("Form", [["id", quote(inner.form.id)], ["onSubmit", inner.form.onSubmit], ["child", out]]);
      ctx.note(args.call, "approximated", "Form: no button in it calls validate(); its fields are written as they are, each checking itself.");
      return out;
    }
    ctx.note(args.call, "approximated", "Form: its fields are written as they are; Duet checks each one (required, minLength) itself.");
    return this.widget(child, ctx);
  },
  CircularProgressIndicator(args, ctx) {
    const color = args.get("color");
    args.done(["strokeWidth", "value"]);
    return call("Spinner", [color && ["color", this.color(color, ctx)]]);
  },
  LinearProgressIndicator(args, ctx) {
    const value = args.get("value");
    const color = args.get("color");
    args.done(["backgroundColor", "minHeight"]);
    return call("Progress", [value && ["value", this.expr(value, ctx)], color && ["color", this.color(color, ctx)]]);
  },
  Tooltip(args, ctx) {
    const message = args.get("message");
    const out = withChild.call(this, "Tooltip", [message && ["message", this.expr(message, ctx)]], args.get("child"), ctx);
    args.done();
    return out;
  },
  Visibility(args, ctx) {
    const visible = args.get("visible");
    const child = args.get("child");
    args.done(["maintainSize", "maintainState", "maintainAnimation"]);
    return call("If", [["condition", visible ? this.expr(visible, ctx) : "true"], ["then", child ? this.widget(child, ctx) : "Empty()"]]);
  },
  TextField(args, ctx) {
    const entries: Entry[] = [];
    let state: string | undefined;
    if (args.has("controller") && !args.has("onChanged")) state = this.bound(args, ctx, args.widget);
    else if (args.has("onChanged")) {
      const changed = args.call.named.find(([key]) => key === "onChanged")![1];
      if (this.assignedState(changed, ctx)) state = this.bound(args, ctx, args.widget);
      else {
        args.get("onChanged");
        entries.push(["onChanged", this.actionScoped(changed, ["input.value"], ctx)]);
      }
    }
    if (state) entries.push(["state", quote(state)]);
    inputCommon.call(this, args, ctx, entries);
    const obscure = args.get("obscureText");
    const keyboard = args.get("keyboardType");
    let typed: string | undefined;
    if (keyboard) {
      const k = unconst(keyboard);
      const map: Record<string, string> = { emailAddress: "email", phone: "tel", number: "number", url: "url", text: "text", datetime: "date" };
      const type = k.k === "member" ? map[k.name] : undefined;
      if (type) typed = `InputType.${type}`;
      else if (!(k.k === "member" && k.name === "multiline")) ctx.note(keyboard, "refused", "keyboardType: Duet's input types are text, email, tel, number, url and date.");
    }
    const o = obscure && unconst(obscure);
    if (o && o.k === "bool") {
      if (o.value) typed = "InputType.password";
    } else if (o)
      // Hidden while a state says so (a password's show/hide).
      typed = `${this.expr(o, ctx)} ? InputType.password : ${typed ?? "InputType.text"}`;
    if (typed) entries.push(["type", typed]);
    const lines = numberOf(args.get("maxLines"));
    if (lines !== undefined && lines > 1) entries.push(["rows", String(lines)]);
    const max = args.get("maxLength");
    if (max) entries.push(["maxLength", this.expr(max, ctx)]);
    const enabled = args.get("enabled");
    if (enabled && unconst(enabled).k === "bool") {
      if (!(unconst(enabled) as { value: boolean }).value) entries.push(["disabled", "true"]);
    } else if (enabled) entries.push(["disabled", `!(${this.expr(enabled, ctx)})`]);
    const submitted = args.get("onSubmitted") ?? args.get("onFieldSubmitted");
    if (submitted) entries.push(["onSubmitted", this.actionScoped(submitted, ["input.value"], ctx)]);
    // A field without a label is named for screen readers by its hint, else its state.
    if (!entries.some(([key]) => key === "label"))
      entries.push(["ariaLabel", entries.find(([key]) => key === "placeholder")?.[1] ?? quote(state ? words(state) : "Text field")]);
    const validator = args.get("validator");
    const check = validator && state ? this.validatorCheck(validator, `state.${state}`, ctx) : undefined;
    if (check) entries.push(["error", check]);
    else if (validator) {
      const text = JSON.stringify(validator);
      if (/"isEmpty"|"null"/.test(text)) {
        entries.push(["required", "true"]);
        ctx.note(validator, "approximated", "validator: this field is required: true in Duet, with Duet's own message.");
      } else ctx.note(validator, "approximated", "validator: Duet checks fields with required, minLength and maxLength; this check is left out.");
    }
    args.done(["textInputAction", "autofocus", "textCapitalization", "style", "minLines"]);
    return call("TextField", entries);
  },
  TextFormField(args, ctx) {
    return WIDGETS.TextField.call(this, args, ctx);
  },
  Checkbox(args, ctx) {
    const state = this.bound(args, ctx, args.widget, "value");
    const change = this.takeChange();
    args.done(["activeColor", "checkColor"]);
    return call("Checkbox", [["state", quote(state)], ["ariaLabel", controlName(state, ctx)], change]);
  },
  Switch(args, ctx) {
    const state = this.bound(args, ctx, args.widget, "value");
    const change = this.takeChange();
    args.done(["activeColor", "activeTrackColor"]);
    return call("Switch", [["state", quote(state)], ["ariaLabel", controlName(state, ctx)], change]);
  },
  CheckboxListTile(args, ctx) {
    const state = this.bound(args, ctx, args.widget, "value");
    const change = this.takeChange();
    const title = args.get("title");
    const t = title && unconst(title);
    const label = t?.k === "call" && calleeName(t.callee) === "Text" && t.pos[0] ? this.expr(t.pos[0], ctx) : undefined;
    const subtitle = args.get("subtitle");
    const s = subtitle && unconst(subtitle);
    const helper = s?.k === "call" && calleeName(s.callee) === "Text" && s.pos[0] ? this.expr(s.pos[0], ctx) : undefined;
    args.done(["controlAffinity", "activeColor", "contentPadding", "dense"]);
    return call(args.widget.startsWith("Switch") ? "Switch" : "Checkbox", [["state", quote(state)], label !== undefined && ["label", label], helper !== undefined && ["helperText", helper], change]);
  },
  SwitchListTile(args, ctx) {
    return WIDGETS.CheckboxListTile.call(this, args, ctx);
  },
  Slider(args, ctx) {
    const state = this.bound(args, ctx, args.widget, "value");
    const min = numberOf(args.get("min")) ?? 0;
    const max = numberOf(args.get("max")) ?? 1;
    const divisions = numberOf(args.get("divisions"));
    const label = args.get("label");
    args.done(["activeColor", "inactiveColor"]);
    return call("Slider", [["state", quote(state)], ["min", String(min)], ["max", String(max)], divisions ? ["step", String((max - min) / divisions)] : false, label && ["label", this.expr(label, ctx)]]);
  },
};

// --- more of Flutter, each in Duet's widgets ---------------------------------------

/** A number Dart writes as a constant expression: 0.5, pi / 4, math.pi * 2, -3. */
function evalNumber(d: D | undefined): number | undefined {
  if (!d) return undefined;
  const e = unconst(d);
  const n = numberOf(e);
  if (n !== undefined) return n;
  if (e.k === "id" && e.name === "pi") return Math.PI;
  if (e.k === "member" && e.target.k === "id" && e.target.name === "math" && e.name === "pi") return Math.PI;
  if (e.k === "unary" && e.op === "-") {
    const v = evalNumber(e.child);
    return v === undefined ? undefined : -v;
  }
  if (e.k === "bin") {
    const l = evalNumber(e.l);
    const r = evalNumber(e.r);
    if (l === undefined || r === undefined) return undefined;
    if (e.op === "+") return l + r;
    if (e.op === "-") return l - r;
    if (e.op === "*") return l * r;
    if (e.op === "/") return l / r;
  }
  return undefined;
}

/** Duration(milliseconds: 300), Duration(seconds: 1): in milliseconds. */
function durationMs(d: D | undefined): number | undefined {
  const e = d && unconst(d);
  if (!e || e.k !== "call" || calleeName(e.callee) !== "Duration") return undefined;
  const unit: Record<string, number> = { microseconds: 0.001, milliseconds: 1, seconds: 1000, minutes: 60000 };
  let ms = 0;
  for (const [key, value] of e.named) {
    const n = evalNumber(value);
    if (n === undefined || unit[key] === undefined) return undefined;
    ms += n * unit[key];
  }
  return Math.round(ms);
}

/** Text('…')'s text, or undefined. */
function textOf(d: D | undefined): D | undefined {
  const e = d && unconst(d);
  return e?.k === "call" && ["Text", "SelectableText"].includes(calleeName(e.callee) ?? "") && e.pos[0] ? e.pos[0] : undefined;
}

function lit(n: number, at: Span): D {
  return { k: "num", raw: String(n), from: at.from, to: at.to };
}

function named(e: Extract<D, { k: "call" }>, key: string): D | undefined {
  return e.named.find(([k]) => k === key)?.[1];
}

function isFalse(d: D | undefined): boolean {
  const e = d && unconst(d);
  return e?.k === "bool" && !e.value;
}

function isTrue(d: D | undefined): boolean {
  const e = d && unconst(d);
  return e?.k === "bool" && e.value;
}

/** The first call to one of names anywhere in d. */
function findCall(d: unknown, names: string[]): Extract<D, { k: "call" }> | undefined {
  let found: Extract<D, { k: "call" }> | undefined;
  const walk = (value: unknown) => {
    if (found || !value || typeof value !== "object") return;
    const node = value as { k?: string };
    if (node.k === "call") {
      const call = node as Extract<D, { k: "call" }>;
      const name = calleeName(call.callee);
      if (name && names.includes(name)) {
        found = call;
        return;
      }
    }
    for (const child of Object.values(value)) walk(child);
  };
  walk(d);
  return found;
}

/** A list literal's widgets, or a refusal: these take only a written-out list. */
function listItems(d: D | undefined, what: string): D[] {
  const e = d && unconst(d);
  if (e?.k !== "list" || e.items.some((item) => item.k === "if" || item.k === "for" || item.k === "spread"))
    throw new Refuse(d ?? { from: 0 }, `${what} must be a list written out: [A(...), B(...)].`);
  return e.items as D[];
}

/** Material 3's text sizes, by the textTheme style a widget uses for its text. */
const M3 = { titleLarge: 22, bodyLarge: 16, bodyMedium: 14, labelLarge: 14, labelMedium: 12, labelSmall: 11 };

/** A Material button drawn as a Box, for a style Duet's ButtonStyle can't say. */
function styledButton(this: Converter, args: Args, ctx: Ctx, kind: "filled" | "outlined" | "text" | "elevated", label: string | undefined, icon: string | undefined, style: D | undefined, child?: D): string {
  const s = style && unconst(style);
  const get = (key: string) => (s?.k === "call" ? named(s, key) : undefined);
  const color = (key: string) => {
    const value = get(key);
    if (!value) return undefined;
    const v = unconst(value);
    // WidgetStatePropertyAll(x) / MaterialStatePropertyAll(x): x.
    if (v.k === "call" && /StatePropertyAll$|StateProperty\.all$/.test(calleeName(v.callee) ?? "") && v.pos[0]) return this.color(v.pos[0], ctx);
    return this.color(value, ctx);
  };
  const background = color("backgroundColor") ?? (kind === "filled" ? "Color.primary" : kind === "elevated" ? "Color.surface" : undefined);
  const foreground = color("foregroundColor") ?? (kind === "filled" ? "Color.primaryInk" : "Color.primary");
  const entries: Entry[] = [];
  const padding = get("padding");
  entries.push(["padding", padding ? this.insets(padding, ctx) : icon && !label ? "Space.sm" : "Insets(x: 24, y: 10)"]);
  if (background) entries.push(["background", background]);
  let radius = "Radius.full";
  let border: string | undefined = kind === "outlined" ? call("Border", [["width", "1"], ["color", "Color.border"]]) : undefined;
  const shape = get("shape");
  if (shape) {
    const sh = unconst(shape);
    const name = sh.k === "call" ? calleeName(sh.callee) : undefined;
    if (sh.k === "call" && (name === "RoundedRectangleBorder" || name === "ContinuousRectangleBorder")) {
      const r = named(sh, "borderRadius");
      radius = r ? this.radius(r, ctx) : "Radius.none";
      const side = named(sh, "side");
      if (side) border = this.borderSide(side, ctx);
    } else if (name === "StadiumBorder" || name === "CircleBorder") radius = "Radius.full";
    else ctx.note(shape, "approximated", `${name ?? "This shape"}: the button's corners are fully round in Duet.`);
  }
  entries.push(["radius", radius]);
  const side = get("side");
  if (side) border = this.borderSide(side, ctx);
  if (border) entries.push(["border", border]);
  const elevation = numberOf(get("elevation"));
  if (kind === "elevated" ? elevation !== 0 : elevation !== undefined && elevation > 0) entries.push(["shadow", "Shadow.sm"]);
  const minimum = get("minimumSize");
  const m = minimum && unconst(minimum);
  if (m?.k === "call" && calleeName(m.callee) === "Size" && m.pos.length === 2) {
    const [w, h] = m.pos.map(numberOf);
    if (w !== undefined && w !== Infinity && w > 0) entries.push(["minWidth", String(w)]);
    if (h !== undefined && h > 0) entries.push(["minHeight", String(h)]);
  } else entries.push(["minHeight", "40"]);
  const textStyle = get("textStyle");
  const textEntries: Entry[] = textStyle ? this.textStyle(textStyle, ctx) : [];
  const text = label && call("Text", [["child", label], ["color", foreground], ["weight", "FontWeight.medium"], ...textEntries.filter(([key]) => key !== "color")]);
  const glyph = icon && call("Icon", [["name", icon], ["size", this.size("iconSizes", 18, args.call, ctx, "The button's icon")], ["color", foreground]]);
  // Any other child (a spinner while sending, a styled Text, a Row): in the button's colours and type.
  let own: string | undefined;
  if (child) {
    const at = ctx.child();
    at.foreground = foreground;
    at.textDefault = [["color", foreground], ["weight", "FontWeight.medium"], ["size", this.size("fontSizes", M3.labelLarge, args.call, ctx, "A button's label")], ...textEntries.filter(([key]) => key !== "color")];
    own = this.widget(child, at);
  }
  const inner = own ?? (text && glyph ? call("Row", [["gap", "Space.sm"], ["mainAxisSize", "MainAxisSize.min"], ["children", `[${glyph}, ${text}]`]]) : (text ?? glyph ?? "Empty()"));
  const tap = this.callback(args.get("onPressed"), ctx);
  const disabled = tap.find(([key]) => key === "disabled")?.[1];
  const onTap = tap.find(([key]) => key === "onTap")?.[1];
  if (onTap) entries.push(["onTap", disabled ? `${disabled} ? Actions(actions: []) : ${onTap}` : onTap]);
  if (disabled) entries.push(["opacity", `${disabled} ? 0.38 : 1`]);
  const spoken = child ? spokenText(child) : undefined;
  entries.push(["ariaLabel", ctx.ariaLabel ?? label ?? (spoken ? this.expr(spoken, ctx) : quote("Button"))], ["alignment", "Anchor.center"], ["child", inner]);
  ctx.ariaLabel = undefined;
  for (const key of ["overlayColor", "shadowColor", "surfaceTintColor", "splashFactory", "tapTargetSize", "visualDensity", "animationDuration", "enableFeedback", "alignment", "iconColor", "iconSize", "disabledBackgroundColor", "disabledForegroundColor"]) get(key);
  return call("Box", entries);
}

/** An icon's name as words, for a screen reader: Icons.shopping_bag_outlined → "Shopping bag"; the first in a choice. */
/** Flutter's pickers, as PickDate / PickTime. */
const PICKERS = new Set(["showDatePicker", "showTimePicker", "showDateRangePicker"]);

/** intl's DateFormat skeletons (en_US) as formatDate patterns. */
const DATE_SKELETONS: Record<string, string> = {
  d: "d", E: "EEE", EEEE: "EEEE", MMM: "MMM", MMMM: "MMMM", y: "yyyy", Md: "M/d", MEd: "EEE, M/d", MMMd: "MMM d", MMMEd: "EEE, MMM d",
  MMMMd: "MMMM d", MMMMEEEEd: "EEEE, MMMM d", yM: "M/yyyy", yMd: "M/d/yyyy", yMEd: "EEE, M/d/yyyy", yMMM: "MMM yyyy", yMMMd: "MMM d, yyyy",
  yMMMEd: "EEE, MMM d, yyyy", yMMMM: "MMMM yyyy", yMMMMd: "MMMM d, yyyy", yMMMMEEEEd: "EEEE, MMMM d, yyyy", H: "HH", Hm: "HH:mm", Hms: "HH:mm:ss",
  j: "h a", jm: "h:mm a", jms: "h:mm:ss a",
};

/** A plain string literal's text ('Inter'), or undefined. */
function stringOf(d: D): string | undefined {
  return d.k === "str" && d.parts.length === 1 && typeof d.parts[0] === "string" ? d.parts[0] : d.k === "str" && !d.parts.length ? "" : undefined;
}

/**
 * The Google Fonts family a GoogleFonts call is in: GoogleFonts.playfairDisplay(…)
 * is "Playfair Display", GoogleFonts.getFont('Lato', …) "Lato"; with suffix
 * "TextTheme", GoogleFonts.interTextTheme(…) is "Inter".
 */
function googleFont(e: Extract<D, { k: "call" }>, suffix = ""): string | undefined {
  const name = calleeName(e.callee);
  if (!name?.startsWith("GoogleFonts.")) return undefined;
  const method = name.slice("GoogleFonts.".length);
  if (method === "get" + (suffix || "Font")) return e.pos[0] ? stringOf(unconst(e.pos[0])) : undefined;
  if (suffix ? !method.endsWith(suffix) : /TextTheme$|^(get|as)/.test(method)) return undefined;
  const camel = suffix ? method.slice(0, -suffix.length) : method;
  return camel
    .replace(/([a-z])([A-Z0-9])/g, "$1 $2")
    .replace(/^./, (c) => c.toUpperCase())
    .replace(/ ([a-z])/g, (_, c: string) => " " + c.toUpperCase());
}

/** The Icons.name a glyph shows first (the yes side of a condition), as Flutter writes it. */
function flutterIconName(d: D): string | undefined {
  const e = unconst(d);
  if (e.k === "cond") return flutterIconName(e.y);
  return e.k === "member" && e.target.k === "id" && e.target.name === "Icons" ? "Icons." + e.name : undefined;
}

function iconWords(source: string): string {
  const name = /(?:Material)?Icons\.(\w+)/.exec(source)?.[1] ?? source;
  // A back arrow is what it does, as screen readers name Flutter's own.
  if (/^(arrow_back(_ios(_new)?)?|arrowLeft|chevronLeft)(_(outlined|rounded|sharp))?$/.test(name)) return "Back";
  return words(name.replace(/_(outlined|rounded|sharp|outline|border)$/, ""));
}

/** The words a widget shows, for a screen reader: Text('Send') or, in a choice, its last Text. */
function spokenText(d: D): D | undefined {
  const e = unconst(d);
  if (e.k === "call" && calleeName(e.callee) === "Text") return e.pos[0];
  if (e.k === "cond") return spokenText(e.n) ?? spokenText(e.y);
  if (e.k === "call") {
    for (const [, value] of e.named) {
      const found = spokenText(value);
      if (found) return found;
    }
    for (const value of e.pos) {
      const found = spokenText(value);
      if (found) return found;
    }
  }
  if (e.k === "list") for (const item of e.items) if (item.k !== "if" && item.k !== "for" && item.k !== "spread") {
    const found = spokenText(item as D);
    if (found) return found;
  }
  return undefined;
}

/** Selected or not: Color.a when the condition holds, else Color.b. */
function pick(condition: string | undefined, on: string, off: string): string {
  return condition ? `${condition} ? ${on} : ${off}` : off;
}

/** NavigationBar, BottomNavigationBar and NavigationRail: a bar of tappable destinations. */
function destinations(this: Converter, args: Args, ctx: Ctx, kind: "bar" | "bottom" | "rail"): string {
  const items = listItems(args.get(kind === "bottom" ? "items" : "destinations"), `${args.widget}'s ${kind === "bottom" ? "items" : "destinations"}`);
  const selected = args.get(kind === "bottom" ? "currentIndex" : "selectedIndex");
  const index = selected ? this.expr(selected, ctx) : undefined;
  const tap = args.get(kind === "bottom" ? "onTap" : "onDestinationSelected");
  const selectedColor = args.get("selectedItemColor") ?? args.get("indicatorColor");
  const unselectedColor = args.get("unselectedItemColor");
  const on = selectedColor ? this.color(selectedColor, ctx) : kind === "bottom" ? "Color.primary" : "Color.text";
  const off = unselectedColor ? this.color(unselectedColor, ctx) : "Color.textMuted";
  const cells = items.map((item, i) => {
    const e = unconst(item);
    if (e.k !== "call") throw new Refuse(item, `Each of ${args.widget}'s items is a ${kind === "bottom" ? "BottomNavigationBarItem" : kind === "rail" ? "NavigationRailDestination" : "NavigationDestination"}(icon:, label:).`);
    const active = index !== undefined ? `${index} == ${i}` : undefined;
    const inner = ctx.child();
    inner.foreground = pick(active, on, off);
    const iconD = named(e, "icon");
    const selIconD = named(e, kind === "bottom" ? "activeIcon" : "selectedIcon");
    const icon = iconD ? this.widget(iconD, inner) : "Empty()";
    const shown = selIconD && active ? call("If", [["condition", active], ["then", this.widget(selIconD, inner)], ["else", icon]]) : icon;
    const labelD = named(e, "label");
    const label = labelD ? (textOf(labelD) ? this.expr(textOf(labelD)!, ctx) : this.expr(labelD, ctx)) : quote(`Item ${i + 1}`);
    const glyph = kind === "bottom" ? shown : call("Box", [["padding", "Insets(x: 20, y: 4)"], ["radius", "Radius.full"], ["background", pick(active, kind === "rail" ? "Color.surfaceAlt" : "Color.surface", kind === "rail" ? "Color.surface" : "Color.surfaceAlt")], ["child", shown]]);
    const text = call("Text", [["child", label], ["size", this.size("fontSizes", M3.labelMedium, item, ctx, "A destination's label")], ["weight", "FontWeight.medium"], ["color", pick(active, on, off)]]);
    const entries: Entry[] = [];
    if (tap && this.resolve(tap, ctx).d.k !== "null") entries.push(["onTap", this.actionWith(tap, [lit(i, item)], ctx)]);
    entries.push(["ariaLabel", label], ["padding", "Insets(y: 4)"], ["child", call("Column", [["gap", "Space.xs"], ["crossAxisAlignment", "CrossAxisAlignment.center"], ["children", `[${glyph}, ${text}]`]])]);
    const cell = call("Box", entries);
    return kind === "rail" ? cell : call("Expanded", [["child", cell]]);
  });
  const background = args.get("backgroundColor");
  args.done(["labelBehavior", "type", "elevation", "height", "showSelectedLabels", "showUnselectedLabels", "selectedFontSize", "unselectedFontSize", "iconSize", "animationDuration", "surfaceTintColor", "shadowColor", "labelType", "extended", "minWidth", "groupAlignment", "selectedIconTheme", "unselectedIconTheme", "selectedLabelTextStyle", "unselectedLabelTextStyle", "useIndicator", "leading", "trailing", "overlayColor", "indicatorShape"]);
  if (kind === "rail")
    return call("Box", [["width", "80"], ["padding", "Insets(y: 8)"], ["background", background ? this.color(background, ctx) : "Color.surface"], ["child", call("Column", [["gap", "Space.md"], ["children", `[${cells.join(", ")}]`]])]]);
  return call("Box", [
    ["height", kind === "bar" ? "80" : "56"],
    ["padding", kind === "bar" ? "Insets(y: 12)" : "Insets(y: 4)"],
    ["background", background ? this.color(background, ctx) : kind === "bar" ? "Color.surfaceAlt" : "Color.surface"],
    kind === "bottom" && ["shadow", "Shadow.sm"],
    ["child", call("Row", [["crossAxisAlignment", "CrossAxisAlignment.center"], ["children", `[${cells.join(", ")}]`]])],
  ]);
}

/** A select field from a dropdown: its state, its options, its label. */
function dropdown(this: Converter, args: Args, ctx: Ctx, itemsKey: string, onKey: string): string {
  const state = this.bound(args, ctx, args.widget, itemsKey === "dropdownMenuEntries" ? "initialSelection" : "value", onKey);
  const change = this.takeChange();
  const entries: Entry[] = [["state", quote(state)]];
  if (change) entries.push(change);
  const label = args.get("label");
  if (label) entries.push(["label", textOf(label) ? this.expr(textOf(label)!, ctx) : this.expr(label, ctx)]);
  const decoration = args.get("decoration");
  if (decoration) inputCommon.call(this, args, ctx, entries);
  const hint = args.get("hint") ?? args.get("hintText");
  if (hint) entries.push(["placeholder", textOf(hint) ? this.expr(textOf(hint)!, ctx) : this.expr(hint, ctx)]);
  const items = args.get(itemsKey);
  entries.push(["options", this.children(items, ctx)]);
  if (!entries.some(([key]) => key === "label")) entries.push(["ariaLabel", entries.find(([key]) => key === "placeholder")?.[1] ?? quote(words(state))]);
  args.done(["isExpanded", "underline", "icon", "iconSize", "style", "dropdownColor", "borderRadius", "elevation", "isDense", "menuMaxHeight", "width", "menuHeight", "expandedInsets", "enableFilter", "enableSearch", "requestFocusOnTap", "inputDecorationTheme", "selectedItemBuilder", "focusColor", "alignment", "padding", "itemHeight", "leadingIcon", "trailingIcon"]);
  return call("SelectField", entries);
}

/** One option of a dropdown: SelectOption(value:, label:). */
function option(this: Converter, args: Args, ctx: Ctx, labelKey: string): string {
  const value = args.get("value");
  if (!value) throw new Refuse(args.call, `${args.widget} needs a value.`);
  const labelD = args.get(labelKey);
  const label = labelD ? (textOf(labelD) ? this.expr(textOf(labelD)!, ctx) : this.expr(labelD, ctx)) : this.expr(value, ctx);
  const enabled = args.get("enabled");
  args.done(["onTap", "alignment", "leadingIcon", "trailingIcon", "style"]);
  return call("SelectOption", [["value", this.expr(value, ctx)], ["label", label], enabled && ["disabled", `!(${this.expr(enabled, ctx)})`]]);
}

/** A widget that only lays its child out in a way Duet's boxes already do: the child. */
function passThrough(note?: string): Handler {
  return function (this: Converter, args, ctx) {
    const child = args.get("child") ?? args.get("sliver");
    if (note) ctx.note(args.call, "approximated", note.replace("$", args.widget));
    for (const [key] of args.call.named) args.get(key);
    return child ? this.widget(child, ctx) : "Empty()";
  };
}

/**
 * AnimatedSwitcher's transitionBuilder: (child, animation) => a Fade, Scale
 * or Slide transition of the child (or a Fade of a Scale): Duet's Switcher
 * effect; undefined for any other.
 */
function switchEffect(d: D): string | undefined {
  const fn = unconst(d);
  if (fn.k !== "fn" || fn.params.length !== 2) return undefined;
  const [childName, animation] = fn.params;
  let body: D | undefined = Array.isArray(fn.body) ? undefined : fn.body;
  if (Array.isArray(fn.body) && fn.body.length === 1 && fn.body[0].s === "return") body = fn.body[0].e;
  const isName = (x: D | undefined, name: string) => !!x && unconst(x).k === "id" && (unconst(x) as { name: string }).name === name;
  // What each transition does, from the outside in; the innermost child is the switcher's.
  const kinds: string[] = [];
  let at = body && unconst(body);
  let from: [number, number] | undefined;
  while (at?.k === "call") {
    const name = calleeName(at.callee);
    const inner = named(at, "child");
    if (name === "FadeTransition" && isName(named(at, "opacity"), animation)) kinds.push("fade");
    else if (name === "ScaleTransition" && isName(named(at, "scale"), animation)) kinds.push("scale");
    else if (name === "SlideTransition") {
      // position: Tween<Offset>(begin: Offset(x, y), end: Offset.zero).animate(animation)
      const pos = named(at, "position");
      const anim = pos && unconst(pos);
      if (anim?.k !== "call" || anim.callee.k !== "member" || anim.callee.name !== "animate" || !isName(anim.pos[0], animation)) return undefined;
      const tween = unconst(anim.callee.target);
      if (tween.k !== "call" || calleeName(tween.callee) !== "Tween") return undefined;
      const begin = named(tween, "begin");
      const end = named(tween, "end");
      const b = begin && unconst(begin);
      const e = end && unconst(end);
      if (b?.k !== "call" || calleeName(b.callee) !== "Offset" || !(e && e.k === "member" && calleeName(e) === "Offset.zero")) return undefined;
      const [x, y] = b.pos.map((v) => evalNumber(v));
      if (x === undefined || y === undefined) return undefined;
      from = [x, y];
      kinds.push("slide");
    } else return undefined;
    if (!inner) return undefined;
    if (isName(inner, childName)) break;
    at = unconst(inner);
  }
  const set = [...new Set(kinds)].sort().join("+");
  if (set === "fade") return "fade";
  if (set === "scale") return "scale";
  if (set === "fade+scale") return "pop";
  if (set === "slide" && from) {
    const key = from.join(",");
    return ({ "1,0": "slideLeft", "-1,0": "slideRight", "0,1": "slideUp", "0,-1": "slideDown" } as Record<string, string>)[key];
  }
  return undefined;
}

/** TimeOfDay(hour: 14, minute: 30): "14:30", as PickTime keeps it; undefined when it isn't constant. */
function timeOfDay(d: D): string | undefined {
  const e = unconst(d);
  if (e.k !== "call" || calleeName(e.callee) !== "TimeOfDay") return undefined;
  const hour = numberOf(named(e, "hour")), minute = numberOf(named(e, "minute"));
  if (hour === undefined || minute === undefined || hour > 23 || minute > 59) return undefined;
  return quote(`${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`);
}

/**
 * A CustomScrollView's SliverAppBar: Duet's CollapsingBar, its toolbar
 * (leading, title, actions) and its FlexibleSpaceBar's title and picture.
 */
function collapsingBar(this: Converter, args: Args, ctx: Ctx): string {
  const toolbar = args.get("toolbarHeight");
  const expanded = args.get("expandedHeight");
  const collapsed = args.get("collapsedHeight") ?? toolbar;
  const pinned = args.get("pinned");
  const floating = args.get("floating");
  const snap = args.get("snap");
  if (snap && !isFalse(snap)) ctx.note(snap, "approximated", "SliverAppBar's snap: Duet's floating bar comes back as far as it's scrolled up, rather than all at once.");
  const bottom = args.get("bottom");
  if (bottom) ctx.note(bottom, "approximated", "SliverAppBar's bottom: put the TabBar under the bar, in what scrolls.");
  const inner = ctx.child();
  const foreground = args.get("foregroundColor");
  if (foreground) inner.foreground = this.color(foreground, ctx);
  const titled = (from: Ctx) => {
    const t = from.child();
    t.textDefault = [["size", this.size("fontSizes", M3.titleLarge, args.call, ctx, "The app bar title's size")], ...(inner.foreground ? ([["color", inner.foreground]] as Entry[]) : [])];
    return t;
  };
  const leading = args.get("leading");
  const barTitle = args.get("title");
  const actions = args.get("actions");
  const background = args.get("backgroundColor");
  const space = args.get("flexibleSpace");
  const entries: (Entry | Skipped)[] = [
    ["height", expanded ? this.expr(expanded, ctx) : toolbar ? this.expr(toolbar, ctx) : "56"],
    collapsed && ["collapsedHeight", this.expr(collapsed, ctx)],
    // Flutter's SliverAppBar scrolls away unless it's pinned.
    !(pinned && isTrue(pinned)) && ["pinned", pinned ? this.expr(pinned, ctx) : "false"],
    floating && !isFalse(floating) && ["floating", this.expr(floating, ctx)],
    background && ["color", this.color(background, ctx)],
    leading && ["leading", this.widget(leading, inner)],
    barTitle && ["barTitle", this.widget(barTitle, titled(inner))],
    actions && ["actions", this.children(actions, inner)],
  ];
  if (space) {
    const s = unconst(space);
    if (s.k === "call" && calleeName(s.callee) === "FlexibleSpaceBar") {
      const title = named(s, "title");
      const picture = named(s, "background");
      if (title) entries.push(["title", this.widget(title, titled(inner))]);
      if (picture) entries.push(["background", this.widget(picture, inner)]);
      for (const [key, value] of s.named)
        if (!["title", "background", "collapseMode", "stretchModes", "key"].includes(key))
          ctx.note(value, "approximated", `FlexibleSpaceBar's ${key}: Duet's title sits at the bottom-left, half as big again until the bar is collapsed.`);
    } else entries.push(["background", this.widget(space, inner)]);
  }
  args.done(["automaticallyImplyLeading", "elevation", "scrolledUnderElevation", "surfaceTintColor", "shadowColor", "forceElevated", "centerTitle", "titleSpacing", "iconTheme", "actionsIconTheme", "systemOverlayStyle", "stretch", "onStretchTrigger", "primary", "shape", "titleTextStyle", "leadingWidth", "clipBehavior", "toolbarTextStyle", "forceMaterialTransparency", "excludeHeaderSemantics", "stretchTriggerOffset"]);
  return call("CollapsingBar", entries);
}

/** PageView / PageView.builder: Duet's PageView; onPageChanged: (i) => … as onPage, i its event.value. */
function pageView(this: Converter, args: Args, ctx: Ctx, children: string): string {
  const changed = args.get("onPageChanged");
  const direction = args.get("scrollDirection");
  const vertical = direction && unconst(direction).k === "member" && (unconst(direction) as { name: string }).name === "vertical";
  let onPage: string | undefined;
  if (changed) {
    const c = unconst(changed);
    if (c.k === "fn" && c.params.length === 1) {
      const inner = ctx.child();
      inner.scope.set(c.params[0], "event.value");
      onPage = this.actions(Array.isArray(c.body) ? c.body : [{ s: "expr", e: c.body, from: c.body.from, to: c.body.to }], inner, c);
    } else onPage = this.action(changed, ctx);
  }
  args.done(["controller", "physics", "pageSnapping", "reverse", "padEnds", "allowImplicitScrolling", "clipBehavior", "scrollDirection", "itemCount"]);
  return call("PageView", [vertical && ["direction", "Axis.vertical"], onPage && ["onPage", onPage], ["children", children]]);
}

/** AnimatedOpacity and its kin: the Box property, with Duet's transition for the change. */
function animated(property: string, convert: (this: Converter, value: D, ctx: Ctx) => string): Handler {
  return function (this: Converter, args, ctx) {
    const flutterKey = { opacity: "opacity", padding: "padding", scale: "scale", rotate: "turns", alignment: "alignment" }[property]!;
    const value = args.get(flutterKey);
    const ms = durationMs(args.get("duration"));
    args.get("curve");
    args.get("onEnd");
    const entries: Entry[] = [];
    if (value) entries.push([property, convert.call(this, value, ctx)]);
    if (ms) entries.push(["transition", String(ms)]);
    const out = withChild.call(this, "Box", entries, args.get("child"), ctx);
    args.done();
    return out;
  };
}

/** IconButton.filled and its kin: Button(icon:, ariaLabel:, style:), the tooltip its name. */
function iconButton(style: string): Handler {
  return function (this: Converter, args, ctx) {
    const icon = args.get("icon");
    const i = icon && unconst(icon);
    if (!(i?.k === "call" && calleeName(i.callee) === "Icon" && i.pos[0])) throw new Refuse(args.call, `${args.widget}'s icon must be Icon(Icons.…).`);
    const name = this.expr(i.pos[0], ctx);
    const tooltip = args.get("tooltip");
    const label = ctx.ariaLabel ?? (tooltip ? this.expr(tooltip, ctx) : quote(iconWords(name)));
    ctx.ariaLabel = undefined;
    const entries: Entry[] = [["icon", name], ["ariaLabel", label], ["style", `ButtonStyle.${style}`]];
    entries.push(...this.callback(args.get("onPressed"), ctx));
    args.done(["padding", "constraints", "style", "splashRadius", "visualDensity", "alignment", "highlightColor", "splashColor", "hoverColor", "focusColor", "disabledColor", "mouseCursor", "focusNode", "autofocus", "enableFeedback", "isSelected", "selectedIcon", "color", "iconSize"]);
    return call("Button", entries);
  };
}

const MORE_WIDGETS: Record<string, Handler> = {
  AppBar(args, ctx) {
    const title = args.get("title");
    const actions = args.get("actions");
    const leading = args.get("leading");
    const background = args.get("backgroundColor");
    const foreground = args.get("foregroundColor");
    const centered = isTrue(args.get("centerTitle"));
    const height = numberOf(args.get("toolbarHeight")) ?? 56;
    const elevation = numberOf(args.get("elevation"));
    const bottom = args.get("bottom");
    const inner = ctx.child();
    if (foreground) inner.foreground = this.color(foreground, ctx);
    const titleCtx = inner.child();
    titleCtx.textDefault = [["size", this.size("fontSizes", M3.titleLarge, args.call, ctx, "The app bar title's size")], ...(inner.foreground ? ([["color", inner.foreground]] as Entry[]) : [])];
    const titleStyle = args.get("titleTextStyle");
    if (titleStyle) titleCtx.textDefault = [...this.textStyle(titleStyle, ctx), ...titleCtx.textDefault];
    let lead = leading ? this.widget(leading, inner) : undefined;
    if (!lead && ctx.drawers?.left) {
      lead = ctx.drawers.left;
      ctx.drawers.usedLeft = true;
    }
    const middle = title ? this.widget(title, titleCtx) : "Empty()";
    const acts = actions ? this.children(actions, inner).slice(1, -1) : "";
    let end = acts;
    if (ctx.drawers?.right) {
      end = [acts, ctx.drawers.right].filter(Boolean).join(", ");
      ctx.drawers.usedRight = true;
    }
    const children = [lead, call("Expanded", [["child", centered ? call("Box", [["alignment", "Anchor.center"], ["child", middle]]) : middle]]), end].filter(Boolean);
    const row = call("Row", [["gap", "Space.md"], ["crossAxisAlignment", "CrossAxisAlignment.center"], ["children", `[${children.join(", ")}]`]]);
    const bar = call("Box", [
      ["height", String(height)],
      ["padding", `Insets(left: ${lead ? 4 : 16}, right: ${end ? 4 : 16})`],
      ["background", background ? this.color(background, ctx) : this.m3("surface", "Color.background")],
      elevation !== undefined && elevation > 0 && ["shadow", "Shadow.sm"],
      ["child", row],
    ]);
    args.done(["automaticallyImplyLeading", "scrolledUnderElevation", "surfaceTintColor", "titleSpacing", "shadowColor", "iconTheme", "actionsIconTheme", "systemOverlayStyle", "leadingWidth", "primary", "toolbarOpacity", "bottomOpacity", "forceMaterialTransparency", "clipBehavior", "shape", "flexibleSpace", "floating", "pinned", "snap", "expandedHeight", "stretch", "collapsedHeight"]);
    return bottom ? call("Column", [["children", `[${bar}, ${this.widget(bottom, inner)}]`]]) : bar;
  },
  SliverAppBar(args, ctx) {
    if (args.get("expandedHeight") || args.get("flexibleSpace")) ctx.note(args.call, "approximated", "SliverAppBar's expanded part: Duet's app bar doesn't collapse as it scrolls.");
    return MORE_WIDGETS.AppBar.call(this, args, ctx);
  },
  ListTile(args, ctx) {
    const get = (key: string) => args.get(key);
    const titleD = get("title");
    const subtitleD = get("subtitle");
    const leadingD = get("leading");
    const trailingD = get("trailing");
    const selectedD = get("selected");
    const selected = selectedD && !isFalse(selectedD) ? this.expr(selectedD, ctx) : undefined;
    const enabledD = get("enabled");
    const disabled = enabledD && !isTrue(enabledD) ? `!(${this.expr(enabledD, ctx)})` : undefined;
    const selectedColor = get("selectedColor");
    const on = selectedColor ? this.color(selectedColor, ctx) : "Color.primary";
    const textColor = get("textColor");
    const iconColor = get("iconColor");
    const titleCtx = ctx.child();
    titleCtx.textDefault = [["size", "FontSize.md"], ["color", pick(selected, on, textColor ? this.color(textColor, ctx) : "Color.text")]];
    const subCtx = ctx.child();
    subCtx.textDefault = [["size", this.size("fontSizes", M3.bodyMedium, args.call, ctx, "A subtitle's size")], ["color", "Color.textMuted"]];
    const sideCtx = ctx.child();
    sideCtx.foreground = pick(selected, on, iconColor ? this.color(iconColor, ctx) : "Color.textMuted");
    const text = [titleD && this.widget(titleD, titleCtx), subtitleD && this.widget(subtitleD, subCtx)].filter(Boolean) as string[];
    const middle = call("Expanded", [["child", text.length === 1 ? text[0] : call("Column", [["crossAxisAlignment", "CrossAxisAlignment.start"], ["children", `[${text.join(", ")}]`]])]]);
    const row = call("Row", [["gap", "Space.md"], ["crossAxisAlignment", "CrossAxisAlignment.center"], ["children", `[${[leadingD && this.widget(leadingD, sideCtx), middle, trailingD && this.widget(trailingD, sideCtx)].filter(Boolean).join(", ")}]`]]);
    const padding = get("contentPadding");
    const dense = isTrue(get("dense"));
    const entries: Entry[] = [
      ["minHeight", String(subtitleD ? 72 : dense ? 48 : 56)],
      ["padding", padding ? this.insets(padding, ctx) : "Insets(left: 16, right: 24, top: 8, bottom: 8)"],
    ];
    const tile = get("tileColor");
    const selectedTile = get("selectedTileColor");
    if (tile || selectedTile) entries.push(["background", pick(selected && selectedTile ? selected : undefined, selectedTile ? this.color(selectedTile, ctx) : "Color.surface", tile ? this.color(tile, ctx) : "Color.surface")]);
    const shape = get("shape");
    const sh = shape && unconst(shape);
    if (sh?.k === "call" && calleeName(sh.callee) === "RoundedRectangleBorder" && named(sh, "borderRadius")) entries.push(["radius", this.radius(named(sh, "borderRadius")!, ctx)]);
    else if (shape) ctx.note(shape, "approximated", "ListTile's shape: only RoundedRectangleBorder(borderRadius:) is a Duet radius.");
    if (disabled) entries.push(["opacity", `${disabled} ? 0.38 : 1`]);
    const tapped = tappable.call(this, args, ctx, entries, titleD);
    args.done(["visualDensity", "horizontalTitleGap", "minVerticalPadding", "minLeadingWidth", "isThreeLine", "focusColor", "hoverColor", "splashColor", "mouseCursor", "titleTextStyle", "subtitleTextStyle", "leadingAndTrailingTextStyle", "enableFeedback", "titleAlignment", "minTileHeight"]);
    return call("Box", [...tapped, ["child", row]]);
  },
  Scaffold(args, ctx) {
    const inner = ctx.child();
    const drawers: NonNullable<Ctx["drawers"]> = {};
    for (const [key, side] of [["drawer", "left"], ["endDrawer", "right"]] as const) {
      const d = args.get(key);
      if (!d) continue;
      const dr = unconst(d);
      const kind = dr.k === "call" ? calleeName(dr.callee) : undefined;
      const dctx = ctx.child();
      // Tapping an item closes the drawer itself in Duet (navigating does); Navigator.pop there does nothing more.
      dctx.closes = "";
      let content: string;
      if (dr.k === "call" && kind === "NavigationDrawer") content = call("Column", [["children", this.children(named(dr, "children"), dctx)]]);
      else if (dr.k === "call" && kind === "Drawer") content = named(dr, "child") ? this.widget(named(dr, "child")!, dctx) : "Empty()";
      else content = this.widget(d, dctx);
      const width = dr.k === "call" ? numberOf(named(dr, "width")) : undefined;
      const background = dr.k === "call" ? named(dr, "backgroundColor") : undefined;
      if (background) content = call("Box", [["background", this.color(background, ctx)], ["child", content]]);
      drawers[side] = call("Drawer", [
        ["trigger", call("TriggerButton", [["icon", "Icons.menu"], ["ariaLabel", quote(side === "left" ? "Open menu" : "Open panel")], ["style", "ButtonStyle.ghost"]])],
        ["side", `Side.${side}`],
        ["width", String(width ?? 304)],
        ["child", content],
      ]);
    }
    inner.drawers = drawers;
    const entries: Entry[] = [];
    const appBar = args.get("appBar");
    if (appBar) entries.push(["appBar", this.widget(appBar, inner)]);
    const body = args.get("body");
    if (body) entries.push(["body", this.widget(body, ctx)]);
    let bottom = args.get("bottomNavigationBar") ? this.widget(args.get("bottomNavigationBar")!, ctx) : undefined;
    const footer = args.get("persistentFooterButtons");
    if (footer) {
      const row = call("Box", [["padding", "Space.sm"], ["background", "Color.surface"], ["child", call("Row", [["mainAxisAlignment", "MainAxisAlignment.end"], ["gap", "Space.sm"], ["children", this.children(footer, ctx)]])]]);
      bottom = bottom ? call("Column", [["children", `[${row}, ${bottom}]`]]) : row;
    }
    if (bottom) entries.push(["bottomNavigationBar", bottom]);
    const background = args.get("backgroundColor");
    if (background) entries.push(["background", this.color(background, ctx)]);
    // What floats over the page: pinned to the screen.
    const floating: string[] = [];
    const fab = args.get("floatingActionButton");
    if (fab) {
      const location = args.get("floatingActionButtonLocation");
      const where = location && unconst(location).k === "member" ? (unconst(location) as { name: string }).name : "endFloat";
      const button = this.widget(fab, ctx);
      // Flutter's locations: start, center or end; floating, docked or at the top (over the app bar's edge); mini ones 4 further in.
      const known = /^(mini)?(start|center|end)(Float|Docked|Top|Contained)$/i.exec(where.replace(/^mini(\w)/, (_, c: string) => "mini" + c.toLowerCase()));
      if (!known) ctx.note(location!, "approximated", `FloatingActionButtonLocation.${where} is drawn at the bottom corner.`);
      const mini = !!known?.[1];
      const side = known?.[2].toLowerCase() ?? "end";
      const kind = known?.[3] ?? "Float";
      const inset = String(mini ? 20 : 16);
      // At the top: its middle on the app bar's bottom edge (56 high); else above the bottom bar.
      const vertical: Entry = kind === "Top" ? ["top", String(56 - (mini ? 20 : 28))] : ["bottom", String(bottom ? 96 : mini ? 20 : 16)];
      if (side === "center") floating.push(call("Positioned", [["fixed", "true"], vertical, ["left", "0"], ["right", "0"], ["child", call("Box", [["alignment", "Anchor.center"], ["child", button]])]]));
      else if (side === "start") floating.push(call("Positioned", [["fixed", "true"], vertical, ["left", inset], ["child", button]]));
      else floating.push(call("Positioned", [["fixed", "true"], vertical, ["right", inset], ["child", button]]));
    }
    const sheet = args.get("bottomSheet");
    if (sheet) floating.push(call("Positioned", [["fixed", "true"], ["bottom", "0"], ["left", "0"], ["right", "0"], ["child", this.widget(sheet, ctx)]]));
    // A drawer with no app bar to sit in: its button, top left.
    if (drawers.left && !drawers.usedLeft) floating.push(call("Positioned", [["fixed", "true"], ["top", "8"], ["left", "8"], ["child", drawers.left]]));
    if (drawers.right && !drawers.usedRight) floating.push(call("Positioned", [["fixed", "true"], ["top", "8"], ["right", "8"], ["child", drawers.right]]));
    args.done(["resizeToAvoidBottomInset", "extendBody", "extendBodyBehindAppBar", "primary", "drawerScrimColor", "drawerEdgeDragWidth", "drawerEnableOpenDragGesture", "endDrawerEnableOpenDragGesture", "onDrawerChanged", "onEndDrawerChanged", "restorationId", "floatingActionButtonAnimator"]);
    const scaffold = call("Scaffold", entries);
    return floating.length ? call("Stack", [["children", `[${[scaffold, ...floating].join(", ")}]`]]) : scaffold;
  },
  Drawer(args, ctx) {
    const child = args.get("child");
    const inner = ctx.child();
    inner.closes = "";
    const out = call("Drawer", [["trigger", call("TriggerButton", [["icon", "Icons.menu"], ["ariaLabel", '"Open menu"'], ["style", "ButtonStyle.ghost"]])], ["child", child ? this.widget(child, inner) : "Empty()"]]);
    for (const [key] of args.call.named) args.get(key);
    return out;
  },
  DrawerHeader(args, ctx) {
    const decoration = args.get("decoration");
    const entries: Entry[] = [["padding", "Insets(left: 16, top: 16, right: 16, bottom: 8)"], ["minHeight", "160"]];
    if (decoration) entries.push(...boxArgs.call(this, new Args({ ...args.call, named: [["decoration", decoration]] }, ctx, "DrawerHeader"), ctx));
    const out = withChild.call(this, "Box", entries, args.get("child"), ctx);
    args.done(["margin", "duration", "curve", "padding"]);
    return out;
  },
  FloatingActionButton(args, ctx) {
    // Material 3's FAB: a 56 square, 16 round (small 40/12, large 96/28), elevation 6, in the primary colour.
    const [side, round, glyph] = args.widget.endsWith(".small") ? [40, 12, 24] : args.widget.endsWith(".large") ? [96, 28, 36] : [56, 16, 24];
    const extended = args.widget.endsWith(".extended");
    const child = args.get(extended ? "label" : "child");
    const iconD = extended ? args.get("icon") : undefined;
    const tooltip = args.get("tooltip");
    const background = args.get("backgroundColor");
    const foreground = args.get("foregroundColor");
    const inner = ctx.child();
    inner.foreground = foreground ? this.color(foreground, ctx) : this.m3("onPrimaryContainer", "Color.primaryInk");
    inner.textDefault = [["size", this.size("fontSizes", M3.labelLarge, args.call, ctx, "A FAB's label")], ["weight", "FontWeight.medium"], ["color", inner.foreground]];
    const sized = (d: D) => {
      const u = unconst(d);
      // An icon without a size of its own is the FAB's.
      if (u.k === "call" && calleeName(u.callee) === "Icon" && !named(u, "size")) return this.widget({ ...u, named: [...u.named, ["size", { k: "num", value: glyph, raw: String(glyph), from: u.from, to: u.to } as D]] }, inner);
      return this.widget(d, inner);
    };
    const parts = [iconD && sized(iconD), child && sized(child)].filter(Boolean) as string[];
    const tap = this.callback(args.get("onPressed"), ctx);
    const onTap = tap.find(([key]) => key === "onTap")?.[1];
    const glyphName = parts.find((part) => /Icons\./.test(part));
    const label = tooltip ? this.expr(tooltip, ctx) : textOf(child) ? this.expr(textOf(child)!, ctx) : glyphName ? quote(iconWords(glyphName)) : '"Action"';
    const elevation = numberOf(args.get("elevation"));
    const shape = args.get("shape");
    const sh = shape && unconst(shape);
    let radius = this.size("radii", round, args.call, ctx, "A FAB's corners");
    if (sh?.k === "call" && calleeName(sh.callee) === "CircleBorder") radius = "Radius.full";
    else if (sh?.k === "call" && calleeName(sh.callee) === "RoundedRectangleBorder" && named(sh, "borderRadius")) radius = this.radius(named(sh, "borderRadius")!, ctx);
    else if (shape) ctx.note(shape, "approximated", "A FAB's shape: only CircleBorder or RoundedRectangleBorder(borderRadius:) is said in Duet.");
    args.done(["heroTag", "mini", "focusElevation", "hoverElevation", "highlightElevation", "disabledElevation", "splashColor", "hoverColor", "focusColor", "clipBehavior", "isExtended", "materialTapTargetSize", "mouseCursor", "enableFeedback", "autofocus", "focusNode", "extendedPadding", "extendedTextStyle", "extendedIconLabelSpacing", "enableFeedback"]);
    return call("Box", [
      extended ? ["minHeight", "56"] : ["width", String(side)],
      !extended && ["height", String(side)],
      extended && ["padding", "Insets(x: 16)"],
      ["alignment", "Anchor.center"],
      ["radius", radius],
      ["background", background ? this.color(background, ctx) : this.m3("primaryContainer", "Color.primary")],
      elevation !== 0 && ["shadow", elevation === undefined || elevation > 2 ? "Shadow.md" : "Shadow.sm"],
      onTap && ["onTap", onTap],
      ["ariaLabel", label],
      ["child", parts.length === 1 ? parts[0] : call("Row", [["gap", this.size("spacing", 12, args.call, ctx, "A FAB's gap")], ["mainAxisSize", "MainAxisSize.min"], ["crossAxisAlignment", "CrossAxisAlignment.center"], ["children", `[${parts.join(", ")}]`]])],
    ]);
  },
  "FloatingActionButton.extended"(args, ctx) {
    return MORE_WIDGETS.FloatingActionButton.call(this, args, ctx);
  },
  "FloatingActionButton.small"(args, ctx) {
    return MORE_WIDGETS.FloatingActionButton.call(this, args, ctx);
  },
  "FloatingActionButton.large"(args, ctx) {
    return MORE_WIDGETS.FloatingActionButton.call(this, args, ctx);
  },
  NavigationBar(args, ctx) {
    return destinations.call(this, args, ctx, "bar");
  },
  BottomNavigationBar(args, ctx) {
    return destinations.call(this, args, ctx, "bottom");
  },
  NavigationRail(args, ctx) {
    return destinations.call(this, args, ctx, "rail");
  },
  DefaultTabController(args, ctx) {
    const child = args.get("child");
    if (!child) throw new Refuse(args.call, "DefaultTabController needs a child with a TabBar and a TabBarView.");
    const bar = findCall(child, ["TabBar", "TabBar.secondary"]);
    const view = findCall(child, ["TabBarView"]);
    if (!bar || !view) throw new Refuse(args.call, "DefaultTabController: Duet's Tabs needs both its TabBar(tabs:) and its TabBarView(children:).");
    const tabs = listItems(named(bar, "tabs"), "TabBar's tabs");
    const views = listItems(named(view, "children"), "TabBarView's children");
    if (tabs.length !== views.length) throw new Refuse(view, `The TabBar has ${tabs.length} tabs and the TabBarView ${views.length} views.`);
    const labels = tabs.map((tab, i) => {
      const t = unconst(tab);
      const text = t.k === "call" ? (named(t, "text") ?? textOf(named(t, "child"))) : undefined;
      if (text) return this.expr(text, ctx);
      const icon = t.k === "call" ? named(t, "icon") : undefined;
      const glyph = icon && unconst(icon).k === "call" ? (unconst(icon) as Extract<D, { k: "call" }>).pos[0] : undefined;
      if (glyph) {
        ctx.note(tab, "approximated", "A tab with only an icon is labelled with the icon's name in Duet.");
        return quote(iconWords(this.expr(glyph, ctx)));
      }
      throw new Refuse(tab, `Tab ${i + 1}: Duet's tabs are labelled, Tab(text: '…').`);
    });
    const inner = ctx.child();
    inner.tabs = {
      bar: bar.from,
      view: view.from,
      out: call("Tabs", [["tabs", `[${views.map((v, i) => call("Tab", [["label", labels[i]], ["child", this.widget(v, ctx)]])).join(", ")}]`], numberOf(args.get("initialIndex")) && ["initial", String(numberOf(args.get("initialIndex")))]]),
    };
    args.done(["length", "initialIndex", "animationDuration"]);
    return this.widget(child, inner);
  },
  TabBar(args, ctx) {
    if (ctx.tabs?.bar !== args.call.from) throw new Refuse(args.call, "A TabBar goes with a TabBarView in a DefaultTabController.");
    for (const [key] of args.call.named) args.get(key);
    return "Empty()";
  },
  TabBarView(args, ctx) {
    if (ctx.tabs?.view !== args.call.from) throw new Refuse(args.call, "A TabBarView goes with a TabBar in a DefaultTabController.");
    for (const [key] of args.call.named) args.get(key);
    return ctx.tabs.out;
  },
  DropdownButton(args, ctx) {
    return dropdown.call(this, args, ctx, "items", "onChanged");
  },
  DropdownButtonFormField(args, ctx) {
    return dropdown.call(this, args, ctx, "items", "onChanged");
  },
  DropdownMenu(args, ctx) {
    return dropdown.call(this, args, ctx, "dropdownMenuEntries", "onSelected");
  },
  DropdownMenuItem(args, ctx) {
    return option.call(this, args, ctx, "child");
  },
  DropdownMenuEntry(args, ctx) {
    return option.call(this, args, ctx, "label");
  },
  SegmentedButton(args, ctx) {
    if (isTrue(args.get("multiSelectionEnabled"))) throw new Refuse(args.call, "A SegmentedButton choosing several: Duet's segments choose one. Use FilterChips for several.");
    const segments = listItems(args.get("segments"), "SegmentedButton's segments");
    const selected = args.get("selected");
    const sel = selected && unconst(selected);
    const current = sel?.k === "map" && sel.entries.length === 1 ? this.expr(sel.entries[0][0], ctx) : selected ? this.expr(selected, ctx) : undefined;
    const change = args.get("onSelectionChanged");
    const state = change ? this.assignedState(change, ctx) : undefined;
    // A callback that does more (a store action too): run for each segment, s.first its value.
    const runs = change && !state ? (v: string) => this.actionScoped(change, [`[${v}]`], ctx) : undefined;
    const cells = segments.map((segment, i) => {
      const s = unconst(segment);
      if (s.k !== "call") throw new Refuse(segment, "Each segment is ButtonSegment(value:, label:).");
      const value = named(s, "value");
      if (!value) throw new Refuse(segment, "A ButtonSegment needs its value.");
      const v = this.expr(value, ctx);
      const active = current ? `${current} == ${v}` : undefined;
      const label = textOf(named(s, "label"));
      const iconD = named(s, "icon");
      const icon = iconD && unconst(iconD).k === "call" ? (unconst(iconD) as Extract<D, { k: "call" }>).pos[0] : undefined;
      const text = label ? this.expr(label, ctx) : undefined;
      const parts = [
        active && call("If", [["condition", active], ["then", call("Icon", [["name", "Icons.check"], ["size", this.size("iconSizes", 18, segment, ctx, "A segment's check")], ["color", "Color.text"]])]]),
        icon && call("Icon", [["name", this.expr(icon, ctx)], ["size", this.size("iconSizes", 18, segment, ctx, "A segment's icon")], ["color", "Color.text"]]),
        text && call("Text", [["child", text], ["size", this.size("fontSizes", M3.labelLarge, segment, ctx, "A segment's label")], ["weight", "FontWeight.medium"], ["color", "Color.text"]]),
      ].filter(Boolean);
      return call("Expanded", [
        [
          "child",
          call("Box", [
            ["minHeight", "40"],
            ["padding", "Insets(x: 12)"],
            ["alignment", "Anchor.center"],
            ["background", pick(active, "Color.surfaceAlt", "Color.surface")],
            i > 0 && ["border", call("Border", [["width", "1"], ["color", "Color.border"]])],
            state ? ["onTap", call("SetState", [["state", quote(state)], ["value", v]])] : runs && ["onTap", runs(v)],
            ["ariaLabel", text ?? quote(`Option ${i + 1}`)],
            ["child", call("Row", [["gap", "Space.sm"], ["mainAxisAlignment", "MainAxisAlignment.center"], ["children", `[${parts.join(", ")}]`]])],
          ]),
        ],
      ]);
    });
    args.done(["showSelectedIcon", "style", "emptySelectionAllowed", "selectedIcon"]);
    return call("Box", [["radius", "Radius.full"], ["border", call("Border", [["width", "1"], ["color", "Color.border"]])], ["clip", "true"], ["child", call("Row", [["children", `[${cells.join(", ")}]`]])]]);
  },
  // A RadioListTile on its own (under an if): a one-option group on its field.
  RadioListTile(args, ctx) {
    args.done(Object.keys(Object.fromEntries(args.call.named)));
    return this.radioGroup([args.call], ctx);
  },
  ExpansionTile(args, ctx) {
    const title = textOf(args.get("title"));
    if (!title) throw new Refuse(args.get("title") ?? args.call, "ExpansionTile's title must be Text('…'): Duet's Accordion has a written title.");
    const entries: Entry[] = [];
    const subtitle = args.get("subtitle");
    if (subtitle) {
      const text = textOf(subtitle);
      if (text) entries.push(["subtitle", this.expr(text, ctx)]);
      else ctx.note(subtitle, "approximated", "ExpansionTile's subtitle: Duet's Accordion has a written one, Text('…'); this one is left out.");
    }
    const leading = args.get("leading");
    if (leading) {
      const l = unconst(leading);
      const glyph = l.k === "call" && calleeName(l.callee) === "Icon" && l.pos[0] && unconst(l.pos[0]).k === "member" ? (unconst(l.pos[0]) as Extract<D, { k: "member" }>) : undefined;
      if (glyph) entries.push(["icon", this.icon(glyph, ctx)]);
      else ctx.note(leading, "approximated", "ExpansionTile's leading: Duet's Accordion shows an icon there, Icon(Icons.…); this one is left out.");
    }
    const trailing = args.get("trailing");
    if (trailing) ctx.note(trailing, "approximated", "ExpansionTile's trailing: Duet's Accordion keeps its own open/close arrow.");
    const children = args.get("children");
    const open = args.get("initiallyExpanded");
    args.done(["childrenPadding", "tilePadding", "expandedAlignment", "expandedCrossAxisAlignment", "backgroundColor", "collapsedBackgroundColor", "iconColor", "collapsedIconColor", "textColor", "collapsedTextColor", "shape", "collapsedShape", "maintainState", "onExpansionChanged", "controlAffinity", "clipBehavior", "showTrailingIcon", "dense", "visualDensity", "enableFeedback", "enabled", "expansionAnimationStyle", "controller", "minTileHeight"]);
    return call("Accordion", [["title", this.expr(title, ctx)], ...entries, open && !isFalse(open) && ["open", this.expr(open, ctx)], ["child", call("Column", [["children", this.children(children, ctx)]])]]);
  },
  DataTable(args, ctx) {
    const columns = listItems(args.get("columns"), "DataTable's columns");
    const headers = columns.map((column) => {
      const c = unconst(column);
      const label = c.k === "call" ? textOf(named(c, "label")) : undefined;
      if (!label) throw new Refuse(column, "A DataColumn's label must be Text('…').");
      return this.expr(label, ctx);
    });
    const rowsD = args.get("rows");
    const r = rowsD && unconst(rowsD);
    const cellsOf = (row: D, inner: Ctx) => {
      const e = unconst(row);
      const cells = e.k === "call" && calleeName(e.callee) === "DataRow" ? listItems(named(e, "cells"), "A DataRow's cells") : undefined;
      if (!cells) throw new Refuse(row, "Each row is DataRow(cells: [DataCell(Text(…))]).");
      return `[${cells
        .map((cell) => {
          const c = unconst(cell);
          const text = c.k === "call" && calleeName(c.callee) === "DataCell" ? textOf(c.pos[0]) : undefined;
          if (!text) throw new Refuse(cell, "Duet's table cells are text: DataCell(Text('…')).");
          return this.expr(text, inner);
        })
        .join(", ")}]`;
    };
    let rows: string;
    let list = r;
    if (list?.k === "call" && list.callee.k === "member" && list.callee.name === "toList") list = unconst(list.callee.target);
    if (list?.k === "call" && list.callee.k === "member" && list.callee.name === "map" && list.pos[0]?.k === "fn" && list.pos[0].params.length === 1 && !Array.isArray(list.pos[0].body)) {
      const fn = list.pos[0];
      const inner = ctx.child();
      inner.scope.set(fn.params[0], fn.params[0]);
      const items = this.expr(list.callee.target, ctx);
      const listType = this.typeOf(items, ctx);
      if (listType?.endsWith("[]")) this.types.set(fn.params[0], listType.slice(0, -2));
      rows = `map(${items}, ${fn.params[0]} => ${cellsOf(fn.body as D, inner)})`;
    } else rows = `[${listItems(rowsD, "DataTable's rows").map((row) => cellsOf(row, ctx)).join(", ")}]`;
    args.done(["columnSpacing", "horizontalMargin", "headingRowColor", "dataRowColor", "headingRowHeight", "dataRowMinHeight", "dataRowMaxHeight", "headingTextStyle", "dataTextStyle", "showCheckboxColumn", "dividerThickness", "border", "sortColumnIndex", "sortAscending", "decoration", "showBottomBorder", "clipBehavior", "onSelectAll", "checkboxHorizontalMargin"]);
    return call("Table", [["headers", `[${headers.join(", ")}]`], ["rows", rows]]);
  },
  PageView(args, ctx) {
    return pageView.call(this, args, ctx, this.children(args.get("children"), ctx));
  },
  "PageView.builder"(args, ctx) {
    return pageView.call(this, args, ctx, `[${this.builder(args, ctx, "PageView.builder")}]`);
  },
  "Transform.rotate"(args, ctx) {
    const angle = evalNumber(args.get("angle"));
    if (angle === undefined) throw new Refuse(args.get("angle") ?? args.call, "Transform.rotate's angle must be a number (radians, pi allowed).");
    const out = withChild.call(this, "Box", [["rotate", String(Math.round(((angle * 180) / Math.PI) * 100) / 100)]], args.get("child"), ctx);
    args.done(["alignment", "origin", "transformHitTests", "filterQuality"]);
    return out;
  },
  "Transform.translate"(args, ctx) {
    const offset = this.offset(args.get("offset"));
    if (!offset) throw new Refuse(args.get("offset") ?? args.call, "Transform.translate's offset must be Offset(dx, dy) in numbers.");
    const out = withChild.call(this, "Box", [offset[0] && ["translateX", String(offset[0])], offset[1] && ["translateY", String(offset[1])]], args.get("child"), ctx);
    args.done(["transformHitTests", "filterQuality"]);
    return out;
  },
  FractionallySizedBox(args, ctx) {
    const factor = (key: string) => {
      const value = args.get(key);
      if (!value) return undefined;
      const n = evalNumber(value);
      if (n === undefined) throw new Refuse(value, `FractionallySizedBox's ${key} must be a number.`);
      return String(n);
    };
    const alignment = args.get("alignment");
    const width = factor("widthFactor"), height = factor("heightFactor");
    if (alignment && !/^Alignment(Directional)?\.center$/.test(calleeName(unconst(alignment)) ?? "")) {
      // Where it sits across: -1 the start, 0 the middle, 1 the end.
      const al = unconst(alignment);
      const name = al.k === "member" ? al.name : undefined;
      const x =
        al.k === "call" && /^Alignment(Directional)?$/.test(calleeName(al.callee) ?? "") ? evalNumber(al.pos[0]) : name && /Left$|Start$/.test(name) ? -1 : name && /Right$|End$/.test(name) ? 1 : name && /Center$|^center$/.test(name) ? 0 : undefined;
      const y = al.k === "call" ? evalNumber(al.pos[1]) : name && /^top/.test(name) ? -1 : name && /^bottom/.test(name) ? 1 : 0;
      if (width && !height && x !== undefined && x >= -1 && x <= 1) {
        // A share of the width placed by flex: the space before, the box, the space after.
        // Shares in Duet's flex (1 to 100): the fewest that say it, else hundredths.
        const f = Number(width);
        let [before, box, after] = [Math.round((((1 - f) * (x + 1)) / 2) * 1000), Math.round(f * 1000), 0];
        after = 1000 - before - box;
        const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
        const common = [before, box, after].reduce(gcd);
        [before, box, after] = [before, box, after].map((n) => n / common);
        if (Math.max(before, box, after) > 100) [before, box, after] = [before, box, after].map((n) => Math.round(n / 10));
        const child = args.get("child");
        args.done();
        const cells = [before > 0 && call("Spacer", [["flex", String(before)]]), call("Expanded", [["flex", String(box)], ["child", child ? this.widget(child, ctx) : "Empty()"]]), after > 0 && call("Spacer", [["flex", String(after)]])].filter(Boolean);
        return call("Row", [["crossAxisAlignment", y === -1 ? "CrossAxisAlignment.start" : y === 1 ? "CrossAxisAlignment.end" : "CrossAxisAlignment.center"], ["children", `[${cells.join(", ")}]`]]);
      }
      ctx.note(alignment, "approximated", "FractionallySizedBox's alignment: with a heightFactor, Duet centres the box in its share.");
    }
    const out = withChild.call(this, "Box", [width && ["widthFactor", width], height && ["heightFactor", height]], args.get("child"), ctx);
    args.done();
    return out;
  },
  BackdropFilter(args, ctx) {
    const filter = unconst(args.get("filter") ?? args.call);
    const name = filter.k === "call" ? calleeName(filter.callee) : undefined;
    if (filter.k !== "call" || !/^(ui\.)?ImageFilter\.blur$/.test(name ?? ""))
      throw new Refuse(filter, "BackdropFilter's filter must be ImageFilter.blur(sigmaX:, sigmaY:): Duet's Box(blur:).");
    const x = evalNumber(named(filter, "sigmaX")) ?? 0, y = evalNumber(named(filter, "sigmaY")) ?? 0;
    if (x !== y) ctx.note(filter, "approximated", `ImageFilter.blur: Duet blurs the same both ways (${Math.max(x, y)}).`);
    const out = withChild.call(this, "Box", [["blur", String(Math.max(x, y))]], args.get("child"), ctx);
    args.done(["blendMode", "enabled", "backdropGroupKey"]);
    return out;
  },
  "Transform.scale"(args, ctx) {
    const scale = evalNumber(args.get("scale"));
    if (scale === undefined) throw new Refuse(args.get("scale") ?? args.call, "Transform.scale's scale must be a number (scaleX and scaleY apart aren't in Duet).");
    const out = withChild.call(this, "Box", [["scale", String(scale)]], args.get("child"), ctx);
    args.done(["alignment", "origin", "transformHitTests", "filterQuality"]);
    return out;
  },
  RotatedBox(args, ctx) {
    const turns = args.get("quarterTurns");
    if (!turns) throw new Refuse(args.call, "RotatedBox needs quarterTurns.");
    const out = withChild.call(this, "Box", [["quarterTurns", this.expr(turns, ctx)]], args.get("child"), ctx);
    args.done();
    return out;
  },
  "Text.rich"(args, ctx) {
    return this.spans(args.pos(0), args, ctx);
  },
  RichText(args, ctx) {
    return this.spans(args.get("text"), args, ctx);
  },
  AnimatedOpacity: animated("opacity", function (value, ctx) {
    return this.expr(value, ctx);
  }),
  AnimatedPadding: animated("padding", function (value, ctx) {
    return this.insets(value, ctx);
  }),
  AnimatedScale: animated("scale", function (value, ctx) {
    return this.expr(value, ctx);
  }),
  AnimatedRotation: animated("rotate", function (value, ctx) {
    const n = evalNumber(value);
    return n !== undefined ? String(n * 360) : `(${this.expr(value, ctx)}) * 360`;
  }),
  AnimatedAlign: animated("alignment", function (value, ctx) {
    return this.expr(value, ctx);
  }),
  /**
   * AnimatedSwitcher: Duet's Switcher, cross-fading when its value changes:
   * the child's ValueKey, or the condition choosing between two children.
   */
  AnimatedSwitcher(args, ctx) {
    const ms = durationMs(args.get("duration"));
    const child = args.get("child");
    const transition = args.get("transitionBuilder");
    const effect = transition ? switchEffect(transition) : "fade";
    if (!effect) ctx.note(transition!, "approximated", "AnimatedSwitcher's transitionBuilder: Duet's Switcher fades, scales (ScaleTransition), pops (both) or slides its own size (SlideTransition from Offset(±1, 0) or (0, ±1)); this one cross-fades.");
    args.done(["reverseDuration", "switchInCurve", "switchOutCurve", "layoutBuilder", "transitionBuilder"]);
    if (!child) return "Empty()";
    const c = unconst(child);
    let value: string | undefined;
    const key = c.k === "call" ? named(c, "key") : undefined;
    const k = key && unconst(key);
    if (k?.k === "call" && /^(ValueKey|ObjectKey|Key)$/.test(calleeName(k.callee) ?? "") && k.pos[0]) value = this.expr(k.pos[0], ctx);
    else if (c.k === "cond") value = this.expr(c.c, ctx);
    if (!value) {
      ctx.note(args.call, "approximated", "AnimatedSwitcher: give its child a key: ValueKey(…) that changes with it; without one, Duet's Switcher fades it in once.");
      return call("Animate", [["effect", "Effect.fade"], ms && ["duration", String(ms)], ["child", this.widget(child, ctx)]]);
    }
    return call("Switcher", [["value", value], ms && ["duration", String(ms)], effect && effect !== "fade" && ["effect", `Effect.${effect}`], ["child", this.widget(child, ctx)]]);
  },
  AnimatedCrossFade(args, ctx) {
    const ms = durationMs(args.get("duration"));
    const state = args.get("crossFadeState");
    const s = state && unconst(state);
    const first = args.get("firstChild");
    const second = args.get("secondChild");
    if (!first || !second || !s) throw new Refuse(args.call, "AnimatedCrossFade needs firstChild, secondChild and crossFadeState.");
    let condition: string;
    if (s.k === "cond") condition = unconst(s.y).k === "member" && (unconst(s.y) as { name: string }).name === "showFirst" ? this.expr(s.c, ctx) : `!(${this.expr(s.c, ctx)})`;
    else if (s.k === "member") condition = s.name === "showFirst" ? "true" : "false";
    else throw new Refuse(state!, "crossFadeState must be cond ? CrossFadeState.showFirst : CrossFadeState.showSecond.");
    const fade = (d: D) => call("Animate", [["effect", "Effect.fade"], ms && ["duration", String(ms)], ["child", this.widget(d, ctx)]]);
    args.done(["reverseDuration", "firstCurve", "secondCurve", "sizeCurve", "alignment", "layoutBuilder", "excludeBottomFocus"]);
    return call("If", [["condition", condition], ["then", fade(first)], ["else", fade(second)]]);
  },
  AnimatedSize: passThrough("AnimatedSize: a change in size isn't animated in Duet."),
  Builder(args, ctx) {
    const builder = args.get("builder");
    const fn = builder && unconst(builder);
    if (fn?.k !== "fn") throw new Refuse(args.call, "Builder needs builder: (context) => ….");
    return this.widgetFromBody(fn.body as D | Stmt[], ctx.child(), fn);
  },
  Flex(args, ctx) {
    const direction = args.get("direction");
    const entries = flexArgs.call(this, args, ctx);
    const out = call("Flex", [["direction", direction ? this.expr(direction, ctx) : "Axis.horizontal"], ...entries, ["children", this.children(args.get("children"), ctx)]]);
    args.done(["clipBehavior"]);
    return out;
  },
  IndexedStack(args, ctx) {
    const index = args.get("index");
    const children = listItems(args.get("children"), "IndexedStack's children");
    const i = index ? this.expr(index, ctx) : "0";
    let out = "Empty()";
    for (let n = children.length - 1; n >= 0; n--) out = call("If", [["condition", `${i} == ${n}`], ["then", this.widget(children[n], ctx)], ["else", out]]);
    args.done(["alignment", "sizing", "clipBehavior", "textDirection"]);
    return out;
  },
  Offstage(args, ctx) {
    const off = args.get("offstage");
    const child = args.get("child");
    args.done();
    return call("If", [["condition", off ? `!(${this.expr(off, ctx)})` : "false"], ["then", child ? this.widget(child, ctx) : "Empty()"]]);
  },
  CustomScrollView(args, ctx) {
    const slivers = args.get("slivers");
    args.done(["physics", "controller", "shrinkWrap", "primary", "scrollDirection", "reverse", "cacheExtent", "keyboardDismissBehavior", "clipBehavior", "anchor", "center"]);
    // A SliverAppBar first: the ScrollView's header, tall and shrinking as it scrolls.
    const list = slivers && unconst(slivers);
    const first = list?.k === "list" ? list.items[0] : undefined;
    const bar = first && first.k !== "if" && first.k !== "for" && first.k !== "spread" ? unconst(first as D) : undefined;
    if (list?.k === "list" && bar?.k === "call" && calleeName(bar.callee) === "SliverAppBar") {
      const header = collapsingBar.call(this, new Args(bar, ctx, "SliverAppBar"), ctx);
      const rest = { ...list, items: list.items.slice(1) };
      return call("ScrollView", [["header", header], ["child", call("Column", [["crossAxisAlignment", "CrossAxisAlignment.stretch"], ["children", this.children(rest, ctx)]])]]);
    }
    return call("ScrollView", [["child", call("Column", [["crossAxisAlignment", "CrossAxisAlignment.stretch"], ["children", this.children(slivers, ctx)]])]]);
  },
  SliverToBoxAdapter: passThrough(),
  SliverFillRemaining: passThrough(),
  SliverSafeArea: passThrough(),
  SliverPadding(args, ctx) {
    const padding = args.get("padding");
    const out = withChild.call(this, "Box", [padding && ["padding", this.insets(padding, ctx)]], args.get("sliver"), ctx);
    args.done();
    return out;
  },
  SliverList(args, ctx) {
    const delegate = args.get("delegate");
    const d = delegate && unconst(delegate);
    if (d?.k === "call" && calleeName(d.callee) === "SliverChildListDelegate") return call("Column", [["children", this.children(d.pos[0], ctx)]]);
    if (d?.k === "call" && calleeName(d.callee) === "SliverChildBuilderDelegate") {
      const build = d.pos[0];
      const count = named(d, "childCount");
      if (!build || !count) throw new Refuse(d, "SliverChildBuilderDelegate((context, index) => …, childCount: items.length).");
      return this.builder(new Args({ ...d, pos: [], named: [["itemCount", count], ["itemBuilder", build]] }, ctx, "SliverList"), ctx, "SliverList");
    }
    throw new Refuse(args.call, "SliverList's delegate must be SliverChildListDelegate([…]) or SliverChildBuilderDelegate(…).");
  },
  "SliverList.list"(args, ctx) {
    return call("Column", [["children", this.children(args.get("children"), ctx)]]);
  },
  "SliverList.builder"(args, ctx) {
    return this.builder(args, ctx, "SliverList.builder");
  },
  SliverGrid(args, ctx) {
    const delegate = args.get("delegate");
    const d = delegate && unconst(delegate);
    const { entries, cells } = gridLayout.call(this, args.get("gridDelegate"), args.call, ctx, "SliverGrid");
    let children: string;
    if (d?.k === "call" && calleeName(d.callee) === "SliverChildListDelegate") children = this.children(d.pos[0], cells);
    else if (d?.k === "call" && calleeName(d.callee) === "SliverChildBuilderDelegate" && d.pos[0] && named(d, "childCount"))
      children = `[${this.builder(new Args({ ...d, pos: [], named: [["itemCount", named(d, "childCount")!], ["itemBuilder", d.pos[0]]] }, ctx, "SliverGrid"), cells, "SliverGrid")}]`;
    else throw new Refuse(args.call, "SliverGrid's delegate must be SliverChildListDelegate or SliverChildBuilderDelegate.");
    args.done();
    return call("Grid", [...entries, ["children", children]]);
  },
  MouseRegion(args, ctx) {
    const enter = args.get("onEnter");
    const exit = args.get("onExit");
    const hover = args.get("onHover");
    const entries: Entry[] = [];
    if (enter || exit) {
      const into = enter && this.assignedState(enter, ctx, true);
      const out = exit && this.assignedState(exit, ctx, true);
      if ((enter && !into) || (exit && !out) || (into && out && into !== out))
        throw new Refuse(enter ?? exit!, "MouseRegion: Duet's onHover sets one Bool state, true over it and false off it: onEnter: (_) => setState(() => hovered = true), onExit: (_) => setState(() => hovered = false).");
      entries.push(["onHover", call("SetState", [["state", quote((into || out)!)], ["value", "event.value"]])]);
    }
    if (hover) ctx.note(hover, "refused", "MouseRegion's onHover (each move): Duet knows only coming over and leaving (onEnter, onExit).");
    args.get("cursor");
    args.get("opaque");
    const out = withChild.call(this, "Box", entries, args.get("child"), ctx);
    args.done();
    return out;
  },
  SearchBar(args, ctx) {
    const entries: Entry[] = [];
    if (args.get("onChanged")) entries.push(["state", quote(this.bound(args, ctx, args.widget))]);
    const hint = args.get("hintText");
    if (hint) entries.push(["placeholder", this.expr(hint, ctx)]);
    entries.push(["ariaLabel", hint ? this.expr(hint, ctx) : '"Search"']);
    const submitted = args.get("onSubmitted");
    if (submitted) entries.push(["onSubmitted", this.action(submitted, ctx)]);
    args.done(["leading", "trailing", "controller", "focusNode", "elevation", "backgroundColor", "shadowColor", "surfaceTintColor", "overlayColor", "side", "shape", "padding", "textStyle", "hintStyle", "constraints", "onTap", "autoFocus", "textCapitalization", "keyboardType", "textInputAction"]);
    return call("SearchField", entries);
  },
  RefreshIndicator(args, ctx) {
    const child = args.get("child");
    const onRefresh = args.get("onRefresh");
    args.done(["color", "backgroundColor", "displacement", "edgeOffset", "strokeWidth", "triggerMode", "semanticsLabel", "semanticsValue", "notificationPredicate"]);
    // The child first: the data it loads is named as its FutureBuilder names it.
    const body = child ? this.widget(child, ctx) : "Empty()";
    const refresh = onRefresh ? this.refreshAction(onRefresh, ctx) : "Actions(actions: [])";
    // On the scroll region it holds; else around it.
    const at = /(?<![A-Za-z])ScrollView\(/.exec(body);
    if (at) return body.slice(0, at.index + at[0].length) + `onRefresh: ${refresh}, ` + body.slice(at.index + at[0].length);
    return call("ScrollView", [["onRefresh", refresh], ["child", body]]);
  },
  FittedBox(args, ctx) {
    const fit = args.get("fit");
    const f = fit && unconst(fit);
    const name = f?.k === "member" ? f.name : undefined;
    if (fit && !["contain", "scaleDown", "cover", "fill", "fitWidth", "fitHeight", "none"].includes(name ?? "")) throw new Refuse(fit, "FittedBox's fit must be a BoxFit.");
    // fill stretches out of shape, fitWidth/fitHeight follow one side, none doesn't scale: the nearest Duet keeps.
    const kept = name === "fill" || name === "fitWidth" || name === "fitHeight" ? "contain" : name;
    if (kept !== name) ctx.note(fit!, "approximated", `BoxFit.${name}: Duet's FittedBox keeps its child's shape, scaled to fit both ways (Fit.contain).`);
    const alignment = args.get("alignment");
    const child = args.get("child");
    if (name === "none") {
      args.done(["clipBehavior"]);
      return child ? this.widget(child, ctx) : "Empty()";
    }
    const out = call("FittedBox", [kept && kept !== "contain" && ["fit", `Fit.${kept}`], alignment && ["alignment", this.expr(alignment, ctx)], ["child", child ? this.widget(child, ctx) : "Empty()"]]);
    args.done(["clipBehavior"]);
    return out;
  },
  IntrinsicHeight: passThrough(),
  IntrinsicWidth: passThrough(),
  LimitedBox: passThrough(),
  Baseline: passThrough(),
  UnconstrainedBox: passThrough(),
  OverflowBox: passThrough("OverflowBox: Duet lays its child out within its parent."),
  RepaintBoundary: passThrough(),
  KeyedSubtree: passThrough(),
  ScrollConfiguration: passThrough(),
  PopScope: passThrough(),
  WillPopScope: passThrough(),
  Directionality: passThrough(),
  Focus: passThrough(),
  FocusScope: passThrough(),
  ExcludeSemantics: passThrough(),
  MergeSemantics: passThrough(),
  Listener: passThrough("Listener: raw pointer events aren't in Duet; use a tappable widget."),
  AbsorbPointer(args, ctx) {
    const absorbing = args.get("absorbing");
    const child = args.get("child");
    args.done(["ignoringSemantics"]);
    const inner = child ? this.widget(child, ctx) : "Empty()";
    if (absorbing && isFalse(absorbing)) return inner;
    // Taps don't reach it or anything in it.
    return call("Box", [["ignoreTaps", absorbing ? this.expr(absorbing, ctx) : "true"], ["child", inner]]);
  },
  IgnorePointer(args, ctx) {
    return MORE_WIDGETS.AbsorbPointer.call(this, new Args({ ...args.call, named: args.call.named.map(([key, value]) => [key === "ignoring" ? "absorbing" : key, value] as [string, D]) }, ctx, "IgnorePointer"), ctx);
  },
  ColoredBox(args, ctx) {
    const color = args.get("color");
    const out = withChild.call(this, "Box", [color && ["background", this.color(color, ctx)]], args.get("child"), ctx);
    args.done();
    return out;
  },
  Placeholder(args) {
    const height = numberOf(args.get("fallbackHeight"));
    const width = numberOf(args.get("fallbackWidth"));
    args.done(["color", "strokeWidth", "child"]);
    return call("Skeleton", [width !== undefined && ["width", String(width)], ["height", String(height ?? 100)]]);
  },
  VerticalDivider(args, ctx) {
    const thickness = numberOf(args.get("thickness")) ?? 1;
    const width = numberOf(args.get("width")) ?? 16;
    const color = args.get("color");
    const indent = numberOf(args.get("indent")) ?? 0;
    const end = numberOf(args.get("endIndent")) ?? 0;
    args.done();
    return call("Box", [["margin", `Insets(left: ${(width - thickness) / 2}, right: ${(width - thickness) / 2}, top: ${indent}, bottom: ${end})`], ["width", String(thickness)], ["minHeight", "24"], ["background", color ? this.color(color, ctx) : "Color.border"]]);
  },
  DefaultTextStyle(args, ctx) {
    const style = args.get("style");
    const inner = ctx.child();
    if (style) inner.textDefault = [...this.textStyle(style, ctx), ...(ctx.textDefault ?? [])];
    const child = args.get("child");
    args.done(["textAlign", "softWrap", "overflow", "maxLines", "textWidthBasis", "duration", "curve"]);
    return child ? this.widget(child, inner) : "Empty()";
  },
  AnimatedDefaultTextStyle(args, ctx) {
    return MORE_WIDGETS.DefaultTextStyle.call(this, args, ctx);
  },
  IconTheme(args, ctx) {
    const data = args.get("data");
    const d = data && unconst(data);
    const inner = ctx.child();
    const color = d?.k === "call" ? named(d, "color") : undefined;
    if (color) inner.foreground = this.color(color, ctx);
    const child = args.get("child");
    args.done();
    return child ? this.widget(child, inner) : "Empty()";
  },
  CupertinoButton(args, ctx) {
    const filled = Boolean(args.get("color"));
    return button(filled ? "primary" : "ghost").call(this, args, ctx);
  },
  "CupertinoButton.filled"(args, ctx) {
    return button("primary").call(this, args, ctx);
  },
  CupertinoActivityIndicator(args) {
    args.done(["radius", "color", "animating"]);
    return call("Spinner", []);
  },
  CupertinoSwitch(args, ctx) {
    return WIDGETS.Switch.call(this, args, ctx);
  },
  CupertinoSlider(args, ctx) {
    return WIDGETS.Slider.call(this, args, ctx);
  },
  CupertinoTextField(args, ctx) {
    const placeholder = args.get("placeholder");
    const rest = args.call.named.filter(([key]) => key !== "placeholder");
    const decoration: [string, D][] = placeholder ? [["decoration", { k: "call", callee: { k: "id", name: "InputDecoration", from: args.call.from, to: args.call.from }, pos: [], named: [["hintText", placeholder]], from: placeholder.from, to: placeholder.to }]] : [];
    return WIDGETS.TextField.call(this, new Args({ ...args.call, named: [...rest, ...decoration] }, ctx, "CupertinoTextField"), ctx);
  },
  CupertinoPageScaffold(args, ctx) {
    const bar = args.get("navigationBar");
    const child = args.get("child");
    const background = args.get("backgroundColor");
    args.done(["resizeToAvoidBottomInset"]);
    return call("Scaffold", [bar && ["appBar", this.widget(bar, ctx)], ["body", child ? this.widget(child, ctx) : "Empty()"], background && ["background", this.color(background, ctx)]]);
  },
  CupertinoNavigationBar(args, ctx) {
    const middle = args.get("middle");
    const leading = args.get("leading");
    const trailing = args.get("trailing");
    const background = args.get("backgroundColor");
    const children = [leading && this.widget(leading, ctx), call("Expanded", [["child", call("Box", [["alignment", "Anchor.center"], ["child", middle ? this.widget(middle, ctx) : "Empty()"]])]]), trailing && this.widget(trailing, ctx)].filter(Boolean);
    args.done(["automaticallyImplyLeading", "automaticallyImplyMiddle", "previousPageTitle", "border", "padding", "transitionBetweenRoutes", "heroTag", "brightness"]);
    return call("Box", [["height", "44"], ["padding", "Insets(x: 16)"], ["background", background ? this.color(background, ctx) : "Color.surface"], ["border", call("Border", [["width", "1"], ["color", "Color.border"]])], ["child", call("Row", [["crossAxisAlignment", "CrossAxisAlignment.center"], ["children", `[${children.join(", ")}]`]])]]);
  },
  CupertinoListTile(args, ctx) {
    return MORE_WIDGETS.ListTile.call(this, args, ctx);
  },
  CircleAvatar(args, ctx) {
    const image = args.get("backgroundImage") ?? args.get("foregroundImage");
    const radius = numberOf(args.get("radius")) ?? 20;
    const child = args.get("child");
    const background = args.get("backgroundColor");
    const foreground = args.get("foregroundColor");
    const i = image && unconst(image);
    const src = i?.k === "call" && calleeName(i.callee) === "NetworkImage" && i.pos[0] ? this.expr(i.pos[0], ctx) : undefined;
    if (image && !src) throw new Refuse(image, "CircleAvatar's image must be NetworkImage(url).");
    args.done(["onBackgroundImageError", "onForegroundImageError", "minRadius", "maxRadius"]);
    // Initials on Duet's colours: Avatar. Anything else: a round Box, exactly as given.
    if (src && !child) return call("Avatar", [["src", src], ["size", String(radius * 2)]]);
    if (!src && !background && !foreground && textOf(child)) return call("Avatar", [["name", this.expr(textOf(child)!, ctx)], ["size", String(radius * 2)]]);
    const inner = ctx.child();
    inner.foreground = foreground ? this.color(foreground, ctx) : "Color.text";
    inner.textDefault = [["color", inner.foreground]];
    const content = src
      ? call("Image", [["src", src], ["fit", "Fit.cover"], ["alt", '""'], ["decorative", "true"], ["width", String(radius * 2)], ["height", String(radius * 2)]])
      : child
        ? this.widget(child, inner)
        : "Empty()";
    return call("Box", [["width", String(radius * 2)], ["height", String(radius * 2)], ["shape", "BoxShape.circle"], ["clip", "true"], ["alignment", "Anchor.center"], ["background", background ? this.color(background, ctx) : "Color.surfaceAlt"], ["child", content]]);
  },
  Dismissible(args, ctx) {
    const onDismissed = args.get("onDismissed");
    if (!onDismissed) throw new Refuse(args.call, "Dismissible needs onDismissed: remove the item there (setState(() => items.removeAt(i))).");
    const direction = args.get("direction");
    const way = direction && unconst(direction);
    const name = way?.k === "member" ? way.name : undefined;
    if (direction && !["horizontal", "endToStart", "startToEnd"].includes(name ?? ""))
      throw new Refuse(direction, "Dismissible's direction must be DismissDirection.horizontal, endToStart or startToEnd (Duet swipes sideways).");
    const confirm = args.get("confirmDismiss");
    if (confirm) ctx.note(confirm, "approximated", "confirmDismiss: in Duet a swipe past 40% always dismisses; ask with a Dialog from onDismiss if it must be undone.");
    const background = args.get("background");
    const secondary = args.get("secondaryBackground");
    const child = args.get("child");
    const out = call("Dismissible", [
      ["onDismiss", this.action(onDismissed, ctx)],
      background && ["background", this.widget(background, ctx)],
      secondary && ["endBackground", this.widget(secondary, ctx)],
      name && name !== "horizontal" && ["direction", `SwipeDirection.${name}`],
      ["child", child ? this.widget(child, ctx) : "Empty()"],
    ]);
    args.done(["resizeDuration", "movementDuration", "dismissThresholds", "crossAxisEndOffset", "dragStartBehavior", "behavior", "onResize", "onUpdate", "secondaryBackground"]);
    return out;
  },
  Stepper(args, ctx) {
    const steps = listItems(args.get("steps"), "Stepper's steps");
    const currentD = args.get("currentStep");
    const current = currentD ? this.expr(currentD, ctx) : "0";
    const onContinue = args.get("onStepContinue");
    const onCancel = args.get("onStepCancel");
    const onTapped = args.get("onStepTapped");
    const typeD = args.get("type");
    const typeE = typeD && unconst(typeD);
    const horizontal = typeE?.k === "member" && typeE.name === "horizontal";
    if (typeD && !(typeE?.k === "member" && ["horizontal", "vertical"].includes(typeE.name)))
      ctx.note(typeD, "approximated", "Stepper's type: only StepperType.horizontal or .vertical written out is read; its steps are drawn one under another.");
    const parts = steps.map((step, i) => {
      const s = unconst(step);
      if (s.k !== "call") throw new Refuse(step, "Each step is Step(title:, content:).");
      const title = named(s, "title");
      const content = named(s, "content");
      const subtitle = named(s, "subtitle");
      const open = `${current} == ${i}`;
      const done = `${current} > ${i}`;
      const dot = call("Box", [
        ["width", "24"],
        ["height", "24"],
        ["shape", "BoxShape.circle"],
        ["alignment", "Anchor.center"],
        ["background", `${open} || ${done} ? Color.primary : Color.textMuted`],
        ["child", call("If", [["condition", done], ["then", call("Icon", [["name", "Icons.check"], ["size", this.size("iconSizes", 16, step, ctx, "A step's check")], ["color", "Color.primaryInk"]])], ["else", call("Text", [["child", quote(String(i + 1))], ["size", "FontSize.xs"], ["color", "Color.primaryInk"]])]])],
      ]);
      const heading = call("Column", [["crossAxisAlignment", "CrossAxisAlignment.start"], ["children", `[${[title && this.widget(title, ctx), subtitle && this.widget(subtitle, ctx)].filter(Boolean).join(", ")}]`]]);
      const head = call("Box", [
        onTapped && this.resolve(onTapped, ctx).d.k !== "null" && ["onTap", this.actionWith(onTapped, [lit(i, step)], ctx)],
        onTapped && ["ariaLabel", textOf(title) ? this.expr(textOf(title)!, ctx) : quote(`Step ${i + 1}`)],
        ["padding", "Insets(y: 8)"],
        ["child", call("Row", [["gap", horizontal ? "Space.sm" : "Space.md"], ["crossAxisAlignment", "CrossAxisAlignment.center"], ["children", `[${dot}, ${heading}]`]])],
      ]);
      const buttons = [
        onContinue && this.resolve(onContinue, ctx).d.k !== "null" && call("Button", [["label", '"Continue"'], ["style", "ButtonStyle.primary"], ["onTap", this.action(onContinue, ctx)]]),
        onCancel && this.resolve(onCancel, ctx).d.k !== "null" && call("Button", [["label", '"Cancel"'], ["style", "ButtonStyle.ghost"], ["onTap", this.action(onCancel, ctx)]]),
      ].filter(Boolean);
      const body = call("Box", [["padding", horizontal ? "Insets(x: 24, y: 24)" : "Insets(left: 36, bottom: 8)"], ["child", call("Column", [["gap", "Space.md"], ["crossAxisAlignment", "CrossAxisAlignment.start"], ["children", `[${[content ? this.widget(content, ctx) : "Empty()", buttons.length && call("Row", [["gap", "Space.sm"], ["children", `[${buttons.join(", ")}]`]])].filter(Boolean).join(", ")}]`]])]]);
      return { head, open: call("If", [["condition", open], ["then", body]]) };
    });
    args.done(["physics", "controlsBuilder", "elevation", "margin", "connectorColor", "connectorThickness", "stepIconBuilder"]);
    if (horizontal) {
      // The steps along the top, a line between each, and the open one's content under them.
      const line = call("Expanded", [["child", call("Box", [["height", "1"], ["margin", "Insets(x: 8)"], ["background", "Color.border"]])]]);
      const heads = parts.flatMap(({ head }, i) => (i ? [line, head] : [head]));
      const top = call("Box", [["padding", "Insets(x: 24)"], ["child", call("Row", [["crossAxisAlignment", "CrossAxisAlignment.center"], ["children", `[${heads.join(", ")}]`]])]]);
      return call("Column", [["crossAxisAlignment", "CrossAxisAlignment.stretch"], ["children", `[${[top, ...parts.map(({ open }) => open)].join(", ")}]`]]);
    }
    const rows = parts.map(({ head, open }) => call("Column", [["crossAxisAlignment", "CrossAxisAlignment.start"], ["children", `[${head}, ${open}]`]]));
    return call("Column", [["crossAxisAlignment", "CrossAxisAlignment.stretch"], ["children", `[${rows.join(", ")}]`]]);
  },
  PopupMenuButton(args, ctx) {
    const builder = args.get("itemBuilder");
    const fn = builder && unconst(builder);
    if (fn?.k !== "fn") throw new Refuse(args.call, "PopupMenuButton needs itemBuilder: (context) => [PopupMenuItem(value:, child: Text('…'))].");
    const list = unconst(Array.isArray(fn.body) ? this.returned(fn.body, ctx, fn) : fn.body);
    const items = listItems(list, "PopupMenuButton's items");
    const selected = args.get("onSelected");
    const entries = items
      .filter((item) => calleeName((unconst(item) as Extract<D, { k: "call" }>).callee ?? { k: "null", from: 0, to: 0 }) !== "PopupMenuDivider")
      .map((item) => {
        const e = unconst(item);
        if (e.k !== "call") throw new Refuse(item, "Each item is PopupMenuItem(value:, child: Text('…')).");
        const label = textOf(named(e, "child"));
        if (!label) throw new Refuse(item, "A PopupMenuItem's child must be Text('…').");
        const value = named(e, "value");
        const own = named(e, "onTap");
        const tap = own ? this.action(own, ctx) : selected && value ? this.actionWith(selected, [value], ctx) : undefined;
        if (!tap) throw new Refuse(item, "A menu item needs something to do: onSelected on the menu, or onTap on the item.");
        const enabled = named(e, "enabled");
        return call("MenuItem", [["label", this.expr(label, ctx)], ["onTap", tap], enabled && ["disabled", `!(${this.expr(enabled, ctx)})`]]);
      });
    const tooltip = args.get("tooltip");
    const childD = args.get("child");
    const child = textOf(childD);
    // Without a text child: an icon button, Icons.more_vert unless icon: Icon(Icons.…) says otherwise.
    let icon: string | undefined;
    if (!child) {
      const given = args.get("icon") ?? childD;
      const g = given && unconst(given);
      const glyph = g?.k === "call" && calleeName(g.callee) === "Icon" && g.pos[0] && unconst(g.pos[0]).k === "member" ? (unconst(g.pos[0]) as Extract<D, { k: "member" }>) : undefined;
      if (given && !glyph) ctx.note(given, "approximated", "PopupMenuButton's button is an icon, Icon(Icons.…), or Text('…'): this one is drawn as Icons.more_vert.");
      const at = args.call.from;
      icon = this.icon(glyph ?? { k: "member", target: { k: "id", name: "Icons", from: at, to: at }, name: "more_vert", from: at, to: at }, ctx);
    }
    args.done(["icon", "initialValue", "onCanceled", "elevation", "padding", "offset", "enabled", "shape", "color", "iconSize", "position", "surfaceTintColor", "shadowColor", "constraints", "clipBehavior", "iconColor", "splashRadius", "menuPadding", "style", "useRootNavigator", "popUpAnimationStyle", "routeSettings"]);
    return call("Menu", [["label", child ? this.expr(child, ctx) : tooltip ? this.expr(tooltip, ctx) : '"Show menu"'], icon && ["icon", icon], ["items", `[${entries.join(", ")}]`]]);
  },
};

/** A Material button's own handler, or one drawn as a Box when its style says what Duet's ButtonStyle can't. */
for (const [name, kind] of [
  ["ElevatedButton", "elevated"],
  ["FilledButton", "filled"],
  ["OutlinedButton", "outlined"],
  ["TextButton", "text"],
  ["ElevatedButton.icon", "elevated"],
  ["FilledButton.icon", "filled"],
  ["OutlinedButton.icon", "outlined"],
  ["TextButton.icon", "text"],
  ["FilledButton.tonal", "filled"],
] as const) {
  const plain = WIDGETS[name];
  MORE_WIDGETS[name] = function (args, ctx) {
    const isIcon = name.endsWith(".icon");
    const labelD = args.call.named.find(([key]) => key === (isIcon ? "label" : "child"))?.[1];
    const l = labelD && unconst(labelD);
    const plainText = l?.k === "call" && calleeName(l.callee) === "Text" && l.pos[0] && !named(l, "style");
    const hasStyle = args.call.named.some(([key]) => key === "style");
    if (!hasStyle && plainText) return plain.call(this, args, ctx);
    const style = args.get("style");
    const label = plainText ? buttonLabel.call(this, args.get(isIcon ? "label" : "child"), ctx, name) : undefined;
    const child = plainText ? undefined : args.get(isIcon ? "label" : "child");
    const iconD = isIcon ? args.get("icon") : undefined;
    const icon = iconD && unconst(iconD).k === "call" ? (unconst(iconD) as Extract<D, { k: "call" }>).pos[0] : undefined;
    const out = styledButton.call(this, args, ctx, kind, label, icon && this.expr(icon, ctx), style, child);
    args.done(["onLongPress", "autofocus", "focusNode", "clipBehavior", "onHover", "onFocusChange", "statesController", "iconAlignment"]);
    return out;
  };
}

// --- CustomPaint: a painter drawn as an SVG picture ----------------------------------

/** A number that changes: a Duet expression (state.progress * 6.28). */
type Sym = { t: "sym"; e: string };
/** A true or false that changes. */
type SymB = { t: "symb"; e: string };
type Num = number | Sym;
type Rect = { t: "rect"; l: Num; tp: Num; r: Num; b: Num };
type PaintV = { t: "paint"; color: FlutterColor; stroke: boolean; width: Num; cap?: string; join?: string };
type PathV = { t: "path"; d: string[]; evenOdd: boolean };
type PV =
  | number
  | boolean
  | string
  | PV[]
  | Sym
  | SymB
  | { t: "color"; c: FlutterColor }
  | { t: "offset"; x: Num; y: Num }
  | { t: "size"; w: number; h: number }
  | Rect
  | { t: "rrect"; rect: Rect; rx: Num; ry: Num }
  | { t: "radius"; x: Num; y: Num }
  | PaintV
  | PathV
  | { t: "enum"; name: string }
  | { t: "canvas" }
  | { t: "math" };

const PAINT_ENUMS = new Set(["PaintingStyle", "StrokeCap", "StrokeJoin", "PathFillType", "BlendMode", "PointMode"]);
const MATH_FNS: Record<string, (...n: number[]) => number> = {
  min: Math.min, max: Math.max, sin: Math.sin, cos: Math.cos, tan: Math.tan, sqrt: Math.sqrt,
  atan2: Math.atan2, pow: Math.pow, asin: Math.asin, acos: Math.acos, atan: Math.atan,
};
/** What Duet itself can work out, for numbers that change. */
const DUET_MATH = new Set(["min", "max", "sin", "cos", "abs", "round", "floor", "ceil", "clamp"]);
const PAINT_LIMIT = 4000;

function isSym(v: unknown): v is Sym {
  return typeof v === "object" && v !== null && (v as Sym).t === "sym";
}

/** A number as Duet writes it. */
function dn(n: Num): string {
  return isSym(n) ? n.e : String(Math.round(n * 10000) / 10000);
}

function arith(op: string, a: Num, b: Num): Num {
  if (!isSym(a) && !isSym(b)) {
    switch (op) {
      case "+": return a + b;
      case "-": return a - b;
      case "*": return a * b;
      case "/": return a / b;
      case "~/": return Math.trunc(a / b);
    }
  }
  if (op === "+" && b === 0) return a;
  if (op === "+" && a === 0) return b;
  if (op === "-" && b === 0) return a;
  if (op === "*" && b === 1) return a;
  if (op === "*" && a === 1) return b;
  if ((op === "*" && (a === 0 || b === 0))) return 0;
  if (op === "/" && b === 1) return a;
  if (op === "~/") return { t: "sym", e: `floor(${dn(a)} / ${dn(b)})` };
  return { t: "sym", e: `(${dn(a)} ${op} ${dn(b)})` };
}

function mathFn(name: string, args: Num[], at: At): Num {
  if (args.every((a) => !isSym(a))) {
    const plain = args as number[];
    if (name === "abs") return Math.abs(plain[0]);
    if (name === "round") return Math.round(plain[0]);
    if (name === "floor") return Math.floor(plain[0]);
    if (name === "ceil") return Math.ceil(plain[0]);
    if (name === "clamp") return Math.min(Math.max(plain[0], plain[1]), plain[2]);
    return MATH_FNS[name](...plain);
  }
  if (!DUET_MATH.has(name)) throw new Refuse(at, `${name} of a value that changes can't be drawn live: Duet works out + - * /, min, max, abs, round, sin and cos.`);
  return { t: "sym", e: `${name}(${args.map(dn).join(", ")})` };
}

/** Numbers in the picture: two decimals at most, no -0; one that changes is marked for the Duet string. */
function svgNum(n: Num): string {
  if (isSym(n)) return `\u0001${n.e}\u0002`;
  const r = Math.round(n * 100) / 100;
  return String(Object.is(r, -0) ? 0 : r);
}

function svgColor(c: FlutterColor): string {
  const n = parseInt(c.hex.slice(1, 7), 16);
  return `rgb(${(n >> 16) & 0xff},${(n >> 8) & 0xff},${n & 0xff})`;
}

class PaintReturn {}

/**
 * Runs a CustomPainter's paint(canvas, size) and writes what it draws as SVG:
 * circles, rects, rounded rects, ovals, lines, arcs and paths, in fills and
 * strokes, under translate/rotate/scale. What the painter is given from state
 * stays a Duet expression in the picture, so it's redrawn as that changes.
 */
class Painting {
  out: string[] = [];
  saved: number[] = [];
  open = 0;
  scopes: Map<string, PV>[] = [new Map()];
  steps = 0;
  fieldValues = new Map<string, PV>();
  constructor(
    readonly decl: ClassDecl,
    readonly fields: Map<string, D | (() => PV)>,
    readonly size: { w: number; h: number },
  ) {}

  run(): string {
    const paint = this.decl.members.find((m) => m.kind === "method" && m.name === "paint");
    if (!paint?.body) throw new Refuse({ from: this.decl.from }, `${this.decl.name} has no paint(canvas, size) method.`);
    const [canvas, size] = paint.params.map((p) => p.name);
    this.scopes[0].set(canvas ?? "canvas", { t: "canvas" });
    this.scopes[0].set(size ?? "size", { t: "size", w: this.size.w, h: this.size.h });
    const body = Array.isArray(paint.body) ? paint.body : [{ s: "expr" as const, e: paint.body, from: paint.body.from, to: paint.body.to }];
    try {
      this.block(body);
    } catch (error) {
      if (!(error instanceof PaintReturn)) throw error;
    }
    while (this.open > 0) this.close();
    const { w, h } = this.size;
    return `<svg xmlns='http://www.w3.org/2000/svg' width='${svgNum(w)}' height='${svgNum(h)}' viewBox='0 0 ${svgNum(w)} ${svgNum(h)}'>${this.out.join("")}</svg>`;
  }

  close() {
    this.out.push("</g>");
    this.open--;
  }

  block(stmts: Stmt[]) {
    this.scopes.push(new Map());
    try {
      for (const stmt of stmts) this.stmt(stmt);
    } finally {
      this.scopes.pop();
    }
  }

  tick(at: At) {
    if (++this.steps > PAINT_LIMIT) throw new Refuse(at, `${this.decl.name} draws too much to become a picture: keep it under a few hundred shapes.`);
  }

  stmt(stmt: Stmt) {
    this.tick(stmt);
    switch (stmt.s) {
      case "var":
        this.scopes[this.scopes.length - 1].set(stmt.name, stmt.init ? this.ev(stmt.init) : 0);
        return;
      case "expr":
        this.ev(stmt.e);
        return;
      case "return":
        throw new PaintReturn();
      case "if":
        if (this.bool(stmt.c)) this.block(stmt.then);
        else if (stmt.else) this.block(stmt.else);
        return;
      case "unsupported": {
        const loop = stmt.loop;
        if (!loop) throw new Refuse(stmt, `${stmt.what} in ${this.decl.name}.paint: only counting for loops, ifs and drawing are turned into a picture.`);
        this.scopes.push(new Map());
        try {
          if (loop.init) this.stmt(loop.init);
          while (!loop.c || this.bool(loop.c)) {
            this.tick(stmt);
            this.block(loop.body);
            for (const step of loop.step) this.ev(step);
          }
        } finally {
          this.scopes.pop();
        }
        return;
      }
    }
  }

  lookup(name: string): Map<string, PV> | undefined {
    for (let i = this.scopes.length - 1; i >= 0; i--) if (this.scopes[i].has(name)) return this.scopes[i];
    return undefined;
  }

  field(name: string, at: D): PV {
    if (this.fieldValues.has(name)) return this.fieldValues.get(name)!;
    const source = this.fields.get(name);
    if (source === undefined) throw new Refuse(at, `${name}: ${this.decl.name} draws from what it's given, numbers, colours and its size.`);
    const value = typeof source === "function" ? source() : this.ev(source);
    this.fieldValues.set(name, value);
    return value;
  }

  num(d: D): Num {
    const v = this.ev(d);
    if (typeof v !== "number" && !isSym(v)) throw new Refuse(d, "A number is needed here.");
    return v;
  }
  /** A number that mustn't change: a loop's count, a point count. */
  fixed(d: D, why: string): number {
    const v = this.num(d);
    if (isSym(v)) throw new Refuse(d, `${why} can't depend on a value that changes (${v.e}): the picture's shapes are fixed, only their numbers change.`);
    return v;
  }
  bool(d: D): boolean {
    const v = this.ev(d);
    if (typeof v === "object" && !Array.isArray(v) && v.t === "symb") throw new Refuse(d, `${this.decl.name} branches on a value that changes (${v.e}): a live picture keeps its shapes and changes only their numbers. Use the value in the numbers (a ? b : c) instead.`);
    if (typeof v !== "boolean") throw new Refuse(d, "A true or false is needed here.");
    return v;
  }
  as<T extends string>(d: D, t: T, what: string): Extract<PV, { t: T }> {
    const v = this.ev(d);
    if (typeof v !== "object" || Array.isArray(v) || v.t !== t) throw new Refuse(d, `${what} is needed here.`);
    return v as Extract<PV, { t: T }>;
  }
  offset(d: D) {
    return this.as(d, "offset", "An Offset");
  }
  rect(d: D) {
    return this.as(d, "rect", "A Rect");
  }

  ev(d: D): PV {
    const color = (() => {
      try {
        return flutterColor(d);
      } catch {
        return undefined;
      }
    })();
    if (color) return { t: "color", c: color };
    const e = d;
    switch (e.k) {
      case "num":
        return Number(e.raw);
      case "bool":
        return e.value;
      case "str":
        if (e.parts.every((p) => typeof p === "string")) return e.parts.join("");
        throw new Refuse(d, "Text in a painter isn't drawn: Duet's pictures are shapes only.");
      case "paren":
      case "notnull":
        return this.ev(e.child);
      case "id": {
        const scope = this.lookup(e.name);
        if (scope) return scope.get(e.name)!;
        if (e.name === "pi") return Math.PI;
        if (e.name === "math") return { t: "math" };
        return this.field(e.name, d);
      }
      case "member":
        return this.member(e);
      case "call":
        return this.callV(e);
      case "list":
        return e.items.map((item) => {
          if ("k" in item && (item.k === "if" || item.k === "for" || item.k === "spread")) throw new Refuse(item, "Write the painter's list out item by item.");
          return this.ev(item as D);
        });
      case "cond": {
        const c = this.ev(e.c);
        if (typeof c === "boolean") return c ? this.ev(e.y) : this.ev(e.n);
        if (typeof c === "object" && !Array.isArray(c) && c.t === "symb") {
          const y = this.ev(e.y);
          const n = this.ev(e.n);
          if ((typeof y === "number" || isSym(y)) && (typeof n === "number" || isSym(n))) return { t: "sym", e: `(${c.e} ? ${dn(y)} : ${dn(n)})` };
          throw new Refuse(d, `${this.decl.name} chooses between shapes or colours on a value that changes (${c.e}): only numbers can change in a live picture.`);
        }
        throw new Refuse(e.c, "A true or false is needed here.");
      }
      case "unary": {
        if (e.op === "-") {
          const v = this.ev(e.child);
          if (typeof v === "number" || isSym(v)) return arith("-", 0, v);
          if (typeof v === "object" && !Array.isArray(v) && v.t === "offset") return { t: "offset", x: arith("-", 0, v.x), y: arith("-", 0, v.y) };
          throw new Refuse(d, "A number is needed here.");
        }
        if (e.op === "!") {
          const v = this.ev(e.child);
          if (typeof v === "object" && !Array.isArray(v) && v.t === "symb") return { t: "symb", e: `!${v.e}` };
          if (typeof v !== "boolean") throw new Refuse(d, "A true or false is needed here.");
          return !v;
        }
        if (e.op === "++" || e.op === "--") return this.assign(e.child, e.op === "++" ? "+=" : "-=", 1, d);
        throw new Refuse(d, `${e.op} in a painter isn't turned into a picture.`);
      }
      case "bin":
        return this.bin(e);
      case "assign":
        return this.assign(e.target, e.op, this.ev(e.value), d);
      case "cascade": {
        const target = this.ev(e.target);
        for (const [name, value] of e.sets) {
          if (value.k === "call" && name.endsWith("()")) this.method(target, name.slice(0, -2), value, value);
          else this.setProp(target, name, this.ev(value), value);
        }
        return target;
      }
      default:
        throw new Refuse(d, `${e.k === "unsupported" ? e.what : "This"} in a painter isn't turned into a picture.`);
    }
  }

  assign(target: D, op: string, value: PV, at: D): PV {
    const combine = (old: PV): PV => {
      if (op === "=") return value;
      const numeric = (v: PV) => typeof v === "number" || isSym(v);
      if (!numeric(old) || !numeric(value)) throw new Refuse(at, `${op} works on numbers here.`);
      const ops: Record<string, string> = { "+=": "+", "-=": "-", "*=": "*", "/=": "/", "~/=": "~/" };
      if (!ops[op]) throw new Refuse(at, `${op} in a painter isn't turned into a picture.`);
      return arith(ops[op], old as Num, value as Num);
    };
    if (target.k === "id") {
      const scope = this.lookup(target.name);
      if (!scope) throw new Refuse(at, `${target.name}: a painter only changes its own local values.`);
      const next = combine(scope.get(target.name)!);
      scope.set(target.name, next);
      return next;
    }
    if (target.k === "member") {
      const obj = this.ev(target.target);
      this.setProp(obj, target.name, combine(this.prop(obj, target.name, target)), at);
      return value;
    }
    throw new Refuse(at, "A painter only changes its own local values.");
  }

  setProp(obj: PV, name: string, value: PV, at: D) {
    const enumName = (v: PV) => (typeof v === "object" && !Array.isArray(v) && v.t === "enum" ? v.name : undefined);
    if (typeof obj === "object" && !Array.isArray(obj) && obj.t === "paint") {
      if (name === "color") {
        if (typeof value !== "object" || Array.isArray(value) || value.t !== "color") throw new Refuse(at, "A painter's colour must be a fixed one: Colors.x or Color(0x…), not the theme's or one that changes.");
        obj.color = value.c;
      } else if (name === "strokeWidth") obj.width = typeof value === "number" || isSym(value) ? value : 0;
      else if (name === "style") obj.stroke = enumName(value) === "stroke";
      else if (name === "strokeCap") obj.cap = enumName(value);
      else if (name === "strokeJoin") obj.join = enumName(value);
      else if (name === "isAntiAlias" || name === "filterQuality") return;
      else throw new Refuse(at, `Paint's ${name} has no SVG equivalent here: use a plain colour, fill or stroke.`);
      return;
    }
    if (typeof obj === "object" && !Array.isArray(obj) && obj.t === "path" && name === "fillType") {
      obj.evenOdd = enumName(value) === "evenOdd";
      return;
    }
    throw new Refuse(at, `Setting ${name} in a painter isn't turned into a picture.`);
  }

  prop(obj: PV, name: string, at: D): PV {
    if (typeof obj === "number" || isSym(obj)) {
      if (!isSym(obj)) {
        if (name === "isNegative") return obj < 0;
        if (name === "isEven" || name === "isOdd") return (Math.abs(obj) % 2 === 0) === (name === "isEven");
      }
      throw new Refuse(at, `.${name} on a number isn't turned into a picture.`);
    }
    if (typeof obj !== "object" || Array.isArray(obj)) {
      if (Array.isArray(obj) && name === "length") return obj.length;
      throw new Refuse(at, `.${name} isn't turned into a picture.`);
    }
    const half = (a: Num, b: Num) => arith("/", arith("+", a, b), 2);
    const minus = (a: Num, b: Num) => arith("-", a, b);
    switch (obj.t) {
      case "size":
        if (name === "width") return obj.w;
        if (name === "height") return obj.h;
        if (name === "shortestSide") return Math.min(obj.w, obj.h);
        if (name === "longestSide") return Math.max(obj.w, obj.h);
        if (name === "aspectRatio") return obj.w / obj.h;
        break;
      case "offset":
        if (name === "dx") return obj.x;
        if (name === "dy") return obj.y;
        if (name === "distance" && !isSym(obj.x) && !isSym(obj.y)) return Math.hypot(obj.x, obj.y);
        if (name === "direction" && !isSym(obj.x) && !isSym(obj.y)) return Math.atan2(obj.y, obj.x);
        break;
      case "rect": {
        const { l, tp, r, b } = obj;
        const w = minus(r, l);
        const h = minus(b, tp);
        const cx = half(l, r);
        const cy = half(tp, b);
        const props: Record<string, () => PV> = {
          left: () => l, top: () => tp, right: () => r, bottom: () => b, width: () => w, height: () => h,
          shortestSide: () => mathFn("min", [w, h], at), longestSide: () => mathFn("max", [w, h], at),
          center: () => ({ t: "offset", x: cx, y: cy }),
          topLeft: () => ({ t: "offset", x: l, y: tp }), topRight: () => ({ t: "offset", x: r, y: tp }),
          bottomLeft: () => ({ t: "offset", x: l, y: b }), bottomRight: () => ({ t: "offset", x: r, y: b }),
          centerLeft: () => ({ t: "offset", x: l, y: cy }), centerRight: () => ({ t: "offset", x: r, y: cy }),
          topCenter: () => ({ t: "offset", x: cx, y: tp }), bottomCenter: () => ({ t: "offset", x: cx, y: b }),
        };
        if (name in props) return props[name]();
        break;
      }
      case "paint":
        if (name === "color") return { t: "color", c: obj.color };
        if (name === "strokeWidth") return obj.width;
        break;
      case "math":
        if (name === "pi") return Math.PI;
        break;
    }
    throw new Refuse(at, `.${name} isn't turned into a picture.`);
  }

  member(e: Extract<D, { k: "member" }>): PV {
    const t = unconst(e.target);
    if (t.k === "id" && !this.lookup(t.name)) {
      if (PAINT_ENUMS.has(t.name)) return { t: "enum", name: e.name };
      if (t.name === "this") return this.field(e.name, e);
      if (t.name === "Offset" && e.name === "zero") return { t: "offset", x: 0, y: 0 };
      if (t.name === "Radius" && e.name === "zero") return { t: "radius", x: 0, y: 0 };
      if (t.name === "Rect" && e.name === "zero") return { t: "rect", l: 0, tp: 0, r: 0, b: 0 };
      if (t.name === "Size" && e.name === "zero") return { t: "size", w: 0, h: 0 };
      if (t.name === "Colors" && e.name === "transparent") return { t: "color", c: { hex: "#000000", alpha: 0, name: "transparent" } };
      if (t.name === "Theme" || t.name === "context") throw new Refuse(e, "A painter's colour must be a fixed one: Colors.x or Color(0x…), not the theme's.");
    }
    return this.prop(this.ev(e.target), e.name, e);
  }

  bin(e: Extract<D, { k: "bin" }>): PV {
    const symb = (v: PV): v is SymB => typeof v === "object" && !Array.isArray(v) && v.t === "symb";
    if (e.op === "&&" || e.op === "||") {
      const l = this.ev(e.l);
      if (typeof l === "boolean" && (e.op === "&&" ? !l : l)) return l;
      const r = this.ev(e.r);
      if (typeof l === "boolean" && typeof r === "boolean") return r;
      if ((typeof l === "boolean" || symb(l)) && (typeof r === "boolean" || symb(r))) return { t: "symb", e: `(${symb(l) ? l.e : l} ${e.op} ${symb(r) ? r.e : r})` };
      throw new Refuse(e, "A true or false is needed here.");
    }
    const l = this.ev(e.l);
    const r = this.ev(e.r);
    const numeric = (v: PV): v is Num => typeof v === "number" || isSym(v);
    if (numeric(l) && numeric(r)) {
      if (["+", "-", "*", "/", "~/"].includes(e.op)) return arith(e.op, l, r);
      if (["<", ">", "<=", ">=", "==", "!="].includes(e.op)) {
        if (!isSym(l) && !isSym(r)) {
          switch (e.op) {
            case "<": return l < r;
            case ">": return l > r;
            case "<=": return l <= r;
            case ">=": return l >= r;
            case "==": return l === r;
            case "!=": return l !== r;
          }
        }
        return { t: "symb", e: `(${dn(l)} ${e.op} ${dn(r)})` };
      }
      if (e.op === "%" && !isSym(l) && !isSym(r)) return ((l % r) + r) % r;
    }
    if (e.op === "==") return JSON.stringify(l) === JSON.stringify(r);
    if (e.op === "!=") return JSON.stringify(l) !== JSON.stringify(r);
    const off = (v: PV) => (typeof v === "object" && !Array.isArray(v) && v.t === "offset" ? v : undefined);
    const lo = off(l);
    const ro = off(r);
    if (lo && ro && (e.op === "+" || e.op === "-")) return { t: "offset", x: arith(e.op, lo.x, ro.x), y: arith(e.op, lo.y, ro.y) };
    if (lo && numeric(r) && (e.op === "*" || e.op === "/")) return { t: "offset", x: arith(e.op, lo.x, r), y: arith(e.op, lo.y, r) };
    if (lo && e.op === "&" && typeof r === "object" && !Array.isArray(r) && r.t === "size") return { t: "rect", l: lo.x, tp: lo.y, r: arith("+", lo.x, r.w), b: arith("+", lo.y, r.h) };
    throw new Refuse(e, `${e.op} on these values isn't turned into a picture.`);
  }

  callV(e: Extract<D, { k: "call" }>): PV {
    const name = calleeName(e.callee);
    const n = (i: number) => this.num(e.pos[i]);
    const opt = (key: string) => e.named.find(([k]) => k === key)?.[1];
    const add = (a: Num, b: Num) => arith("+", a, b);
    const sub = (a: Num, b: Num) => arith("-", a, b);
    const half = (a: Num) => arith("/", a, 2);
    const ctorScope = e.callee.k === "id" ? !this.lookup(e.callee.name) : e.callee.k === "member" && e.callee.target.k === "id" && !this.lookup(e.callee.target.name);
    if (name && ctorScope) {
      switch (name) {
        case "Offset":
          return { t: "offset", x: n(0), y: n(1) };
        case "Offset.fromDirection": {
          const dist = e.pos[1] ? n(1) : 1;
          return { t: "offset", x: arith("*", mathFn("cos", [n(0)], e), dist), y: arith("*", mathFn("sin", [n(0)], e), dist) };
        }
        case "Size":
          return { t: "size", w: this.fixed(e.pos[0], "A Size"), h: this.fixed(e.pos[1], "A Size") };
        case "Size.square":
          return { t: "size", w: this.fixed(e.pos[0], "A Size"), h: this.fixed(e.pos[0], "A Size") };
        case "Rect.fromLTWH":
          return { t: "rect", l: n(0), tp: n(1), r: add(n(0), n(2)), b: add(n(1), n(3)) };
        case "Rect.fromLTRB":
          return { t: "rect", l: n(0), tp: n(1), r: n(2), b: n(3) };
        case "Rect.fromPoints": {
          const a = this.offset(e.pos[0]);
          const b = this.offset(e.pos[1]);
          return { t: "rect", l: mathFn("min", [a.x, b.x], e), tp: mathFn("min", [a.y, b.y], e), r: mathFn("max", [a.x, b.x], e), b: mathFn("max", [a.y, b.y], e) };
        }
        case "Rect.fromCircle": {
          const c = this.offset(opt("center") ?? e.pos[0]);
          const r = this.num(opt("radius") ?? e.pos[1]);
          return { t: "rect", l: sub(c.x, r), tp: sub(c.y, r), r: add(c.x, r), b: add(c.y, r) };
        }
        case "Rect.fromCenter": {
          const c = this.offset(opt("center")!);
          const w = half(this.num(opt("width")!));
          const h = half(this.num(opt("height")!));
          return { t: "rect", l: sub(c.x, w), tp: sub(c.y, h), r: add(c.x, w), b: add(c.y, h) };
        }
        case "Radius.circular":
          return { t: "radius", x: n(0), y: n(0) };
        case "Radius.elliptical":
          return { t: "radius", x: n(0), y: n(1) };
        case "RRect.fromRectAndRadius": {
          const rad = this.as(e.pos[1], "radius", "A Radius");
          return { t: "rrect", rect: this.rect(e.pos[0]), rx: rad.x, ry: rad.y };
        }
        case "RRect.fromRectXY":
          return { t: "rrect", rect: this.rect(e.pos[0]), rx: n(1), ry: n(2) };
        case "RRect.fromLTRBR": {
          const rad = this.as(e.pos[4], "radius", "A Radius");
          return { t: "rrect", rect: { t: "rect", l: n(0), tp: n(1), r: n(2), b: n(3) }, rx: rad.x, ry: rad.y };
        }
        case "RRect.fromLTRBXY":
          return { t: "rrect", rect: { t: "rect", l: n(0), tp: n(1), r: n(2), b: n(3) }, rx: n(4), ry: n(5) };
        case "Paint":
          return { t: "paint", color: { hex: "#000000", alpha: 1, name: "black" }, stroke: false, width: 0 };
        case "Path":
          return { t: "path", d: [], evenOdd: false };
      }
      const bare = name.replace(/^math\./, "");
      if (MATH_FNS[bare] && (name.startsWith("math.") || e.callee.k === "id")) return mathFn(bare, e.pos.map((p) => this.num(p)), e);
      if (e.callee.k === "id") throw new Refuse(e, `${name} in a painter isn't turned into a picture: only shapes are (no TextPainter, images or shaders).`);
    }
    if (e.callee.k !== "member") throw new Refuse(e, "This call in a painter isn't turned into a picture.");
    return this.method(this.ev(e.callee.target), e.callee.name, e, e);
  }

  method(target: PV, name: string, e: Extract<D, { k: "call" }>, at: D): PV {
    const n = (i: number) => this.num(e.pos[i]);
    const opt = (key: string) => e.named.find(([k]) => k === key)?.[1];
    const add = (a: Num, b: Num) => arith("+", a, b);
    if (typeof target === "number" || isSym(target)) {
      switch (name) {
        case "toDouble": return target;
        case "toInt": return isSym(target) ? mathFn("floor", [target], at) : Math.trunc(target);
        case "abs": case "round": case "floor": case "ceil": return mathFn(name, [target], at);
        case "clamp": return mathFn("clamp", [target, n(0), n(1)], at);
      }
    }
    if (typeof target === "object" && !Array.isArray(target)) {
      switch (target.t) {
        case "canvas":
          this.draw(name, e);
          return 0;
        case "path":
          this.pathOp(target, name, e);
          return target;
        case "color": {
          const c = target.c;
          const alpha = (v: Num) => {
            if (isSym(v)) throw new Refuse(at, "A colour's opacity can't change in a live picture: give it a fixed one.");
            return v;
          };
          if (name === "withOpacity") return { t: "color", c: { ...c, alpha: alpha(n(0)) } };
          if (name === "withAlpha") return { t: "color", c: { ...c, alpha: alpha(n(0)) / 255 } };
          if (name === "withValues" && opt("alpha")) return { t: "color", c: { ...c, alpha: alpha(this.num(opt("alpha")!)) } };
          break;
        }
        case "size":
          if (name === "center") {
            const o = this.offset(e.pos[0]);
            return { t: "offset", x: add(o.x, target.w / 2), y: add(o.y, target.h / 2) };
          }
          break;
        case "offset":
          if (name === "translate") return { t: "offset", x: add(target.x, n(0)), y: add(target.y, n(1)) };
          if (name === "scale") return { t: "offset", x: arith("*", target.x, n(0)), y: arith("*", target.y, n(1)) };
          break;
        case "rect":
          if (name === "deflate" || name === "inflate") {
            const by = name === "deflate" ? n(0) : arith("-", 0, n(0));
            const sub = (a: Num, b: Num) => arith("-", a, b);
            return { t: "rect", l: add(target.l, by), tp: add(target.tp, by), r: sub(target.r, by), b: sub(target.b, by) };
          }
          if (name === "shift") {
            const o = this.offset(e.pos[0]);
            return { t: "rect", l: add(target.l, o.x), tp: add(target.tp, o.y), r: add(target.r, o.x), b: add(target.b, o.y) };
          }
          if (name === "translate") return { t: "rect", l: add(target.l, n(0)), tp: add(target.tp, n(1)), r: add(target.r, n(0)), b: add(target.b, n(1)) };
          break;
      }
    }
    throw new Refuse(at, `.${name}() in a painter isn't turned into a picture.`);
  }

  paintAttrs(p: PaintV, forceStroke = false): string {
    const c = svgColor(p.color);
    if (p.stroke || forceStroke) {
      return [
        "fill='none'",
        `stroke='${c}'`,
        `stroke-width='${svgNum(p.width === 0 ? 1 : p.width)}'`,
        p.color.alpha < 1 && `stroke-opacity='${svgNum(p.color.alpha)}'`,
        p.cap && p.cap !== "butt" && `stroke-linecap='${p.cap}'`,
        p.join && p.join !== "miter" && `stroke-linejoin='${p.join}'`,
      ].filter(Boolean).join(" ");
    }
    return [`fill='${c}'`, p.color.alpha < 1 && `fill-opacity='${svgNum(p.color.alpha)}'`].filter(Boolean).join(" ");
  }

  draw(name: string, e: Extract<D, { k: "call" }>) {
    const paint = (i: number) => this.as(e.pos[i], "paint", "A Paint");
    const n = (i: number) => this.num(e.pos[i]);
    const sub = (a: Num, b: Num) => arith("-", a, b);
    const half = (a: Num, b: Num) => arith("/", arith("+", a, b), 2);
    const shape = (tag: string, attrs: string, p: PaintV, force = false) => this.out.push(`<${tag} ${attrs} ${this.paintAttrs(p, force)}/>`);
    const box = (r: Rect) => `x='${svgNum(r.l)}' y='${svgNum(r.tp)}' width='${svgNum(sub(r.r, r.l))}' height='${svgNum(sub(r.b, r.tp))}'`;
    switch (name) {
      case "drawCircle": {
        const c = this.offset(e.pos[0]);
        return shape("circle", `cx='${svgNum(c.x)}' cy='${svgNum(c.y)}' r='${svgNum(n(1))}'`, paint(2));
      }
      case "drawRect":
        return shape("rect", box(this.rect(e.pos[0])), paint(1));
      case "drawRRect": {
        const rr = this.as(e.pos[0], "rrect", "An RRect");
        return shape("rect", `${box(rr.rect)} rx='${svgNum(rr.rx)}' ry='${svgNum(rr.ry)}'`, paint(1));
      }
      case "drawOval": {
        const r = this.rect(e.pos[0]);
        return shape("ellipse", `cx='${svgNum(half(r.l, r.r))}' cy='${svgNum(half(r.tp, r.b))}' rx='${svgNum(arith("/", sub(r.r, r.l), 2))}' ry='${svgNum(arith("/", sub(r.b, r.tp), 2))}'`, paint(1));
      }
      case "drawLine": {
        const a = this.offset(e.pos[0]);
        const b = this.offset(e.pos[1]);
        return shape("line", `x1='${svgNum(a.x)}' y1='${svgNum(a.y)}' x2='${svgNum(b.x)}' y2='${svgNum(b.y)}'`, paint(2), true);
      }
      case "drawPath": {
        const path = this.as(e.pos[0], "path", "A Path");
        if (!path.d.length) return;
        return shape("path", `d='${path.d.join(" ")}'${path.evenOdd ? " fill-rule='evenodd'" : ""}`, paint(1));
      }
      case "drawArc": {
        const r = this.rect(e.pos[0]);
        const center = this.bool(e.pos[3]);
        const d = arcPath(r, n(1), n(2), "M", e);
        return shape("path", `d='${center ? `M ${svgNum(half(r.l, r.r))} ${svgNum(half(r.tp, r.b))} ${d.replace(/^M/, "L")} Z` : d}'`, paint(4));
      }
      case "drawPaint":
        return shape("rect", `x='0' y='0' width='${svgNum(this.size.w)}' height='${svgNum(this.size.h)}'`, { ...paint(0), stroke: false });
      case "drawColor": {
        const c = this.as(e.pos[0], "color", "A colour");
        return shape("rect", `x='0' y='0' width='${svgNum(this.size.w)}' height='${svgNum(this.size.h)}'`, { t: "paint", color: c.c, stroke: false, width: 0 });
      }
      case "save":
        this.saved.push(this.open);
        return;
      case "restore": {
        const to = this.saved.pop() ?? 0;
        while (this.open > to) this.close();
        return;
      }
      case "translate":
        this.out.push(`<g transform='translate(${svgNum(n(0))} ${svgNum(n(1))})'>`);
        this.open++;
        return;
      case "rotate":
        this.out.push(`<g transform='rotate(${svgNum(arith("*", n(0), 180 / Math.PI))})'>`);
        this.open++;
        return;
      case "scale":
        this.out.push(`<g transform='scale(${svgNum(n(0))} ${svgNum(e.pos[1] ? n(1) : n(0))})'>`);
        this.open++;
        return;
    }
    throw new Refuse(e, `canvas.${name} isn't turned into a picture: Duet draws circles, rects, rounded rects, ovals, lines, arcs and paths.`);
  }

  pathOp(path: PathV, name: string, e: Extract<D, { k: "call" }>) {
    const n = (i: number) => svgNum(this.num(e.pos[i]));
    const opt = (key: string) => e.named.find(([k]) => k === key)?.[1];
    const push = (s: string) => path.d.push(s);
    const add = (a: Num, b: Num) => arith("+", a, b);
    const sub = (a: Num, b: Num) => arith("-", a, b);
    switch (name) {
      case "moveTo": return push(`M ${n(0)} ${n(1)}`);
      case "lineTo": return push(`L ${n(0)} ${n(1)}`);
      case "relativeMoveTo": return push(`m ${n(0)} ${n(1)}`);
      case "relativeLineTo": return push(`l ${n(0)} ${n(1)}`);
      case "quadraticBezierTo": return push(`Q ${n(0)} ${n(1)} ${n(2)} ${n(3)}`);
      case "relativeQuadraticBezierTo": return push(`q ${n(0)} ${n(1)} ${n(2)} ${n(3)}`);
      case "cubicTo": return push(`C ${n(0)} ${n(1)} ${n(2)} ${n(3)} ${n(4)} ${n(5)}`);
      case "relativeCubicTo": return push(`c ${n(0)} ${n(1)} ${n(2)} ${n(3)} ${n(4)} ${n(5)}`);
      case "close": return push("Z");
      case "reset": path.d.length = 0; return;
      case "addRect": {
        const r = this.rect(e.pos[0]);
        return push(`M ${svgNum(r.l)} ${svgNum(r.tp)} H ${svgNum(r.r)} V ${svgNum(r.b)} H ${svgNum(r.l)} Z`);
      }
      case "addOval":
        return push(arcPath(this.rect(e.pos[0]), 0, 2 * Math.PI, "M", e) + " Z");
      case "addRRect": {
        const rr = this.as(e.pos[0], "rrect", "An RRect");
        const { l, tp, r, b } = rr.rect;
        const x = mathFn("min", [rr.rx, arith("/", sub(r, l), 2)], e);
        const y = mathFn("min", [rr.ry, arith("/", sub(b, tp), 2)], e);
        const a = (ex: Num, ey: Num) => `A ${svgNum(x)} ${svgNum(y)} 0 0 1 ${svgNum(ex)} ${svgNum(ey)}`;
        return push(`M ${svgNum(add(l, x))} ${svgNum(tp)} H ${svgNum(sub(r, x))} ${a(r, add(tp, y))} V ${svgNum(sub(b, y))} ${a(sub(r, x), b)} H ${svgNum(add(l, x))} ${a(l, sub(b, y))} V ${svgNum(add(tp, y))} ${a(add(l, x), tp)} Z`);
      }
      case "addArc":
        return push(arcPath(this.rect(e.pos[0]), this.num(e.pos[1]), this.num(e.pos[2]), "M", e));
      case "arcTo":
        return push(arcPath(this.rect(e.pos[0]), this.num(e.pos[1]), this.num(e.pos[2]), e.pos[3] && this.bool(e.pos[3]) ? "M" : "L", e));
      case "arcToPoint": {
        const to = this.offset(e.pos[0]);
        const rad = opt("radius") ? this.as(opt("radius")!, "radius", "A Radius") : { x: 0, y: 0 };
        const large = opt("largeArc") ? this.bool(opt("largeArc")!) : false;
        const clockwise = opt("clockwise") ? this.bool(opt("clockwise")!) : true;
        const rotation = opt("rotation") ? this.num(opt("rotation")!) : 0;
        return push(`A ${svgNum(rad.x)} ${svgNum(rad.y)} ${svgNum(rotation)} ${large ? 1 : 0} ${clockwise ? 1 : 0} ${svgNum(to.x)} ${svgNum(to.y)}`);
      }
      case "addPolygon": {
        const points = this.ev(e.pos[0]);
        if (!Array.isArray(points)) throw new Refuse(e, "addPolygon takes a list of Offsets.");
        const offsets = points.map((p) => {
          if (typeof p !== "object" || Array.isArray(p) || p.t !== "offset") throw new Refuse(e, "addPolygon takes a list of Offsets.");
          return p;
        });
        if (!offsets.length) return;
        push(offsets.map((p, i) => `${i ? "L" : "M"} ${svgNum(p.x)} ${svgNum(p.y)}`).join(" ") + (this.bool(e.pos[1]) ? " Z" : ""));
        return;
      }
    }
    throw new Refuse(e, `path.${name} isn't turned into a picture.`);
  }
}

/**
 * An arc of the oval in a rect, from start through sweep radians, clockwise
 * when sweep is positive. A sweep that changes is held just short of a full
 * turn (where an SVG arc's ends meet and it vanishes), its flags worked out live.
 */
function arcPath(r: Rect, start: Num, sweep: Num, move: "M" | "L", at: At): string {
  const half = (a: Num, b: Num) => arith("/", arith("+", a, b), 2);
  const cx = half(r.l, r.r);
  const cy = half(r.tp, r.b);
  const rx = arith("/", arith("-", r.r, r.l), 2);
  const ry = arith("/", arith("-", r.b, r.tp), 2);
  const point = (a: Num) => `${svgNum(arith("+", cx, arith("*", rx, mathFn("cos", [a], at))))} ${svgNum(arith("+", cy, arith("*", ry, mathFn("sin", [a], at))))}`;
  if (!isSym(sweep)) {
    const flag = sweep >= 0 ? 1 : 0;
    const arc = (to: Num, large: number) => `A ${svgNum(rx)} ${svgNum(ry)} 0 ${large} ${flag} ${point(to)}`;
    if (Math.abs(sweep) >= 2 * Math.PI - 1e-9) return `${move} ${point(start)} ${arc(arith("+", start, sweep / 2), 0)} ${arc(start, 0)}`;
    return `${move} ${point(start)} ${arc(arith("+", start, sweep), Math.abs(sweep) > Math.PI ? 1 : 0)}`;
  }
  const held = mathFn("clamp", [sweep, -6.2831, 6.2831], at);
  const large: Sym = { t: "sym", e: `(abs(${sweep.e}) > ${dn(Math.PI)} ? 1 : 0)` };
  const flag: Sym = { t: "sym", e: `(${sweep.e} >= 0 ? 1 : 0)` };
  return `${move} ${point(start)} A ${svgNum(rx)} ${svgNum(ry)} 0 ${svgNum(large)} ${svgNum(flag)} ${point(arith("+", start, held))}`;
}

/**
 * A picture as Svg's src, a Duet string: the markup in a data: address, with
 * what changes interpolated (${state.progress * 360}).
 */
function svgSource(markup: string): string {
  let out = '"data:image/svg+xml,';
  const parts = markup.split(/\u0001([^\u0002]*)\u0002/);
  parts.forEach((part, i) => {
    if (i % 2) out += "${" + part + "}";
    else out += JSON.stringify(part.replace(/%/g, "%25").replace(/#/g, "%23")).slice(1, -1).replace(/\$\{/g, "\\${");
  });
  return out + '"';
}

/** The type a painter's field is, by its declaration: a number, a true or false, or something else. */
function fieldKind(decl: ClassDecl, name: string): "number" | "bool" | undefined {
  const type = decl.members.find((m) => m.kind === "field" && m.name === name)?.type?.replace(/\?$/, "");
  if (type === "double" || type === "int" || type === "num") return "number";
  if (type === "bool") return "bool";
  return undefined;
}

const PAINT_WIDGETS: Record<string, Handler> = {
  CustomPaint(args, ctx) {
    const painters = ["painter", "foregroundPainter"].map((key) => args.get(key)).filter((d): d is D => Boolean(d));
    const sizeD = args.get("size");
    const child = args.get("child");
    args.done(["isComplex", "willChange"]);
    if (!painters.length) return child ? this.widget(child, ctx) : "Empty()";
    if (child) throw new Refuse(child, "CustomPaint with a child: put the CustomPaint (with its size) and the child in a Stack.");
    let size: { w: number; h: number } | undefined;
    if (sizeD) {
      const s = unconst(sizeD);
      const name = s.k === "call" ? calleeName(s.callee) : undefined;
      const nums = s.k === "call" ? s.pos.map(numberOf) : [];
      if (name === "Size" && nums.length === 2 && nums.every((x) => x !== undefined && isFinite(x))) size = { w: nums[0]!, h: nums[1]! };
      else if (name === "Size.square" && nums[0] !== undefined && isFinite(nums[0])) size = { w: nums[0], h: nums[0] };
      else throw new Refuse(sizeD, "CustomPaint's size must be written out: Size(200, 120).");
    }
    size ??= ctx.paintSize;
    if (!size) throw new Refuse(args.call, "A CustomPaint becomes an SVG picture of a fixed size: give it size: Size(w, h), or put it in a SizedBox with a width and height.");
    const parts: string[] = [];
    for (const painter of painters) {
      const p = unconst(painter);
      const name = p.k === "call" ? calleeName(p.callee) : undefined;
      const decl = name ? this.painters.get(name) : undefined;
      if (!decl || p.k !== "call") throw new Refuse(painter, "A CustomPaint's painter must be a CustomPainter class of the app, made right here: painter: RingPainter(…).");
      const ctor = decl.members.find((m) => m.kind === "constructor");
      const fields = new Map<string, D | (() => PV)>();
      const caller = new Painting(decl, new Map(), size);
      for (const member of decl.members) if (member.kind === "field" && member.init) fields.set(member.name, member.init);
      let index = 0;
      for (const param of ctor?.params ?? []) {
        const named_ = p.named.find(([key]) => key === param.name)?.[1];
        const given = named_ ?? (p.named.length && !p.pos.length ? undefined : p.pos[index++]);
        const value = given ?? param.init;
        if (!value || !param.field) continue;
        if (!given) {
          fields.set(param.name, value);
          continue;
        }
        fields.set(param.name, () => {
          try {
            return caller.ev(given);
          } catch (error) {
            if (!(error instanceof Refuse)) throw error;
            // From state or the page: a Duet expression the picture is redrawn with.
            const kind = fieldKind(decl, param.name);
            if (kind) {
              try {
                const e = this.expr(given, ctx);
                return kind === "number" ? { t: "sym", e } : { t: "symb", e };
              } catch (inner) {
                if (!(inner instanceof Refuse)) throw inner;
                throw new CallerRefuse(inner.at, inner.message);
              }
            }
            throw new CallerRefuse(given, `${decl.name}'s ${param.name}: what a painter is given from state must be a number or a true or false (a colour or a list must be fixed: Colors.x, [1, 2]). ${error.message}`);
          }
        });
      }
      try {
        parts.push(new Painting(decl, fields, size).run());
      } catch (error) {
        if (!(error instanceof Refuse)) throw error;
        if (error instanceof CallerRefuse) throw error;
        // Inside the painter: its own file and line.
        this.note(decl.file, error.at.from, "refused", error.message);
        return "Empty()";
      }
    }
    const markup = parts.length === 1 ? parts[0] : parts[0].replace(/<\/svg>$/, "") + parts.slice(1).map((s) => s.replace(/^<svg[^>]*>/, "")).join("");
    const label = ctx.ariaLabel;
    ctx.ariaLabel = undefined;
    return call("Svg", [["src", svgSource(markup)], ["width", svgNum(size.w)], ["height", svgNum(size.h)], label ? ["label", label] : undefined]);
  },
};

/** A refusal in what a painter was given: in the caller's file. */
class CallerRefuse extends Refuse {}

Object.assign(WIDGETS, MORE_WIDGETS, PAINT_WIDGETS);

// --- the project ------------------------------------------------------------------

function widgetKind(decl: ClassDecl): "stateless" | "stateful" | "state" | undefined {
  if (decl.extendsName === "StatelessWidget") return "stateless";
  if (decl.extendsName === "StatefulWidget") return "stateful";
  if (decl.extendsName === "State") return "state";
  return undefined;
}

/** The call a builder makes: (context, state) => StorePage(storeId: …). */
function builtCall(d: D | undefined): Extract<D, { k: "call" }> | undefined {
  if (!d) return undefined;
  let e = unconst(d);
  if (e.k === "fn") {
    if (Array.isArray(e.body)) {
      const ret = e.body.find((stmt): stmt is Extract<Stmt, { s: "return" }> => stmt.s === "return");
      if (!ret?.e) return undefined;
      e = unconst(ret.e);
    } else e = unconst(e.body);
  }
  return e.k === "call" ? e : undefined;
}

/** The widget class a builder makes: (context, state) => const MenuPage(). */
function builtClass(d: D | undefined): string | undefined {
  if (!d) return undefined;
  let e = unconst(d);
  if (e.k === "fn") {
    if (Array.isArray(e.body)) {
      const ret = e.body.find((stmt): stmt is Extract<Stmt, { s: "return" }> => stmt.s === "return");
      if (!ret?.e) return undefined;
      e = unconst(ret.e);
    } else e = unconst(e.body);
  }
  return e.k === "call" ? calleeName(e.callee) : undefined;
}

function scanCalls(file: SourceFile, names: string[]): Extract<D, { k: "call" }>[] {
  const found: Extract<D, { k: "call" }>[] = [];
  for (let i = 0; i < file.tokens.length; i++) {
    const token = file.tokens[i];
    if (token.kind !== "name") continue;
    const dotted = file.tokens[i + 1]?.text === "." && file.tokens[i + 2]?.kind === "name" ? `${token.text}.${file.tokens[i + 2].text}` : token.text;
    if (!names.includes(dotted) && !names.includes(token.text)) continue;
    const parser = new Parser(file.tokens);
    parser.p = i;
    try {
      const e = parser.postfix(parser.primary());
      if (e.k === "call") found.push(e);
    } catch {
      // not a call here
    }
  }
  return found;
}

const OPACITY = new Set(["withOpacity", "withValues", "withAlpha"]);

/** How opaque withOpacity(o), withValues(alpha: o) or withAlpha(a) makes a colour, 0…1. */
function opacityOf(e: Extract<D, { k: "call" }>): number | undefined {
  if (e.callee.k !== "member") return undefined;
  const value = numberOf(e.callee.name === "withValues" ? e.named.find(([key]) => key === "alpha")?.[1] : e.pos[0]);
  if (value === undefined) return undefined;
  return e.callee.name === "withAlpha" ? value / 255 : value;
}

/**
 * A colour Flutter writes as a value: Colors.red, Colors.red.shade700,
 * Colors.red[700], Color(0xFF…), Color.fromARGB/fromRGBO, any of them made
 * see-through. Undefined for anything else (a theme role, an option).
 */
function flutterColor(d: D): FlutterColor | undefined {
  const e = unconst(d.k === "notnull" ? d.child : d);
  const colors = (x: D) => (x.k === "member" && x.target.k === "id" && x.target.name === "Colors" ? x.name : undefined);
  const known = (found: FlutterColor | undefined, name: string) => {
    if (!found) throw new Refuse(d, `Colors.${name} isn't one of Flutter's colours.`);
    return found;
  };
  if (e.k === "member") {
    const name = colors(e);
    if (name === "transparent") throw new Refuse(d, "Colors.transparent: leave the colour out instead.");
    if (name) return known(materialColor(name), name);
    const shade = /^shade(\d+)$/.exec(e.name);
    const swatch = colors(unconst(e.target));
    if (shade && swatch) return known(materialColor(swatch, shade[1]), `${swatch}.${e.name}`);
  }
  if (e.k === "index") {
    const swatch = colors(unconst(e.target));
    const shade = numberOf(e.index);
    if (swatch && shade !== undefined) return known(materialColor(swatch, String(shade)), `${swatch}[${shade}]`);
  }
  if (e.k === "call") {
    const name = calleeName(e.callee);
    const nums = e.pos.map(numberOf);
    if (name === "Color" && nums.length === 1 && nums[0] !== undefined) return argbColor(nums[0]);
    if (name === "Color.fromARGB" && nums.length === 4 && nums.every((n) => n !== undefined)) return rgbColor(nums[1]!, nums[2]!, nums[3]!, nums[0]! / 255);
    if (name === "Color.fromRGBO" && nums.length === 4 && nums.every((n) => n !== undefined)) return rgbColor(nums[0]!, nums[1]!, nums[2]!, nums[3]!);
    if (name === "Color" || name === "Color.fromARGB" || name === "Color.fromRGBO") throw new Refuse(d, `${name} takes numbers written out (Color(0xFF1A73E8)).`);
    if (e.callee.k === "member" && OPACITY.has(e.callee.name)) {
      const base = flutterColor(e.callee.target);
      const alpha = opacityOf(e);
      if (base && alpha !== undefined) return { ...base, alpha: base.alpha * alpha, name: `${base.name}${Math.round(alpha * 100)}` };
    }
  }
  return undefined;
}

/** ThemeData roles as Duet's: the rest become colours of the project's own, by their Flutter name. */
const THEME_DATA_ROLES: Record<string, string> = {
  primaryColor: "primary",
  scaffoldBackgroundColor: "background",
  cardColor: "surface",
  canvasColor: "background",
  dividerColor: "border",
};

/**
 * The app's ThemeData (MaterialApp's theme and darkTheme, wherever written):
 * its colours as the theme's roles, light and dark, and its themeMode.
 */
function themes(files: SourceFile[], conv: Converter) {
  const darkAt = new Set<number>();
  for (const file of files)
    for (const app of scanCalls(file, ["MaterialApp", "MaterialApp.router"])) {
      const mode = app.named.find(([key]) => key === "themeMode")?.[1];
      if (mode?.k === "member" && ["light", "dark", "system"].includes(mode.name)) conv.theme.changes.themeMode = mode.name as "light" | "dark" | "system";
      const dark = app.named.find(([key]) => key === "darkTheme")?.[1];
      if (dark) darkAt.add(unconst(dark).from);
    }
  const isDark = (e: Extract<D, { k: "call" }>) =>
    e.named.some(([key, value]) => key === "brightness" && value.k === "member" && value.name === "dark");
  for (const file of files)
    for (const data of scanCalls(file, ["ThemeData", "ThemeData.light", "ThemeData.dark"])) {
      const scheme = data.named.find(([key]) => key === "colorScheme")?.[1];
      const schemeCall = scheme && unconst(scheme).k === "call" ? (unconst(scheme) as Extract<D, { k: "call" }>) : undefined;
      const dark =
        darkAt.has(data.from) || calleeName(data.callee) === "ThemeData.dark" || isDark(data) || (schemeCall !== undefined && (calleeName(schemeCall.callee) === "ColorScheme.dark" || isDark(schemeCall)));
      if (dark && !conv.theme.changes.themeMode) conv.theme.changes.themeMode = darkAt.size ? "system" : "dark";
      const set = (role: string, value: D) => {
        try {
          const color = flutterColor(value);
          if (color) conv.theme.role(role, color, dark);
          else conv.note(file, value.from, "approximated", `${role}: only colours written out (Colors.…, Color(0x…)) go into Duet's theme.`);
        } catch (error) {
          if (!(error instanceof Refuse)) throw error;
          conv.note(file, error.at.from, "refused", error.message);
        }
      };
      // A seed: the whole palette, as Flutter works it out.
      const safeColor = (value: D) => {
        try {
          return flutterColor(value);
        } catch (error) {
          if (!(error instanceof Refuse)) throw error;
          conv.note(file, error.at.from, "refused", error.message);
          return null;
        }
      };
      const seeded = (seedD: D, from: Extract<D, { k: "call" }>) => {
        const seed = safeColor(seedD);
        if (!seed) return conv.note(file, seedD.from, "refused", "A seed colour must be written out (Colors.…, Color(0x…)).");
        const variantD = from.named.find(([key]) => key === "dynamicSchemeVariant")?.[1];
        const variant = variantD?.k === "member" ? variantD.name : "tonalSpot";
        if (!SCHEME_VARIANTS.includes(variant)) conv.note(file, variantD!.from, "refused", `DynamicSchemeVariant.${variant} isn't one of Flutter's.`);
        const contrast = numberOf(from.named.find(([key]) => key === "contrastLevel")?.[1]) ?? 0;
        conv.theme.seed(seed.hex, variant, contrast, dark ? "dark" : "light");
      };
      const fields = data.named.find(([key]) => key === "inputDecorationTheme")?.[1];
      const fieldsCall = fields && unconst(fields);
      if (fieldsCall?.k === "call" && calleeName(fieldsCall.callee) === "InputDecorationTheme" && (!dark || !conv.fieldTheme)) conv.fieldTheme = { decoration: fieldsCall, file };
      else if (fields && !dark) conv.note(file, fields.from, "approximated", "inputDecorationTheme: only InputDecorationTheme(...) written out applies to Duet's fields.");
      const seedD = data.named.find(([key]) => key === "colorSchemeSeed")?.[1];
      if (seedD) seeded(seedD, data);
      // The role a ColorScheme argument sets: Duet's own, or a token named for it.
      const setRole = (key: string, value: D) => {
        const color = (M3_ROLES as readonly string[]).includes(key) ? safeColor(value) : undefined;
        if (color) conv.theme.schemeRole(key as M3Role, color.hex.toLowerCase(), dark);
        set(DUET_OF_M3[key as M3Role] ?? COLOR_ROLES[key] ?? key, value);
      };
      if (schemeCall) {
        const kind = calleeName(schemeCall.callee);
        const seedColor = schemeCall.named.find(([key]) => key === "seedColor")?.[1];
        if (seedColor) seeded(seedColor, schemeCall);
        for (const [key, value] of schemeCall.named) {
          if (key === "brightness" || key === "dynamicSchemeVariant" || key === "contrastLevel" || key === "seedColor") continue;
          setRole(key, value);
        }
        if (kind && !/^ColorScheme(\.(fromSeed|light|dark))?$/.test(kind)) conv.note(file, scheme!.from, "approximated", `${kind}: only ColorScheme(…), .light, .dark and .fromSeed are read.`);
      }
      // ThemeData's own colours, over its scheme's.
      for (const [key, value] of data.named) if (THEME_DATA_ROLES[key]) set(THEME_DATA_ROLES[key], value);
      // The typeface: fontFamily: 'Inter', or textTheme: GoogleFonts.interTextTheme(…).
      const font = data.named.find(([key]) => key === "fontFamily")?.[1];
      const textTheme = data.named.find(([key]) => key === "textTheme")?.[1];
      const themed = textTheme && unconst(textTheme);
      const family =
        font && unconst(font).k === "str" ? stringOf(unconst(font)) : themed?.k === "call" ? googleFont(themed, "TextTheme") : undefined;
      if (family && FONT_FAMILY.test(family)) conv.theme.changes.font = family;
      else if (font) conv.note(file, font.from, "approximated", "ThemeData's fontFamily: Duet's theme font is a Google Fonts family by name ('Inter'); this one is left out.");
    }
}

function routes(files: SourceFile[], conv: Converter): { paths: Map<string, string>; entry?: string; fields: Map<string, Map<string, string>> } {
  const paths = new Map<string, string>();
  /** Per page class: its fields filled from the route, and the $param each is. */
  const fields = new Map<string, Map<string, string>>();
  let entry: string | undefined;
  for (const file of files) {
    for (const route of scanCalls(file, ["GoRoute"])) {
      const path = route.named.find(([key]) => key === "path")?.[1];
      const builder = route.named.find(([key]) => key === "builder")?.[1] ?? route.named.find(([key]) => key === "pageBuilder")?.[1];
      const cls = builtClass(builder);
      if (path?.k === "str" && path.parts.length === 1 && typeof path.parts[0] === "string" && cls) {
        let p = path.parts[0];
        if (!p.startsWith("/")) {
          conv.note(file, path.from, "refused", `GoRoute path '${p}': nested routes must be written in full ('/parent/${p}').`);
          continue;
        }
        p = p.replace(/:([A-Za-z_][A-Za-z0-9_]*)/g, "$$$1");
        if (!paths.has(cls)) paths.set(cls, p);
        const built = builtCall(builder);
        const own = new Map<string, string>();
        for (const [key, value] of built?.named ?? []) {
          let v = unconst(value);
          if (v.k === "notnull") v = unconst(v.child);
          if (v.k === "bin" && v.op === "??") v = unconst(v.l);
          if (v.k === "notnull") v = unconst(v.child);
          const param = v.k === "index" && v.target.k === "member" && v.target.name === "pathParameters" && v.index.k === "str" && typeof v.index.parts[0] === "string" ? (v.index.parts[0] as string) : undefined;
          if (param) own.set(key, param);
          else if (key !== "key") conv.note(file, value.from, "refused", `${cls}'s ${key}: a page's fields come from its path (state.pathParameters['${key}']).`);
        }
        if (own.size) fields.set(cls, own);
      }
    }
    for (const app of scanCalls(file, ["MaterialApp", "CupertinoApp"])) {
      const home = builtClass(app.named.find(([key]) => key === "home")?.[1]);
      if (home) {
        paths.set(home, "/");
        entry = home;
      }
      const table = app.named.find(([key]) => key === "routes")?.[1];
      if (table?.k === "map")
        for (const [key, value] of table.entries) {
          const cls = builtClass(value);
          if (key.k === "str" && typeof key.parts[0] === "string" && cls) paths.set(cls, key.parts[0] as string);
        }
      const initial = app.named.find(([key]) => key === "initialRoute")?.[1];
      if (initial?.k === "str" && typeof initial.parts[0] === "string")
        entry = [...paths].find(([, path]) => path === initial.parts[0])?.[0] ?? entry;
    }
  }
  if (!entry) entry = [...paths].find(([, path]) => path === "/")?.[0];
  return { paths, entry, fields };
}

function optionOf(field: Member, init: D | undefined, conv: Converter | undefined, file: SourceFile): OptionInfo | undefined {
  const raw = field.type ?? "";
  const nullable = raw.endsWith("?");
  const type = raw.replace(/\?$/, "");
  const base = { name: field.name, init, nullable };
  if (type === "String") return { ...base, kind: "string" };
  if (/^(int|double|num)$/.test(type)) return { ...base, kind: "number" };
  if (type === "bool") return { ...base, kind: "bool" };
  if (type === "Color") return { ...base, kind: "color" };
  if (/^(VoidCallback|GestureTapCallback|void Function\(\)|Function)$/.test(type)) return { ...base, kind: "action" };
  if (DATA_TYPES.has(type)) return { ...base, kind: "data", dataType: type };
  const list = /^List<(\w+)>$/.exec(type);
  if (list && DATA_TYPES.has(list[1])) return { ...base, kind: "data", dataType: list[1], list: true };
  conv?.note(file, field.from, "refused", `${field.name}: a component's field must be a String, int, double, bool, Color, VoidCallback or a store's data (${[...DATA_TYPES].join(", ")}). ${type ? `(${type})` : ""}`.trim());
  return undefined;
}

/**
 * The Duet project a Flutter app's Dart files make. Files other than .dart
 * ones are ignored (pubspec.yaml, assets).
 */
export function importFlutter(input: ImportFile[], options: ImportOptions = {}): FlutterImport {
  const conv = new Converter();
  conv.theme = new ThemeTokens(options.config);
  const files: SourceFile[] = [];
  const decls: ClassDecl[] = [];
  for (const { path, content } of input) {
    if (!path.endsWith(".dart")) continue;
    let tokens: Token[];
    const file: SourceFile = { path, source: content, tokens: [] };
    try {
      tokens = lex(content);
    } catch (error) {
      if (!(error instanceof DartSyntaxError)) throw error;
      conv.note(file, error.from, "refused", `Dart this importer can't read: ${error.message}`);
      continue;
    }
    file.tokens = tokens;
    files.push(file);
    try {
      decls.push(...new Parser(tokens).file(file));
    } catch (error) {
      if (!(error instanceof DartSyntaxError)) throw error;
      conv.note(file, error.from, "refused", `Dart this importer can't read: ${error.message}`);
    }
  }

  for (const decl of decls) if (decl.extendsName === "CustomPainter") conv.painters.set(decl.name, decl);
  const widgets = decls.filter((decl) => widgetKind(decl) === "stateless" || widgetKind(decl) === "stateful");
  const states = decls.filter((decl) => widgetKind(decl) === "state");
  const { paths, entry, fields: routeFields } = routes(files, conv);
  themes(files, conv);
  // Without routes: classes named …Page or …Screen are pages.
  if (!paths.size)
    for (const decl of widgets)
      if (/(Page|Screen)$/.test(decl.name)) paths.set(decl.name, /^Home(Page|Screen)$/.test(decl.name) || ![...paths.values()].includes("/") && widgets.filter((w) => /(Page|Screen)$/.test(w.name)).length === 1 ? "/" : `/${kebab(decl.name.replace(/(Page|Screen)$/, ""))}`);

  for (const decl of widgets) {
    const state = widgetKind(decl) === "stateful" ? states.find((s) => s.stateOf === decl.name) : undefined;
    const buildOwner = state ?? decl;
    const build = buildOwner.members.find((member) => member.kind === "method" && member.name === "build");
    const returned = build?.body && (Array.isArray(build.body) ? build.body.find((stmt): stmt is Extract<Stmt, { s: "return" }> => stmt.s === "return")?.e : build.body);
    const rootName = returned && unconst(returned).k === "call" ? calleeName((unconst(returned) as Extract<D, { k: "call" }>).callee) : undefined;
    const ctor0 = decl.members.find((member) => member.kind === "constructor");
    const fields = decl.members.filter((member) => member.kind === "field" && !member.isStatic);
    const optionable = fields.every((field) => optionOf(field, undefined, undefined, decl.file));
    let role: ClassInfo["role"] = /^(MaterialApp|CupertinoApp|WidgetsApp)(\.router)?$/.test(rootName ?? "") ? "app" : paths.has(decl.name) ? "page" : "component";
    if (role === "component" && !state && (decl.name.startsWith("_") || !optionable)) role = "inline";
    void ctor0;
    const duetName = decl.name.replace(/^_+/, "").replace(/^./, (c) => c.toUpperCase());
    const info: ClassInfo = { decl, state, role, duetName, options: [], routeFields: routeFields.get(decl.name) ?? new Map(), imports: [], types: new Map() };
    if (role === "page") {
      info.path = paths.get(decl.name)!;
      const base = kebab(decl.name.replace(/(Page|Screen)$/, "")) || kebab(decl.name);
      info.id = info.path === "/" ? "home" : base;
    }
    const ctor = decl.members.find((member) => member.kind === "constructor");
    for (const field of decl.members) {
      if (field.kind !== "field" || field.isStatic) continue;
      const param = ctor?.params.find((p) => p.field && p.name === field.name);
      if (role === "inline") continue;
      if (role === "page" && info.routeFields.has(field.name)) continue;
      if (role === "page") {
        conv.note(decl.file, field.from, "refused", `${decl.name}.${field.name}: a page takes no constructor arguments. Read what it needs from the route (GoRoute path '/x/:id').`);
        continue;
      }
      const option = optionOf(field, param?.init ?? field.init, conv, decl.file);
      if (option) info.options.push(option);
      if (option?.kind === "data") info.types.set(`options.${option.name}`, option.dataType + (option.list ? "[]" : ""));
    }
    conv.classes.set(decl.name, info);
  }

  const out: ImportFile[] = [];
  const pages = [...conv.classes.values()].filter((info) => info.role === "page");
  const usedIds = new Set<string>();
  for (const page of pages) {
    let id = page.id!;
    for (let n = 2; usedIds.has(id); n++) id = `${page.id}-${n}`;
    usedIds.add(id);
    page.id = id;
  }
  const components = [...conv.classes.values()].filter((info) => info.role === "component");
  const taken = new Set<string>();
  for (const component of components) {
    let name = component.duetName;
    for (let n = 2; taken.has(name); n++) name = `${component.duetName}${n}`;
    taken.add(name);
    component.duetName = name;
  }
  if (components.length > 20) conv.note(components[20].decl.file, components[20].decl.from, "refused", `A Duet project has at most 20 components; this app has ${components.length}. Inline the small ones.`);

  for (const page of pages) out.push({ path: `pages/${page.id}.duet`, content: conv.pageSource(page) });
  for (const component of components) out.push({ path: `components/${component.duetName}.duet`, content: conv.componentSource(component) });
  if (pages.length) {
    const entryId = pages.find((page) => page.decl.name === entry)?.id ?? pages.find((page) => page.path === "/")?.id ?? pages[0].id;
    const manifest = pages.map((page) => ({ id: page.id, name: words(page.decl.name.replace(/(Page|Screen)$/, "") || page.decl.name), path: page.path, ...(page.id === entryId ? { entry: true } : {}) }));
    out.unshift({ path: "pages.json", content: JSON.stringify(manifest, null, 2) + "\n" });
  } else if (widgets.length) conv.note(widgets[0].file, widgets[0].from, "refused", "No page found: give the app GoRoute(path:, builder:) routes, a MaterialApp home:, or name page classes …Page.");

  conv.notes.sort((a, b) => (a.path === b.path ? a.line - b.line || a.column - b.column : a.path < b.path ? -1 : 1));
  return { files: out, notes: conv.notes, ok: !conv.notes.some((note) => note.severity === "refused"), theme: conv.theme.result() };
}

/**
 * Data blocks put in after formatting (Studio's formatter doesn't know
 * menu<Menu>(…)): after the header and Options, before State.
 */
function withData(source: string, blocks: string[]): string {
  // A data option, product<Product>(…), as the formatter spaced it.
  source = source.replace(/^(\s+[a-z][A-Za-z0-9_]*) < ([A-Z][A-Za-z0-9]*(?:\[\])?) > \(/gm, "$1<$2>(");
  const data = blocks.filter(Boolean);
  if (!data.length) return source;
  const parts = source.trimEnd().split(/\n\n(?=[A-Za-z]+\()/);
  const at = parts.findIndex((part, i) => i > 0 && !part.startsWith("Options("));
  parts.splice(at < 0 ? parts.length : at, 0, ...data);
  return parts.join("\n\n") + "\n";
}

function tidy(source: string): string {
  try {
    return formatSource(source);
  } catch {
    return source;
  }
}

/** The notes as Claude reads them: one line each, refused first. */
export function formatImportNotes(notes: ImportNote[]): string {
  const order = (note: ImportNote) => (note.severity === "refused" ? 0 : 1);
  return [...notes]
    .sort((a, b) => order(a) - order(b))
    .map((note) => `${note.path}:${note.line}:${note.column}: ${note.severity}: ${note.message}`)
    .join("\n");
}
