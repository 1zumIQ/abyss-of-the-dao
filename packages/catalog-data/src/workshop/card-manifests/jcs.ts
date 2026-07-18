import canonicalizePackage from 'canonicalize';
import { isWellFormedUnicode } from '@daoyuan/schema/text';
import { z } from 'zod';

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

/**
 * RFC 8785 serializer with the I-JSON Unicode precondition enforced for every
 * value and property key, including loose legacy fields unknown to our schema.
 */
export function canonicalizeJson(input: unknown): string | undefined {
  assertWellFormedUnicodeTree(input);
  const serialized = canonicalize(input);
  if (serialized !== undefined) {
    // `toJSON` and accessors can produce values not visible during the input
    // walk, so validate the representation actually emitted as well.
    const emittedJson = jsonValueSchema.parse(JSON.parse(serialized) as unknown);
    assertWellFormedUnicodeTree(emittedJson);
  }
  return serialized;
}
