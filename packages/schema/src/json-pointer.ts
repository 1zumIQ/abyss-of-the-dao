import type { JSONType } from 'zod';

/** RFC 6901 syntax. Each consumer owns its size, access and destination checks. */
export const JSON_POINTER_PATTERN = /^(?:\/(?:[^~/]|~0|~1)*)*$/u;

export function appendJsonPointer(pointer: string, member: PropertyKey): string {
  const token = String(member).replaceAll('~', '~0').replaceAll('/', '~1');
  return `${pointer}/${token}`;
}

export function formatJsonPointer(path: readonly PropertyKey[]): string {
  return path.reduce<string>(appendJsonPointer, '');
}

/** Read an already checked pointer. An omitted pointer and the root have no segments. */
export function jsonPointerSegments(pointer: string | null | undefined): readonly string[] {
  if (!pointer) return [];
  // Decode the slash first so that ~01 remains the literal member name ~1.
  return pointer.slice(1).split('/').map(token => token.replaceAll('~1', '/').replaceAll('~0', '~'));
}

export function parseJsonPointer(pointer: string): readonly string[] | null {
  return JSON_POINTER_PATTERN.test(pointer) ? jsonPointerSegments(pointer) : null;
}

/** A missing member differs from a present JSON null. */
export const JSON_MISSING = Symbol('missing-json-member');
export type JsonSlot = JSONType | typeof JSON_MISSING;

/** A checked JSON document yields JSON. A partial projection can only yield an unknown value. */
export function readJsonPath(root: JsonSlot, segments: readonly string[]): JsonSlot;
export function readJsonPath(root: unknown, segments: readonly string[]): unknown;
export function readJsonPath(root: unknown, segments: readonly string[]): unknown {
  let value = root;
  for (const segment of segments) {
    if (value === null || typeof value !== 'object' || !Object.hasOwn(value, segment)) return JSON_MISSING;
    if (Array.isArray(value)) {
      if (!/^(?:0|[1-9][0-9]*)$/u.test(segment)) return JSON_MISSING;
      const index = Number(segment);
      if (index >= value.length) return JSON_MISSING;
      value = value[index];
    } else {
      value = (value as Readonly<Record<string, unknown>>)[segment];
    }
  }
  return value;
}
