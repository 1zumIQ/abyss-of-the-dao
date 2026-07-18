import canonicalizePackage from 'canonicalize';
import { z } from 'zod';

import { isWellFormedUnicode } from '@daoyuan/schema/text';

type Canonicalize = (input: unknown) => string | undefined;

const jsonValueSchema = z.json();

function resolveCanonicalize(candidate: unknown): Canonicalize {
  let current = candidate;
  for (let depth = 0; depth < 2; depth += 1) {
    if (typeof current === 'function') return current as Canonicalize;
    if (typeof current !== 'object' || current === null || !('default' in current)) break;
    current = current.default;
  }
  throw new TypeError('canonicalize package does not expose its RFC 8785 serializer');
}

function assertWellFormedUnicodeTree(
  input: unknown,
  visited = new WeakSet<object>(),
): void {
  if (typeof input === 'string') {
    if (!isWellFormedUnicode(input)) {
      throw new TypeError('JCS input contains an unpaired Unicode surrogate');
    }
    return;
  }
  if (typeof input !== 'object' || input === null || visited.has(input)) return;

  visited.add(input);
  const record = input as Readonly<Record<string, unknown>>;
  for (const key of Object.keys(record)) {
    if (!isWellFormedUnicode(key)) {
      throw new TypeError('JCS input contains an unpaired Unicode surrogate in a key');
    }
    assertWellFormedUnicodeTree(record[key], visited);
  }
}

const canonicalize = resolveCanonicalize(canonicalizePackage);

/** RFC 8785 with the I-JSON Unicode precondition enforced on input and output. */
export function canonicalizeJson(input: unknown): string | undefined {
  assertWellFormedUnicodeTree(input);
  const serialized = canonicalize(input);
  if (serialized !== undefined) {
    const emittedJson = jsonValueSchema.parse(JSON.parse(serialized) as unknown);
    assertWellFormedUnicodeTree(emittedJson);
  }
  return serialized;
}

export function requireCanonicalJson(input: unknown): string {
  const serialized = canonicalizeJson(input);
  if (serialized === undefined) {
    throw new TypeError('Value cannot be represented as canonical JSON');
  }
  return serialized;
}
