import { appendJsonPointer, jsonPointerSegments, readJsonPath } from '@daoyuan/schema/json-pointer';
// See apply.ts: only the default import loads under Node's native ESM loader.
import jsonPatch from 'fast-json-patch';

const { compare, deepClone } = jsonPatch;

import { workshopEntryPatchSlotsEqual } from './apply';
import {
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
  const comparable = deepClone(edited) as WorkshopEntryPatchJson;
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
    replaceSlot(comparable, path, deepClone(before) as WorkshopEntryPatchJson);
    const end = appendJsonPointer(pointer, '-');
    for (const value of after.slice(before.length)) {
      appended.push({ op: 'add', path: end, value: deepClone(value) as WorkshopEntryPatchJson });
    }
  }
  return [
    ...(compare(original as object, comparable as object) as WorkshopEntryPatchOperation[]),
    ...appended,
  ];
}
