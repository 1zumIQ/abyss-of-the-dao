import { createPatch, OMIT_HEADERS } from 'diff';
import { workshopTextBody, TEXT_POINTER, workshopTextHash } from './text';
import { appendJsonPointer, jsonPointerSegments, readJsonPath } from '@daoyuan/schema/json-pointer';
// See apply.ts: only the default import loads under Node's native ESM loader.
import jsonPatch from 'fast-json-patch';

const { compare } = jsonPatch;

import { copyPatchJson, workshopEntryPatchSlotsEqual } from './apply';
import {
  workshopDraftEntryEdits,
  type WorkshopEntryEdits,
  type WorkshopEntryPatchJson,
  type WorkshopEntryPatchOperation,
} from './contracts';
import { WORKSHOP_ENTRY_APPENDABLE_POINTERS } from './merge';

function replaceSlot(
  document: WorkshopEntryPatchJson,
  tokens: readonly string[],
  value: WorkshopEntryPatchJson,
): void {
  let parent = document as { [key: string]: WorkshopEntryPatchJson };
  for (const token of tokens.slice(0, -1)) parent = parent[token] as { [key: string]: WorkshopEntryPatchJson };
  parent[tokens.at(-1)!] = value;
}

/**
 * The patch that turns the exact source version of an entry into the author's
 * edited form, so authors never write patch syntax. Items appended to an
 * appendable array become `add` operations at its end (`/-`): they then stay
 * appends when the target's owner later publishes a longer array, and merge
 * with other providers' appends instead of naming an index. Every other
 * difference is the RFC 6902 comparison of the two documents.
 */
export function generateWorkshopEntryPatch(
  original: WorkshopEntryPatchJson,
  edited: WorkshopEntryPatchJson,
): WorkshopEntryPatchOperation[] {
  const comparable = copyPatchJson(edited);
  const appended: WorkshopEntryPatchOperation[] = [];
  for (const pointer of WORKSHOP_ENTRY_APPENDABLE_POINTERS) {
    const path = jsonPointerSegments(pointer);
    const before = readJsonPath(original, path);
    const after = readJsonPath(edited, path);
    if (
      !Array.isArray(before)
      || !Array.isArray(after)
      || after.length <= before.length
      || !workshopEntryPatchSlotsEqual(after.slice(0, before.length), before)
    ) {
      continue;
    }
    replaceSlot(comparable, path, before);
    const end = appendJsonPointer(pointer, '-');
    for (const value of after.slice(before.length)) {
      appended.push({ op: 'add', path: end, value: copyPatchJson(value) });
    }
  }
  return [
    ...(compare(original as object, comparable as object) as WorkshopEntryPatchOperation[]),
    ...appended,
  ];
}

/** Only an explicit whole-body edit stays in JSON Patch. Other fields keep
 * the same RFC 6902 operations, including append and identity semantics.
 * `bodyHashes` lets an editor reuse the original body's hash across edits. */
export function generateWorkshopEntryEdits(
  original: WorkshopEntryPatchJson,
  edited: WorkshopEntryPatchJson,
  textBaseVersion?: string,
  bodyHashes?: Map<string, string>,
): WorkshopEntryEdits<WorkshopEntryPatchOperation[]> {
  const patch = generateWorkshopEntryPatch(original, edited);
  if (textBaseVersion === undefined) return { patch };
  const index = patch.findIndex(op => op.path === TEXT_POINTER);
  const change = patch[index];
  if (change?.op !== 'replace' || typeof change.value !== 'string') return { patch };
  const body = workshopTextBody(original);
  if (typeof body !== 'string') return { patch };
  patch.splice(index, 1);
  return workshopDraftEntryEdits({
    patch,
    textPatch: {
      baseVersion: textBaseVersion,
      baseHash: workshopTextHash(body, bodyHashes),
      diff: createPatch('', body, change.value, undefined, undefined, { headerOptions: OMIT_HEADERS }),
    },
  });
}
