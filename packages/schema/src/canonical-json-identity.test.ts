import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { canonicalJsonDigest, canonicalJsonIdentity } from '@daoyuan/schema/canonical-json-identity';

describe('canonical JSON digest', () => {
  it('preserves the full identity hash and UTF-8 length for large Unicode data', () => {
    const value = { data: '雪😀\n'.repeat(100_000), schemaVersion: 1 };
    const bytes = new TextEncoder().encode(requireCanonicalJson(value));
    const expected = { sha256: createHash('sha256').update(bytes).digest('hex'), payloadBytes: bytes.byteLength };
    expect(canonicalJsonDigest(value)).toEqual(expected);
    expect(canonicalJsonIdentity(value)).toMatchObject(expected);
  });

  it('keeps strict JSON validation at the hash boundary', () => {
    expect(() => canonicalJsonDigest({ value: undefined })).toThrow();
    expect(() => canonicalJsonDigest({ value: '\ud800' })).toThrow();
  });
});
