import { diffLines } from 'diff';

import type { WorkshopEntryPatchJson } from './contracts';
import { appendTextChange, appendTextEdit, applyTextEdits, beforeSuffix, normalizeFinalAppend, suffixSeparator, textEditRelation, type TextEdit } from './text';

// Myers can take quadratic work on unrelated bodies. A fixed distance,
// unlike a deadline, gives Preview and Tavern the same refusal.
const MAX_OWNER_EDIT_DISTANCE = 4_096;

type OwnerEdit = TextEdit & { ambiguousStart?: number };

/** Scoped to one target and current body. Different versions can share an original. */
export type TextHistory = {
  original(version: string): WorkshopEntryPatchJson | undefined;
  upstream: Map<string, OwnerEdit[] | null>;
};

/**
 * A pure insertion or deletion can slide left across repeated lines. The
 * common suffix it can cross cannot identify which copy survived.
 */
function repeatedSuffix(context: string, change: string): number {
  let end = context.length;
  let next = change.length;
  if (!change.endsWith('\n')) return 0;
  while (end) {
    const a = end < 2 ? 0 : context.lastIndexOf('\n', end - 2) + 1;
    const b = next < 2 ? 0 : change.lastIndexOf('\n', next - 2) + 1;
    if (context.slice(a, end) !== change.slice(b, next)) break;
    end = a;
    next = b || change.length;
  }
  return context.length - end;
}

/** A single contiguous block needs no edit graph, even for thousands of lines. */
function singleBlock(base: string, current: string): OwnerEdit | undefined {
  if (base.length === current.length) return;
  const adding = base.length < current.length;
  const short = adding ? base : current;
  const long = adding ? current : base;
  let start = 0;
  let line = 1;
  for (let i = 0; i < short.length && short[i] === long[i]; i++) {
    if (short[i] === '\n') {
      start = i + 1;
      line++;
    }
  }
  const end = start + long.length - short.length;
  if ((end !== long.length && long[end - 1] !== '\n') || !long.endsWith(short.slice(start))) return;
  const block = long.slice(start, end);
  const repeated = repeatedSuffix(short.slice(0, start), block);
  return { start, end: adding ? start : end, line, insert: adding ? block : '',
    ...(repeated && { ambiguousStart: start - repeated }) };
}

/** Only the owner side needs a diff. The signed hunks already locate the author's edits. */
function upstreamTextEdits(base: string, current: string): OwnerEdit[] | null {
  const single = singleBlock(base, current);
  if (single) return [single];
  const edits: OwnerEdit[] = [];
  const parts = diffLines(base, current, { maxEditLength: MAX_OWNER_EDIT_DISTANCE });
  if (!parts) return null;
  let offset = 0;
  let line = 1;
  for (let i = 0; i < parts.length;) {
    const part = parts[i]!;
    if (!part.added && !part.removed) {
      offset += part.value.length;
      line += part.count;
      i++;
      continue;
    }
    const context = parts[i - 1];
    const removed = part.removed ? parts[i++] : undefined;
    const added = parts[i]?.added ? parts[i++] : undefined;
    const end = offset + (removed?.value.length ?? 0);
    const count = removed?.count ?? 0;
    appendTextChange(edits, base, offset, end, line, count, added?.value.split(/(?<=\n)/u) ?? []);
    if (context && !(removed && added)) {
      const repeated = repeatedSuffix(context.value, part.value);
      if (repeated) edits.at(-1)!.ambiguousStart = offset - repeated;
    }
    offset = end;
    line += count;
  }
  return edits;
}

/**
 * Walk both edit lists in authoring coordinates. Report owner conflicts on
 * that baseline. Surviving edits use current offsets and lines, so the
 * ordinary provider merge never compares positions from different releases.
 */
export function rebaseTextEdits(
  base: string, current: string, authored: readonly TextEdit[], history: TextHistory,
): TextEdit[] | { line: number } | null {
  // Repeated lines can put identical changes at disjoint coordinates, so
  // agreement must be checked even when the spans would never conflict.
  if (applyTextEdits(base, authored) === current) return [];
  let upstream = history.upstream.get(base);
  if (upstream === undefined) {
    upstream = upstreamTextEdits(base, current);
    if (upstream) normalizeFinalAppend(base, upstream);
    history.upstream.set(base, upstream);
  }
  if (!upstream) return null;
  const edits: TextEdit[] = [];
  let index = 0;
  let shift = 0;
  let line = 1;
  let cursor = 0;
  author: for (const edit of authored) {
    let { insert } = edit;
    let start = edit.start + shift;
    let end = edit.end + shift;
    while (index < upstream.length) {
      const other = upstream[index]!;
      const relation = textEditRelation(other, edit, base);
      if (relation === 'equal') continue author;
      if (other.ambiguousStart !== undefined && edit.start < other.end && (edit.end > other.ambiguousStart
        || (edit.start === edit.end && edit.start === other.ambiguousStart && other.start === other.end))) {
        return { line: edit.line };
      }
      if (relation === 'append') {
        start = end = current.length;
        break;
      }
      if (relation === 'after') {
        // The former final line now precedes the owner's suffix.
        if (edit.end === base.length) {
          const separator = other.separator ?? suffixSeparator(base);
          if (!base.endsWith('\n')) end += separator.length;
          insert = beforeSuffix(insert, separator);
        }
        break;
      }
      if (relation === 'conflict') return { line: Math.max(other.line, edit.line) };
      const delta = other.insert.length - (other.end - other.start);
      if (typeof relation === 'object') {
        insert = relation.insert;
        end += delta;
        break;
      }
      if (relation === 'delete') {
        // The shared part is already gone. A longer owner deletion can
        // still conflict with the next authored edit, so leave it pending.
        start = Math.min(start, other.start + shift);
        if (other.end > edit.end) {
          end = other.start + shift;
          break;
        }
      } else {
        start += delta;
      }
      end += delta;
      shift += delta;
      index++;
    }
    if (start === end && !edit.insert) continue;
    while (cursor < start) {
      const lf = current.indexOf('\n', cursor);
      cursor = lf < 0 ? current.length : lf + 1;
      line++;
    }
    appendTextEdit(edits, { ...edit, start, end, line, insert });
  }
  return edits;
}
