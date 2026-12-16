import { formatWorkshopEntryPatchPointer } from '@daoyuan/domain/entry-patch';
import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import { compareUtf16CodeUnits } from '@daoyuan/schema/text';

/**
 * One field an in-place replacement changes on its target, from the target's
 * original to the patched result, at its RFC 6901 JSON Pointer.
 */
export type ReviewEffectiveChange =
  | Readonly<{ kind: 'added'; pointer: string; after: unknown }>
  | Readonly<{ kind: 'removed'; pointer: string; before: unknown }>
  | Readonly<{ kind: 'changed'; pointer: string; before: unknown; after: unknown }>;

type JsonRecord = Readonly<Record<string, unknown>>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The effective difference between a target's original and its patched
 * result. Objects compare member by member in code-unit order; an array or a
 * scalar is one value, so a reordered or appended list reads as one change of
 * the whole list, as the version diff reports it.
 */
export function reviewEffectiveChanges(
  original: unknown,
  result: unknown,
  pointer = '',
): readonly ReviewEffectiveChange[] {
  if (canonicalJsonEquals(original, result)) return [];
  if (!isRecord(original) || !isRecord(result)) {
    return [{ kind: 'changed', pointer, before: original, after: result }];
  }
  const keys = [...new Set([...Object.keys(original), ...Object.keys(result)])]
    .sort(compareUtf16CodeUnits);
  return keys.flatMap((key): readonly ReviewEffectiveChange[] => {
    const childPointer = pointer + formatWorkshopEntryPatchPointer([key]);
    if (!Object.hasOwn(original, key)) return [{ kind: 'added', pointer: childPointer, after: result[key] }];
    if (!Object.hasOwn(result, key)) return [{ kind: 'removed', pointer: childPointer, before: original[key] }];
    return reviewEffectiveChanges(original[key], result[key], childPointer);
  });
}
