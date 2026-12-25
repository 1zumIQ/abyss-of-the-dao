import { diffArrays, diffChars } from 'diff';

/** A run of a line's text; `marked` runs are the characters this side changed. */
export type LineDiffPart = Readonly<{ text: string; marked: boolean }>;

/**
 * One line of a line diff. `number` is the line's number in the new text; a
 * removed line has none. `block` names the change block a changed line belongs
 * to, and `first` marks the block's first line.
 */
export type LineDiffLine = Readonly<{
  kind: 'same' | 'del' | 'ins';
  number: number | null;
  parts: readonly LineDiffPart[];
  block: number | null;
  first: boolean;
}>;

/**
 * A run of changed lines: the lines removed from the old text, then the lines
 * added in their place. `at` is the 0-based index of the first added line in
 * the new text (where the removed lines were, for a pure removal).
 */
export type LineDiffBlock = Readonly<{
  index: number;
  at: number;
  removed: readonly string[];
  added: readonly string[];
}>;

export type LineDiff = Readonly<{ lines: readonly LineDiffLine[]; blocks: readonly LineDiffBlock[] }>;

/** A row the line diff draws: a line, a collapsed run of unchanged lines, or a head naming a block's source. */
export type LineDiffRow =
  | Readonly<{ kind: 'line'; line: LineDiffLine }>
  | Readonly<{ kind: 'gap'; count: number }>
  | Readonly<{ kind: 'head'; title: string; detail?: string }>;

/** Longer paired lines are tinted whole instead of character-diffed. */
const MAX_MARKED_EDIT = 400;

function splitLines(text: string): string[] {
  return text.split('\n');
}

/**
 * The changed characters of a paired line. Unchanged runs of one character
 * between two changes fold into the change, so the marks read as words.
 */
export function markedParts(text: string, other: string, side: 'del' | 'ins'): LineDiffPart[] {
  const changes = diffChars(side === 'del' ? text : other, side === 'del' ? other : text, { maxEditLength: MAX_MARKED_EDIT });
  if (!changes) return [{ text, marked: false }];
  const runs: { text: string; marked: boolean }[] = [];
  for (const change of changes) {
    if (side === 'del' ? change.added : change.removed) continue;
    runs.push({ text: change.value, marked: change.added || change.removed });
  }
  for (let index = 1; index < runs.length - 1; index += 1) {
    const run = runs[index]!;
    if (!run.marked && Array.from(run.text).length < 2 && runs[index - 1]!.marked && runs[index + 1]!.marked) run.marked = true;
  }
  const parts: { text: string; marked: boolean }[] = [];
  for (const run of runs) {
    const last = parts.at(-1);
    if (last && last.marked === run.marked) last.text += run.text;
    else parts.push({ ...run });
  }
  return parts.length > 0 ? parts : [{ text, marked: false }];
}

/** The changed runs of two texts, without the character marks of their lines. */
export function diffTextBlocks(before: string, after: string): LineDiffBlock[] {
  const blocks: LineDiffBlock[] = [];
  let newLine = 0;
  let removed: string[] = [];
  let added: string[] = [];
  const close = () => {
    if (removed.length === 0 && added.length === 0) return;
    blocks.push({ index: blocks.length, at: newLine - added.length, removed, added });
    removed = [];
    added = [];
  };
  for (const change of diffArrays(splitLines(before), splitLines(after))) {
    if (change.removed) {
      removed.push(...change.value);
      continue;
    }
    if (change.added) added.push(...change.value);
    else close();
    newLine += change.value.length;
  }
  close();
  return blocks;
}

/** The line diff of two texts, with the changed lines grouped into blocks. */
export function diffTextLines(before: string, after: string): LineDiff {
  const blocks = diffTextBlocks(before, after);
  const newLines = splitLines(after);
  const lines: LineDiffLine[] = [];
  let next = 0;
  const pushSame = (end: number) => {
    for (; next < end; next += 1) {
      lines.push({ kind: 'same', number: next + 1, parts: [{ text: newLines[next]!, marked: false }], block: null, first: false });
    }
  };
  for (const { index, at, removed, added } of blocks) {
    pushSame(at);
    removed.forEach((text, k) => {
      const pair = added[k];
      lines.push({ kind: 'del', number: null, parts: pair === undefined ? [{ text, marked: false }] : markedParts(text, pair, 'del'), block: index, first: k === 0 });
    });
    added.forEach((text, k) => {
      const pair = removed[k];
      lines.push({
        kind: 'ins',
        number: at + k + 1,
        parts: pair === undefined ? [{ text, marked: false }] : markedParts(text, pair, 'ins'),
        block: index,
        first: removed.length === 0 && k === 0,
      });
    });
    next = at + added.length;
  }
  pushSame(newLines.length);
  return { lines, blocks };
}

/** The new text with one block put back as the old text had it. */
export function revertLineBlock(after: string, block: LineDiffBlock): string {
  const lines = splitLines(after);
  lines.splice(block.at, block.added.length, ...block.removed);
  return lines.join('\n');
}

/** Rows for the line diff: unchanged runs further than `context` lines from a change collapse to one gap row. */
export function lineDiffRows(lines: readonly LineDiffLine[], context = 1): LineDiffRow[] {
  const changed = lines.map((line) => line.kind !== 'same');
  const near = lines.map((_, index) => changed.slice(Math.max(0, index - context), index + context + 1).some(Boolean));
  const rows: LineDiffRow[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    if (near[index]) {
      rows.push({ kind: 'line', line: lines[index]! });
      continue;
    }
    let count = 0;
    while (index + count < lines.length && !near[index + count]) count += 1;
    rows.push({ kind: 'gap', count });
    index += count - 1;
  }
  return rows;
}
