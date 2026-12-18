import { formatJsonPointer } from '@daoyuan/schema/json-pointer';
import { digestSha256HexSync } from '@daoyuan/crypto/sha256';

import type { WorkshopEntryPatchDeclarationRef } from './contracts';

export const WORKSHOP_TEXT_PATH = Object.freeze(['worldbook', 'content'] as const);
export const TEXT_POINTER = formatJsonPointer(WORKSHOP_TEXT_PATH);

export function workshopTextHash(body: string, hashes?: Map<string, string>): string {
  const known = hashes?.get(body);
  if (known) return known;
  const hash = 'sha256:' + digestSha256HexSync(new TextEncoder().encode(body));
  hashes?.set(body, hash);
  return hash;
}

/** Offsets in the exact original, derived only after checking its lines. */
export type TextEdit = Readonly<{ start: number; end: number; line: number; insert: string }>;

const HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(?: .*)?\r?$/u;
const NO_NEWLINE = '\\ No newline at end of file';

/**
 * Read hunk-only Unified Diff at its declared coordinates. A general patch
 * applier may search for matching context elsewhere, even at zero fuzz.
 * Keep line endings on the payload and discard context only after matching it.
 */
export function readTextEdits(body: string, diff: string): TextEdit[] | null {
  const lines = diff.split('\n');
  if (lines.at(-1) === '') lines.pop();
  const edits: TextEdit[] = [];
  let offset = 0;
  let oldLine = 0;
  let delta = 0;
  let newEof = false;
  for (let i = 0; i < lines.length;) {
    const header = HEADER.exec(lines[i++]!);
    if (!header || newEof) return null;
    const oldCount = Number(header[2] ?? 1);
    const newCount = Number(header[4] ?? 1);
    // A zero-length range names the line before the insertion or deletion.
    const start = Number(header[1]) - (oldCount ? 1 : 0);
    const next = Number(header[3]) - (newCount ? 1 : 0);
    if (start < oldLine || next !== start + delta) return null;
    while (oldLine < start) {
      const lf = body.indexOf('\n', offset);
      if (lf < 0) return null;
      offset = lf + 1;
      oldLine++;
    }
    const before = edits.at(-1);
    let outputLines = 0;
    let changeStart = offset;
    let changeLine = oldLine;
    const replacements: string[] = [];
    const flush = () => {
      if (!replacements.length && offset === changeStart) return;
      // Two adjacent replacements can share just one changed line with
      // another provider. Compare paired lines individually in that case.
      if (oldLine - changeLine === replacements.length) {
        for (const insert of replacements) {
          const lf = body.indexOf('\n', changeStart);
          const end = lf < 0 ? body.length : lf + 1;
          if (body.slice(changeStart, end) !== insert) {
            edits.push({ start: changeStart, end, line: changeLine + 1, insert });
          }
          changeStart = end;
          changeLine++;
        }
      } else {
        const insert = replacements.join('');
        const removed = body.slice(changeStart, offset);
        if (!removed && before?.start === offset && before.end === offset) {
          // Consecutive hunks at one boundary form a single author's insertion.
          edits[edits.length - 1] = { ...before, insert: before.insert + insert };
        } else if (offset === body.length && removed && !removed.endsWith('\n')
          && (insert.startsWith(removed + '\n') || insert.startsWith(removed + '\r\n'))) {
          // Appending to an unterminated line replaces it with itself and a suffix.
          edits.push({ start: offset, end: offset, line: oldLine + 1, insert: insert.slice(removed.length) });
        } else {
          edits.push({ start: changeStart, end: offset, line: changeLine + 1, insert });
        }
      }
      replacements.length = 0;
    };
    while (i < lines.length && !lines[i]!.startsWith('@@')) {
      const raw = lines[i++]!;
      const op = raw[0];
      if (op !== ' ' && op !== '-' && op !== '+') return null;
      const unterminated = lines[i] === NO_NEWLINE;
      if (unterminated) i++;
      const value = raw.slice(1) + (unterminated ? '' : '\n');
      if (op === ' ') flush();
      if (op !== '+') {
        if (!value || !body.startsWith(value, offset)) return null;
        offset += value.length;
        oldLine++;
        if (unterminated && offset !== body.length) return null;
      }
      if (op !== '-') {
        if (newEof || !value) return null;
        outputLines++;
        newEof = unterminated;
      }
      if (op === '+') replacements.push(value);
      if (op === ' ') {
        changeStart = offset;
        changeLine = oldLine;
      }
    }
    flush();
    if (oldLine !== start + oldCount || outputLines !== newCount || edits.at(-1) === before) return null;
    delta += newCount - oldCount;
  }
  return edits.length && (!newEof || offset === body.length) ? edits : null;
}

export function applyTextEdits(body: string, edits: readonly TextEdit[]): string {
  let cursor = 0;
  let result = '';
  for (const edit of edits) {
    result += body.slice(cursor, edit.start) + edit.insert;
    cursor = edit.end;
  }
  return result + body.slice(cursor);
}

/** Stable sorting keeps declaration order for insertions at the same boundary. */
export function mergeTextEdits(
  body: string,
  providers: readonly { declaration: WorkshopEntryPatchDeclarationRef; textEdits: readonly TextEdit[] }[],
) {
  const ordered = providers.flatMap(({ textEdits, declaration }) => textEdits.map(edit => ({ edit, declaration })))
    .sort((a, b) => a.edit.start - b.edit.start || a.edit.end - b.edit.end);
  const merged: TextEdit[] = [];
  const suffixes = new Set<string>();
  let previous: typeof ordered[number] | undefined;
  for (const item of ordered) {
    const { edit } = item;
    if (edit.start === body.length) {
      if (suffixes.has(edit.insert)) continue;
      suffixes.add(edit.insert);
    } else if (previous) {
      const last = previous.edit;
      const sameRange = last.start === edit.start && last.end === edit.end;
      if (sameRange && last.insert === edit.insert) continue;
      // Overlapping deletions agree on their shared lines. Keep the union
      // as a range so an insertion inside either deletion still conflicts.
      if (!last.insert && !edit.insert && edit.start < last.end) {
        if (edit.end > last.end) {
          merged[merged.length - 1] = { ...merged.at(-1)!, end: edit.end };
          previous = item;
        }
        continue;
      }
      if (sameRange || edit.start < last.end) {
        return { line: edit.line, contributors: [previous.declaration, item.declaration] };
      }
    }
    merged.push(edit);
    previous = item;
  }
  return applyTextEdits(body, merged);
}
