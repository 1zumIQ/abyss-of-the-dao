import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { normalizeVersionKey } from './normalization';
import { PUBLISHED_VERSION_KEYS } from './policy';
import {
  REGISTERED_VERSION_KEYS,
  normalizeRegisteredVersionKey,
} from './registry';

/** Whitespace that `String.prototype.trim` removes, including full-width and no-break spaces. */
const PADDING = ['', ' ', '\t', '\n', ' ', '　', '﻿'] as const;

function caseVariants(value: string): string[] {
  return [...value].reduce<string[]>((variants, character) => {
    const forms = [...new Set([character.toLowerCase(), character.toUpperCase()])];
    return variants.flatMap((variant) => forms.map((form) => `${variant}${form}`));
  }, ['']);
}

const published = new Set<string>(PUBLISHED_VERSION_KEYS);

describe('version key normalization', () => {
  it('for every registered key, every letter case and every trimmed padding resolves to that key', () => {
    for (const key of REGISTERED_VERSION_KEYS) {
      for (const variant of caseVariants(key)) {
        for (const before of PADDING) {
          for (const after of PADDING) {
            const input = `${before}${variant}${after}`;
            expect(normalizeRegisteredVersionKey(input)).toBe(key);
            expect(normalizeVersionKey(input)).toBe(published.has(key) ? key : undefined);
          }
        }
      }
    }
  });

  it('answers only a registered key, and answers it again for its own answer', () => {
    const decorated = fc.tuple(
      fc.constantFrom(...PADDING),
      fc.oneof(fc.constantFrom(...REGISTERED_VERSION_KEYS), fc.string({ maxLength: 6 })),
      fc.constantFrom(...PADDING),
    ).map(([before, value, after]) => `${before}${value}${after}`);
    fc.assert(
      fc.property(fc.oneof(decorated, fc.anything()), (input) => {
        const registered = normalizeRegisteredVersionKey(input);
        if (registered !== undefined) {
          expect(REGISTERED_VERSION_KEYS).toContain(registered);
          expect(normalizeRegisteredVersionKey(registered)).toBe(registered);
        }
        const publishedKey = normalizeVersionKey(input);
        if (publishedKey !== undefined) {
          expect(publishedKey).toBe(registered);
          expect(published.has(publishedKey)).toBe(true);
        }
      }),
      { numRuns: 300, seed: 20261208 },
    );
  });
});
