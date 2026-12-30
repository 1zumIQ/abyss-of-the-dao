import {
  inspectWorkshopTextPatch,
  readTextHunks,
  type WorkshopTextPatch,
  type WorkshopEntryPatchJson,
} from '@daoyuan/domain/entry-patch';
import {
  diffTextLines,
  lineDiffRows,
  markedParts,
  type LineDiffLine,
  type LineDiffRow,
} from '@daoyuan/ui/line-diff/model';

/** A text edit as line diff rows, with how many lines it adds and removes. */
export type TextDiff = Readonly<{
  rows: readonly LineDiffRow[];
  added: number;
  removed: number;
}>;

function counted(lines: readonly LineDiffLine[], rows: readonly LineDiffRow[]): TextDiff {
  return {
    rows,
    added: lines.filter((line) => line.kind === 'ins').length,
    removed: lines.filter((line) => line.kind === 'del').length,
  };
}

/** A text that exists on one side only: every line added, or every line removed. */
function wholeText(text: string, kind: 'ins' | 'del'): readonly LineDiffLine[] {
  return text.split('\n').map((line, index) => ({
    kind,
    number: kind === 'ins' ? index + 1 : null,
    parts: [{ text: line, marked: false }],
    block: 0,
    first: index === 0,
  }));
}

/** Two whole texts as a line diff, null where there is none; unchanged runs beyond one line of context collapse. */
export function textDiff(before: string | null, after: string | null): TextDiff {
  const lines = before !== null && after !== null ? diffTextLines(before, after).lines
    : after !== null ? wholeText(after, 'ins')
      : before !== null ? wholeText(before, 'del') : [];
  return counted(lines, lineDiffRows(lines));
}

/**
 * A signed Unified Diff drawn as its author wrote it, without an original to
 * apply it to: each hunk's context, removed and added lines at their declared
 * coordinates, and the unchanged lines between hunks as gaps.
 */
export function writtenTextPatchDiff(diff: string): TextDiff {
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

  for (const { start, next, lines: payload } of readTextHunks(diff) ?? []) {
    flush();
    if (start > oldEnd) rows.push({ kind: 'gap', count: start - oldEnd });
    oldEnd = start;
    newLine = next;
    for (const { op, value } of payload) {
      const text = value.replace(/\r?\n?$/u, '');
      if (op !== '+') oldEnd++;
      if (op === '-') removed.push(text);
      else if (op === '+') added.push(text);
      else {
        flush();
        newLine++;
        push({ kind: 'same', number: newLine, parts: [{ text, marked: false }], block: null, first: false });
      }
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
export function textPatchDiff(
  patch: WorkshopTextPatch,
  source?: { original: WorkshopEntryPatchJson; ownerVersion: string },
) {
  const result = inspectWorkshopTextPatch(patch, source);
  return result.status === 'applied'
    ? { ...textDiff(result.body, result.edited), status: result.status }
    : { ...writtenTextPatchDiff(patch.diff), status: result.status };
}
