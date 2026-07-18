import { describe, expect, it } from '@jest/globals';

import { canonicalizeJson, requireCanonicalJson } from '@daoyuan/schema/canonical-json';

describe('canonical JSON', () => {
  it('uses RFC 8785 object ordering', () => {
    expect(requireCanonicalJson({ z: 1, a: { d: 2, c: 1 } }))
      .toBe('{"a":{"c":1,"d":2},"z":1}');
  });

  it('rejects unpaired surrogates in values and keys', () => {
    expect(() => canonicalizeJson({ value: '\ud800' })).toThrow('unpaired Unicode surrogate');
    expect(() => canonicalizeJson({ ['\ud800']: true })).toThrow('in a key');
  });

  it('requires a JSON-representable root value', () => {
    expect(() => requireCanonicalJson(undefined)).toThrow(
      'Value cannot be represented as canonical JSON',
    );
  });
});
