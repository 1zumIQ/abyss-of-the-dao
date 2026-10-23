import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

// Regression for patches/zod@4.4.3.patch (GHSA-mrhx-c7xc-m3w5): an oversized
// collection reports its upper bound before any element is parsed, so an
// attacker cannot make validation allocate one issue per element.
describe('zod collection size bounds', () => {
  const oversized = 10_000;

  function countingElement() {
    const parsed = vi.fn((value: unknown) => value);
    return { parsed, schema: z.unknown().transform(parsed).pipe(z.string()) };
  }

  it('rejects an oversized array before parsing its elements', async () => {
    const element = countingElement();
    const schema = z.array(element.schema).max(3);
    const input = Array.from({ length: oversized }, (_, index) => index);

    for (const result of [schema.safeParse(input), await schema.safeParseAsync(input)]) {
      expect(result.success).toBe(false);
      expect(result.error?.issues).toEqual([
        expect.objectContaining({ code: 'too_big', origin: 'array', maximum: 3, path: [] }),
      ]);
    }
    expect(element.parsed).not.toHaveBeenCalled();
  });

  it('rejects oversized sets and maps before parsing their entries', () => {
    const element = countingElement();
    const set = z.set(element.schema).max(2).safeParse(new Set(Array.from({ length: oversized }, (_, index) => index)));
    const map = z.map(element.schema, element.schema).max(2)
      .safeParse(new Map(Array.from({ length: oversized }, (_, index) => [index, index])));

    expect(set.error?.issues).toEqual([expect.objectContaining({ code: 'too_big', origin: 'set', maximum: 2 })]);
    expect(map.error?.issues).toEqual([expect.objectContaining({ code: 'too_big', origin: 'map', maximum: 2 })]);
    expect(element.parsed).not.toHaveBeenCalled();
  });

  it('keeps parsing and reporting elements of collections within their bounds', () => {
    const schema = z.array(z.string()).min(1).max(3);

    expect(schema.parse(['a', 'b'])).toEqual(['a', 'b']);
    expect(schema.safeParse(['a', 1]).error?.issues).toEqual([
      expect.objectContaining({ code: 'invalid_type', path: [1] }),
    ]);
    expect(z.array(z.string()).length(2).safeParse(['a', 'b', 'c']).error?.issues).toEqual([
      expect.objectContaining({ code: 'too_big', maximum: 2 }),
    ]);
  });
});
