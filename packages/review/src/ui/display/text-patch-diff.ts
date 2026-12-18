import {
  applyTextEdits,
  readTextEdits,
  workshopTextBody,
  type WorkshopEntryPatchJson,
} from '@daoyuan/domain/entry-patch';
import {
  diffTextLines,
  lineDiffRows,
  markedParts,
  type LineDiffLine,
  type LineDiffRow,
} from '@daoyuan/ui/line-diff/model';

/** A body edit as Review draws it: its line diff rows and how many lines it adds and removes. */
export type ReviewLineDiff = Readonly<{
  rows: readonly LineDiffRow[];
  added: number;
  removed: number;
}>;

function counted(lines: readonly LineDiffLine[], rows: readonly LineDiffRow[]): ReviewLineDiff {
  return {
    rows,
    added: lines.filter((line) => line.kind === 'ins').length,
    removed: lines.filter((line) => line.kind === 'del').length,
  };
}

/** Two whole texts as a line diff; unchanged runs beyond one line of context collapse. */
export function reviewLineDiff(before: string, after: string): ReviewLineDiff {
  const { lines } = diffTextLines(before, after);
  return counted(lines, lineDiffRows(lines));
}

const HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/u;

/**
 * A signed Unified Diff drawn as its author wrote it, without an original to
 * apply it to: each hunk's context, removed and added lines at their declared
 * coordinates, and the unchanged lines between hunks as gaps.
 */
export function writtenTextPatchDiff(diff: string): ReviewLineDiff {
  const lines: LineDiffLine[] = [];
  const rows: LineDiffRow[] = [];
  let oldEnd = 0;
  let newLine = 0;
  let blocks = 0;
  let removed: string[] = [];
  let added: string[] = [];
  const push = (line: LineDiffLine) => {
    lines.push(line);
    rows.push({ kind: 'line', line });
  };
  const flush = () => {
    if (removed.length === 0 && added.length === 0) return;
    const block = blocks;
    blocks += 1;
    removed.forEach((text, k) => {
      const pair = added[k];
      push({ kind: 'del', number: null, parts: pair === undefined ? [{ text, marked: false }] : markedParts(text, pair, 'del'), block, first: k === 0 });
    });
    added.forEach((text, k) => {
      const pair = removed[k];
      newLine += 1;
      push({
        kind: 'ins',
        number: newLine,
        parts: pair === undefined ? [{ text, marked: false }] : markedParts(text, pair, 'ins'),
        block,
        first: removed.length === 0 && k === 0,
      });
    });
    removed = [];
    added = [];
  };
  let inHunk = false;
  for (const raw of diff.split('\n')) {
    const header = HEADER.exec(raw);
    if (header) {
      flush();
      inHunk = true;
      const oldCount = Number(header[2] ?? 1);
      const newCount = Number(header[4] ?? 1);
      // A zero-length range names the line before the insertion or deletion.
      const oldFirst = Number(header[1]) + (oldCount ? 0 : 1);
      if (oldFirst - 1 > oldEnd) rows.push({ kind: 'gap', count: oldFirst - 1 - oldEnd });
      oldEnd = oldFirst - 1 + oldCount;
      newLine = Number(header[3]) - (newCount ? 1 : 0);
      continue;
    }
    if (!inHunk) continue;
    const text = raw.slice(1).replace(/\r$/u, '');
    if (raw[0] === '-') removed.push(text);
    else if (raw[0] === '+') added.push(text);
    else if (raw[0] === ' ') {
      flush();
      newLine += 1;
      push({ kind: 'same', number: newLine, parts: [{ text, marked: false }], block: null, first: false });
    }
  }
  flush();
  return counted(lines, rows);
}

/**
 * A signed text patch's body edit. Applied to `original` when that is the
 * body it was made against, so the diff reads in the whole body; otherwise,
 * or when it does not apply there, drawn as written.
 */
export function reviewTextPatchDiff(
  diff: string,
  original?: unknown,
): ReviewLineDiff & Readonly<{ applied: boolean }> {
  const body = original === undefined ? undefined : workshopTextBody(original as WorkshopEntryPatchJson);
  const edits = body === undefined ? null : readTextEdits(body, diff);
  if (body !== undefined && edits) return { ...reviewLineDiff(body, applyTextEdits(body, edits)), applied: true };
  return { ...writtenTextPatchDiff(diff), applied: false };
}
