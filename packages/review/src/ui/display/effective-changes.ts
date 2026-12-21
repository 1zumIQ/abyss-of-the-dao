import type { JSONType } from 'zod';
import type { ReviewJsonValueChangeV1 } from '@daoyuan/domain/content-diff';
import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import { appendJsonPointer } from '@daoyuan/schema/json-pointer';
import { compareUtf16CodeUnits } from '@daoyuan/schema/text';

/**
 * One field an in-place replacement changes on its target, from the target's
 * original to the patched result, at its RFC 6901 JSON Pointer.
 */
export type ReviewEffectiveChange = Readonly<ReviewJsonValueChangeV1>;

function isRecord(value: JSONType): value is Record<string, JSONType> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The effective difference between a target's original and its patched
 * result. Objects compare member by member in code-unit order; an array or a
 * scalar is one value, so a reordered or appended list reads as one change of
 * the whole list, as the version diff reports it.
 */
export function reviewEffectiveChanges(
  original: JSONType,
  result: JSONType,
  pointer = '',
): readonly ReviewEffectiveChange[] {
  if (canonicalJsonEquals(original, result)) return [];
  if (!isRecord(original) || !isRecord(result)) {
    return [{ kind: 'changed', pointer, before: original, after: result }];
  }
  const keys = [...new Set([...Object.keys(original), ...Object.keys(result)])]
    .sort(compareUtf16CodeUnits);
  return keys.flatMap((key): readonly ReviewEffectiveChange[] => {
    const childPointer = appendJsonPointer(pointer, key);
    if (!Object.hasOwn(original, key)) return [{ kind: 'added', pointer: childPointer, after: result[key]! }];
    if (!Object.hasOwn(result, key)) return [{ kind: 'removed', pointer: childPointer, before: original[key]! }];
    return reviewEffectiveChanges(original[key]!, result[key]!, childPointer);
  });
}
