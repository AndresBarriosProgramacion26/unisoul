export interface SkillDiffLine {
  kind: 'context' | 'add' | 'remove';
  text: string;
  /** Line number in the file this row comes from. */
  line: number;
}

export interface SkillDiffHunk {
  old_start: number;
  new_start: number;
  lines: SkillDiffLine[];
}

export interface SkillTextDiff {
  added: number;
  removed: number;
  hunks: SkillDiffHunk[];
}

/** Unified line diff. Unchanged stretches collapse, with two context lines by default. */
export function skillTextDiff(before: string, after: string, context = 2): SkillTextDiff {
  const oldLines = before.split('\n');
  const newLines = after.split('\n');
  const ops = editScript(oldLines, newLines);
  let added = 0;
  let removed = 0;
  for (const op of ops) {
    if (op.kind === 'add') {
      added += 1;
    } else if (op.kind === 'remove') {
      removed += 1;
    }
  }
  return { added, removed, hunks: collapseHunks(ops, context) };
}

interface Op {
  kind: SkillDiffLine['kind'];
  text: string;
  oldLine: number | null;
  newLine: number | null;
}

function editScript(before: string[], after: string[]): Op[] {
  const rows = before.length;
  const cols = after.length;
  const score: number[][] = Array.from({ length: rows + 1 }, () => Array<number>(cols + 1).fill(0));
  const at = (gridRow: number, gridCol: number) => score[gridRow]?.[gridCol] ?? 0;
  for (let row = rows - 1; row >= 0; row -= 1) {
    for (let col = cols - 1; col >= 0; col -= 1) {
      const cell = score[row];
      if (!cell) {
        continue;
      }
      cell[col] =
        before[row] === after[col]
          ? at(row + 1, col + 1) + 1
          : Math.max(at(row + 1, col), at(row, col + 1));
    }
  }
  const ops: Op[] = [];
  let row = 0;
  let col = 0;
  while (row < rows && col < cols) {
    if (before[row] === after[col]) {
      ops.push({ kind: 'context', text: before[row] ?? '', oldLine: row + 1, newLine: col + 1 });
      row += 1;
      col += 1;
    } else if (at(row + 1, col) >= at(row, col + 1)) {
      ops.push({ kind: 'remove', text: before[row] ?? '', oldLine: row + 1, newLine: null });
      row += 1;
    } else {
      ops.push({ kind: 'add', text: after[col] ?? '', oldLine: null, newLine: col + 1 });
      col += 1;
    }
  }
  while (row < rows) {
    ops.push({ kind: 'remove', text: before[row] ?? '', oldLine: row + 1, newLine: null });
    row += 1;
  }
  while (col < cols) {
    ops.push({ kind: 'add', text: after[col] ?? '', oldLine: null, newLine: col + 1 });
    col += 1;
  }
  return ops;
}

function collapseHunks(ops: Op[], context: number): SkillDiffHunk[] {
  const changed = ops.flatMap((op, index) => (op.kind === 'context' ? [] : [index]));
  if (changed.length === 0) {
    return [];
  }
  const ranges: Array<[number, number]> = [];
  for (const index of changed) {
    const start = Math.max(0, index - context);
    const end = Math.min(ops.length - 1, index + context);
    const last = ranges[ranges.length - 1];
    if (last && start <= last[1] + 1) {
      last[1] = Math.max(last[1], end);
    } else {
      ranges.push([start, end]);
    }
  }
  return ranges.map(([start, end]) => {
    const slice = ops.slice(start, end + 1);
    const oldStart = slice.find((line) => line.oldLine != null)?.oldLine ?? 1;
    const newStart = slice.find((line) => line.newLine != null)?.newLine ?? 1;
    return {
      old_start: oldStart,
      new_start: newStart,
      lines: slice.map((line) => ({
        kind: line.kind,
        text: line.text,
        line: (line.kind === 'remove' ? line.oldLine : line.newLine) ?? line.oldLine ?? 1,
      })),
    };
  });
}
