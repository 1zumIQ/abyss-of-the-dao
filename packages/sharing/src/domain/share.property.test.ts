import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { isWellFormedUnicode } from '@daoyuan/schema/text';
import {
  SHARE_FRAGMENT_MAX_LENGTH,
  SHARE_MESSAGE_MAX_LENGTH,
  normalizeShareFragment,
  normalizeShareId,
  normalizeShareMessage,
} from './share';

const wellFormedRichTextArb = fc
  .array(
    fc.oneof(
      fc.constantFrom('a', '+', '++', '%2B', ' ', '\n', '\r\n', '林雪', '😀', '道渊+1'),
      fc.string({ maxLength: 16 }).filter(isWellFormedUnicode),
    ),
    { minLength: 0, maxLength: 45 },
  )
  .map((parts) => parts.join(''));

describe('share payload normalization invariants', () => {
  it('preserves literal `+`, enforces bounds, stays idempotent, and never splits UTF-16 surrogate pairs', () => {
    for (const [msgInput, expectedMsgLen] of [
      [`${'a'.repeat(SHARE_MESSAGE_MAX_LENGTH - 1)}😀`, SHARE_MESSAGE_MAX_LENGTH - 1],
      [`${'a'.repeat(SHARE_MESSAGE_MAX_LENGTH - 2)} 😀`, SHARE_MESSAGE_MAX_LENGTH - 2],
    ] as const) {
      const msgBoundary = normalizeShareMessage(msgInput);
      expect(msgBoundary).toBeDefined();
      expect(isWellFormedUnicode(msgBoundary!)).toBe(true);
      expect(msgBoundary!.length).toBe(expectedMsgLen);
      expect(normalizeShareMessage(msgBoundary)).toBe(msgBoundary);
    }

    for (const [fragInput, expectedFragLen] of [
      [`${'a'.repeat(SHARE_FRAGMENT_MAX_LENGTH - 1)}😀`, SHARE_FRAGMENT_MAX_LENGTH - 1],
      [`${'a'.repeat(SHARE_FRAGMENT_MAX_LENGTH - 2)} 😀`, SHARE_FRAGMENT_MAX_LENGTH - 2],
    ] as const) {
      const fragBoundary = normalizeShareFragment(fragInput);
      expect(fragBoundary).toBeDefined();
      expect(isWellFormedUnicode(fragBoundary!)).toBe(true);
      expect(fragBoundary!.length).toBe(expectedFragLen);
      expect(normalizeShareFragment(fragBoundary)).toBe(fragBoundary);
    }

    fc.assert(
      fc.property(wellFormedRichTextArb, (input) => {
        const msg = normalizeShareMessage(input);
        if (msg !== undefined) {
          expect(msg.length).toBeLessThanOrEqual(SHARE_MESSAGE_MAX_LENGTH);
          expect(isWellFormedUnicode(msg)).toBe(true);
          expect(normalizeShareMessage(msg)).toBe(msg);
          if (input.trim().length <= SHARE_MESSAGE_MAX_LENGTH && input.includes('+')) {
            expect(msg).toContain('+');
          }
        }

        const frag = normalizeShareFragment(input);
        if (frag !== undefined) {
          expect(frag.length).toBeLessThanOrEqual(SHARE_FRAGMENT_MAX_LENGTH);
          expect(isWellFormedUnicode(frag)).toBe(true);
          expect(frag).not.toContain('\r');
          expect(frag).not.toMatch(/\n{3,}/u);
          expect(normalizeShareFragment(frag)).toBe(frag);
        }
      }),
      { numRuns: 200, seed: 20261225 },
    );
  });

  it('proves normalizeShareId accepts only canonical [A-Za-z0-9_-]{6,64} IDs and is idempotent', () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.stringMatching(/^[A-Za-z0-9_-]{6,64}$/u),
          fc.string({ maxLength: 80 }),
          fc.constantFrom('', 'short', '../etc', 'abc def', 'a'.repeat(65)),
        ),
        (raw) => {
          const id = normalizeShareId(raw);
          if (id === undefined) {
            expect(/^[A-Za-z0-9_-]{6,64}$/u.test(raw.trim())).toBe(false);
          } else {
            expect(/^[A-Za-z0-9_-]{6,64}$/u.test(id)).toBe(true);
            expect(normalizeShareId(id)).toBe(id);
          }
        },
      ),
      { numRuns: 200, seed: 20261226 },
    );
  });
});
