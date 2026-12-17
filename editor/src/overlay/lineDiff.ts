// A line diff of two texts (longest common subsequence, after the lines
// both share at the start and the end), as rows for a side-by-side view or
// a unified one. Long unchanged runs fold, keeping a few lines around each change.

export interface DiffRow {
  kind: "same" | "removed" | "added" | "changed" | "fold";
  /** Before's line (number and text), if it has one in this row. */
  left?: { no: number; text: string };
  right?: { no: number; text: string };
  /** A fold: how many unchanged lines, and where they start (row index in the unfolded rows). */
  hidden?: number;
  start?: number;
}

type Op = { kind: "same" | "removed" | "added"; a?: number; b?: number };

const splitLines = (text: string) => (text === "" ? [] : text.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n"));

/** Past this many cells, the middle is shown as all removed then all added. */
const MAX_CELLS = 9_000_000;

function ops(a: string[], b: string[]): Op[] {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const out: Op[] = [];
  for (let i = 0; i < start; i++) out.push({ kind: "same", a: i, b: i });
  const n = endA - start;
  const m = endB - start;
  if (n * m > MAX_CELLS) {
    for (let i = 0; i < n; i++) out.push({ kind: "removed", a: start + i });
    for (let j = 0; j < m; j++) out.push({ kind: "added", b: start + j });
  } else if (n || m) {
    // lcs[i][j]: the common subsequence's length of a[start+i..] and b[start+j..].
    const width = m + 1;
    const lcs = new Uint32Array((n + 1) * width);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        lcs[i * width + j] = a[start + i] === b[start + j] ? lcs[(i + 1) * width + j + 1] + 1 : Math.max(lcs[(i + 1) * width + j], lcs[i * width + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && a[start + i] === b[start + j]) {
        out.push({ kind: "same", a: start + i++, b: start + j++ });
      } else if (j < m && (i === n || lcs[i * width + j + 1] >= lcs[(i + 1) * width + j])) {
        out.push({ kind: "added", b: start + j++ });
      } else {
        out.push({ kind: "removed", a: start + i++ });
      }
    }
  }
  for (let i = endA, j = endB; i < a.length; i++, j++) out.push({ kind: "same", a: i, b: j });
  return out;
}

/** Rows side by side: a run of removed lines beside the added lines after it, paired as changed. */
export function splitRows(before: string, after: string): DiffRow[] {
  const a = splitLines(before);
  const b = splitLines(after);
  const rows: DiffRow[] = [];
  const list = ops(a, b);
  for (let k = 0; k < list.length; ) {
    const op = list[k];
    if (op.kind === "same") {
      rows.push({ kind: "same", left: { no: op.a! + 1, text: a[op.a!] }, right: { no: op.b! + 1, text: b[op.b!] } });
      k++;
      continue;
    }
    const removed: number[] = [];
    const added: number[] = [];
    while (k < list.length && list[k].kind !== "same") {
      if (list[k].kind === "removed") removed.push(list[k].a!);
      else added.push(list[k].b!);
      k++;
    }
    for (let r = 0; r < Math.max(removed.length, added.length); r++) {
      const left = r < removed.length ? { no: removed[r] + 1, text: a[removed[r]] } : undefined;
      const right = r < added.length ? { no: added[r] + 1, text: b[added[r]] } : undefined;
      rows.push({ kind: left && right ? "changed" : left ? "removed" : "added", left, right });
    }
  }
  return rows;
}

/** Rows one under another: each change as its removed lines, then its added ones. */
export function unifiedRows(before: string, after: string): DiffRow[] {
  // Keep each change's added lines after its removed ones.
  const rows = splitRows(before, after);
  const result: DiffRow[] = [];
  for (let k = 0; k < rows.length; ) {
    if (rows[k].kind === "same") {
      result.push(rows[k++]);
      continue;
    }
    const block: DiffRow[] = [];
    while (k < rows.length && rows[k].kind !== "same") block.push(rows[k++]);
    for (const row of block) if (row.left) result.push({ kind: "removed", left: row.left });
    for (const row of block) if (row.right) result.push({ kind: "added", right: row.right });
  }
  return result;
}

/** Unchanged runs longer than context on each side of a change, folded (open: the folds' starts left unfolded). */
export function fold(rows: DiffRow[], open: ReadonlySet<number>, context = 3): DiffRow[] {
  const out: DiffRow[] = [];
  for (let k = 0; k < rows.length; ) {
    if (rows[k].kind !== "same") {
      out.push(rows[k++]);
      continue;
    }
    let end = k;
    while (end < rows.length && rows[end].kind === "same") end++;
    const keepStart = k === 0 ? 0 : context;
    const keepEnd = end === rows.length ? 0 : context;
    const hidden = end - k - keepStart - keepEnd;
    if (hidden > 2 && !open.has(k)) {
      for (let i = k; i < k + keepStart; i++) out.push(rows[i]);
      out.push({ kind: "fold", hidden, start: k });
      for (let i = end - keepEnd; i < end; i++) out.push(rows[i]);
    } else {
      for (let i = k; i < end; i++) out.push(rows[i]);
    }
    k = end;
  }
  return out;
}

/** How many lines were added and removed. */
export function counts(rows: DiffRow[]): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const row of rows) {
    if (row.kind === "added" || row.kind === "changed") added++;
    if (row.kind === "removed" || row.kind === "changed") removed++;
  }
  return { added, removed };
}
