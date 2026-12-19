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

export function matchesWorkshopTextBase(body: string, patch: WorkshopTextPatch, hashes?: Map<string, string>, authoringVersion?: string) {
  return (authoringVersion === undefined || patch.baseVersion === authoringVersion)
    && workshopTextHash(body, hashes) === patch.baseHash;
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

function unterminatedAppend(tail: string, replacement: string, end: number, line: number): TextEdit | undefined {
  if (!tail || tail.endsWith('\n')) return;
  const separator = replacement.startsWith(tail + '\r\n') ? '\r\n' : '\n';
  if (!replacement.startsWith(tail + separator)) return;
  return { start: end, end, line, separator, insert: replacement.slice(tail.length + separator.length) };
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
  const append = end === body.length && unterminatedAppend(body.slice(start, end), insert, end, line + removedLines);
  appendTextEdit(edits, append || {
    start, end, line, insert, ...(start === body.length && { separator: suffixSeparator(body) }),
  });
}

/**
 * Diff algorithms can insert a copy before the last unterminated line
 * instead of appending after it. Only the final edit can leave that line
 * intact. Give equivalent suffixes the same coordinates and separator.
 */
export function normalizeFinalAppend(body: string, edits: TextEdit[]) {
  const last = edits.at(-1);
  if (!last || last.start !== last.end || last.start === body.length || body.endsWith('\n')
    || last.start !== body.lastIndexOf('\n') + 1) return;
  const tail = body.slice(last.start);
  const append = unterminatedAppend(tail, last.insert + tail, body.length, last.line + 1);
  if (append) edits[edits.length - 1] = append;
}

const HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(?: .*)?\r?$/u;
const NO_NEWLINE = '\\ No newline at end of file';

type TextHunk = {
  start: number;
  next: number;
  lines: { op: ' ' | '-' | '+'; value: string }[];
};

/** Decode the signed coordinates once, including when Review has no original. */
export function readTextHunks(diff: string): TextHunk[] | null {
  const lines = diff.split('\n');
  if (lines.at(-1) === '') lines.pop();
  const hunks: TextHunk[] = [];
  let oldLine = 0;
  let delta = 0;
  let oldEof = false;
  let newEof = false;
  for (let i = 0; i < lines.length;) {
    const header = HEADER.exec(lines[i++]!);
    if (!header || newEof) return null;
    const oldCount = Number(header[2] ?? 1);
    const newCount = Number(header[4] ?? 1);
    // A zero-length range names the line before the insertion or deletion.
    const start = Number(header[1]) - (oldCount ? 1 : 0);
    const next = Number(header[3]) - (newCount ? 1 : 0);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(next) || start < oldLine || next !== start + delta) return null;
    if (oldEof && start !== oldLine) return null;
    const hunk: TextHunk = { start, next, lines: [] };
    oldLine = start;
    let outputLines = 0;
    while (i < lines.length && !lines[i]!.startsWith('@@')) {
      const raw = lines[i++]!;
      const op = raw[0];
      if (op !== ' ' && op !== '-' && op !== '+') return null;
      const unterminated = lines[i] === NO_NEWLINE;
      if (unterminated) i++;
      const value = raw.slice(1) + (unterminated ? '' : '\n');
      if (!value) return null;
      if (op !== '+') {
        if (oldEof) return null;
        oldLine++;
        oldEof = unterminated;
      }
      if (op !== '-') {
        if (newEof) return null;
        outputLines++;
        newEof = unterminated;
      }
      hunk.lines.push({ op, value });
    }
    if (oldLine - start !== oldCount || outputLines !== newCount || !hunk.lines.some(line => line.op !== ' ')) return null;
    delta += newCount - oldCount;
    hunks.push(hunk);
  }
  return hunks.length ? hunks : null;
}

export function readTextEdits(body: string, diff: string): TextEdit[] | null {
  const hunks = readTextHunks(diff);
  if (!hunks) return null;
  const edits: TextEdit[] = [];
  let offset = 0;
  let oldLine = 0;
  let newEof = false;
  for (const { start, lines } of hunks) {
    while (oldLine < start) {
      const lf = body.indexOf('\n', offset);
      if (lf < 0) return null;
      offset = lf + 1;
      oldLine++;
    }
    const before = edits.at(-1);
    let changeStart = offset;
    let changeLine = oldLine;
    const replacements: string[] = [];
    const flush = () => {
      if (!replacements.length && offset === changeStart) return;
      appendTextChange(edits, body, changeStart, offset, changeLine + 1, oldLine - changeLine, replacements);
      replacements.length = 0;
    };
    for (const { op, value } of lines) {
      if (op === ' ') flush();
      if (op !== '+') {
        if (!body.startsWith(value, offset)) return null;
        offset += value.length;
        oldLine++;
        if (!value.endsWith('\n') && offset !== body.length) return null;
      }
      if (op !== '-') newEof = !value.endsWith('\n');
      if (op === '+') replacements.push(value);
      if (op === ' ') {
        changeStart = offset;
        changeLine = oldLine;
      }
    }
    flush();
    if (edits.at(-1) === before) return null;
  }
  if (!edits.length || (newEof && offset !== body.length)) return null;
  normalizeFinalAppend(body, edits);
  return edits;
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

/** Inspect a signed body independently when another part of the declaration failed. */
export function inspectWorkshopTextPatch(
  patch: WorkshopTextPatch,
  source?: { original: WorkshopEntryPatchJson; ownerVersion: string },
) {
  if (!source) return { status: 'unavailable' } as const;
  const body = workshopTextBody(source.original);
  if (body === undefined || !matchesWorkshopTextBase(body, patch, undefined, source.ownerVersion)) {
    return { status: 'text-base-mismatch' } as const;
  }
  const edits = readTextEdits(body, patch.diff);
  return edits ? { status: 'applied', body, edited: applyTextEdits(body, edits) } as const
    : { status: 'text-patch-invalid' } as const;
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
