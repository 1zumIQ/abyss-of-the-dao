import { formatJsonPointer, readJsonPath } from '@daoyuan/schema/json-pointer';
import { digestSha256HexSync } from '@daoyuan/crypto/sha256';

import type { WorkshopEntryPatchDeclarationRef, WorkshopEntryPatchJson, WorkshopTextPatch } from './contracts';

export const WORKSHOP_TEXT_PATH = Object.freeze(['worldbook', 'content'] as const);
export const TEXT_POINTER = formatJsonPointer(WORKSHOP_TEXT_PATH);

export function workshopTextBody(original: WorkshopEntryPatchJson) {
  const body = readJsonPath(original, WORKSHOP_TEXT_PATH);
  return typeof body === 'string' ? body : undefined;
}

export function workshopTextHash(body: string, hashes?: Map<string, string>): string {
  const known = hashes?.get(body);
  if (known) return known;
  const hash = 'sha256:' + digestSha256HexSync(new TextEncoder().encode(body));
  hashes?.set(body, hash);
  return hash;
}

export function matchesWorkshopTextBase(body: string, patch: WorkshopTextPatch, hashes?: Map<string, string>) {
  return workshopTextHash(body, hashes) === patch.baseHash;
}

/** Preload history only when another version could supply the signed body. */
export function workshopTextBaseVersion(
  original: WorkshopEntryPatchJson, ownerVersion: string | undefined,
  patch: WorkshopTextPatch, hashes: Map<string, string>,
) {
  if (patch.baseVersion === ownerVersion) return;
  const body = workshopTextBody(original);
  if (body !== undefined && !matchesWorkshopTextBase(body, patch, hashes)) return patch.baseVersion;
}

/** Offsets in the exact original, derived only after checking its lines. */
export type TextEdit = Readonly<{ start: number; end: number; line: number; insert: string; separator?: string }>;

// An append carries its connecting newline separately from intentional blank lines.
export function suffixSeparator(body: string) {
  return body.endsWith('\r\n') ? '\r\n' : '\n';
}

export function beforeSuffix(prefix: string, separator: string) {
  return prefix && !prefix.endsWith('\n') ? prefix + separator : prefix;
}

export function appendTextEdit(edits: TextEdit[], edit: TextEdit) {
  const last = edits.at(-1);
  // One author can insert at one boundary in several hunks or across a
  // range deleted upstream. Keep the complete insertion in author order.
  if (edit.start === edit.end && last?.start === edit.start && last.end === edit.end) {
    edits[edits.length - 1] = { ...last, insert: last.insert + edit.insert };
  } else {
    edits.push(edit);
  }
}

/** Authored hunks and owner changes use the same line and EOF semantics. */
export function appendTextChange(
  edits: TextEdit[], body: string, start: number, end: number,
  line: number, removedLines: number, replacements: readonly string[],
) {
  if (removedLines === replacements.length) {
    // Adjacent replacements may share only one changed line with another edit.
    for (const insert of replacements) {
      const lf = body.indexOf('\n', start);
      const next = lf < 0 ? body.length : lf + 1;
      if (body.slice(start, next) !== insert) edits.push({ start, end: next, line, insert });
      start = next;
      line++;
    }
    return;
  }
  const insert = replacements.join('');
  const removed = body.slice(start, end);
  // Appending to an unterminated line replaces it with itself and a suffix.
  if (end === body.length && removed && !removed.endsWith('\n')
    && (insert.startsWith(removed + '\n') || insert.startsWith(removed + '\r\n'))) {
    const separator = insert[removed.length] === '\r' ? '\r\n' : '\n';
    appendTextEdit(edits, { start: end, end, line: line + removedLines, separator,
      insert: insert.slice(removed.length + separator.length) });
  } else if (start === body.length) {
    appendTextEdit(edits, { start, end, line, insert, separator: suffixSeparator(body) });
  } else {
    appendTextEdit(edits, { start, end, line, insert });
  }
}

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
      appendTextChange(edits, body, changeStart, offset, changeLine + 1, oldLine - changeLine, replacements);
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
    result += body.slice(cursor, edit.start);
    if (edit.separator) result = beforeSuffix(result, edit.separator);
    result += edit.insert;
    cursor = edit.end;
  }
  return result + body.slice(cursor);
}

// Only a one-line replacement can separate final text from its terminator.
function combineFinalLine(original: string, left: string, right: string) {
  if (!left || !right) return;
  const line = /^([^\r\n]*)(\r?\n)?$/u;
  const base = line.exec(original);
  const a = line.exec(left);
  const b = line.exec(right);
  if (!base || !a || !b) return;
  const [ending, text] = a[1] === base[1] ? [a, b] : [b, a];
  if (ending[1] === base[1] && text[2] === base[2]) {
    return { insert: text[1]! + (ending[2] ?? '') };
  }
}

export function textEditRelation(left: TextEdit, right: TextEdit, body: string) {
  if (left.start === right.start && left.end === right.end) {
    if (left.insert === right.insert) return 'equal';
    if (left.start === body.length) return 'append';
    if (left.end === body.length) {
      return combineFinalLine(body.slice(left.start), left.insert, right.insert) ?? 'conflict';
    }
    return 'conflict';
  }
  if (left.end <= right.start) return 'before';
  if (right.end <= left.start) return 'after';
  return !left.insert && !right.insert ? 'delete' : 'conflict';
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
  let complementary: typeof previous;
  for (const item of ordered) {
    const { edit } = item;
    if (edit.start === body.length) {
      if (suffixes.has(edit.insert)) continue;
      suffixes.add(edit.insert);
    } else if (previous) {
      const last = previous.edit;
      const relation = textEditRelation(last, edit, body);
      if (typeof relation === 'object') {
        // A third edit of the same part must agree with its first provider.
        if (complementary) {
          if (complementary.edit.insert === edit.insert) continue;
          return { line: edit.line, contributors: [complementary.declaration, item.declaration] };
        }
        merged[merged.length - 1] = { ...last, ...relation };
        complementary = item;
        continue;
      }
      if (relation === 'equal') continue;
      // Overlapping deletions agree on their shared lines. Keep the union
      // as a range so an insertion inside either deletion still conflicts.
      if (relation === 'delete') {
        if (edit.end > last.end) {
          merged[merged.length - 1] = { ...merged.at(-1)!, end: edit.end };
          previous = item;
        }
        continue;
      }
      if (relation === 'conflict') {
        return { line: edit.line, contributors: [previous.declaration, item.declaration] };
      }
    }
    merged.push(edit);
    previous = item;
  }
  return applyTextEdits(body, merged);
}
