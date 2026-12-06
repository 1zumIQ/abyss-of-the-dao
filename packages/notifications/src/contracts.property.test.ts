import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { notificationContentSchema, notificationOptionImageSchema } from './contracts';

const uuidArb = fc.constantFrom(
  '019b1022-8a8e-7a86-96e8-3d458ac37101',
  '019b1022-8a8e-7a86-96e8-3d458ac37102',
  '019b1022-8a8e-7a86-96e8-3d458ac37103',
  '019b1022-8a8e-7a86-96e8-3d458ac37104',
);

describe('Notification content schema & option image URL safety', () => {
  it('enforces exact biconditional coupling between polls.length > 0 and closesAt !== null', () => {
    fc.assert(
      fc.property(
        fc.boolean(),
        fc.boolean(),
        fc.constantFrom<'single' | 'multiple'>('single', 'multiple'),
        (hasPoll, hasClosesAt, pollType) => {
          const result = notificationContentSchema.safeParse({
            title: 'Announcement',
            body: 'Details',
            polls: hasPoll
              ? [{
                  id: '019b1022-8a8e-7a86-96e8-3d458ac37101',
                  question: 'Choose one',
                  type: pollType,
                  options: [
                    { id: '019b1022-8a8e-7a86-96e8-3d458ac37102', label: 'A' },
                    { id: '019b1022-8a8e-7a86-96e8-3d458ac37103', label: 'B' },
                  ],
                }]
              : [],
            closesAt: hasClosesAt ? 1_780_000_000_000 : null,
          });
          expect(result.success).toBe(hasPoll === hasClosesAt);
        },
      ),
      { numRuns: 50, seed: 20261239 },
    );
  });

  it('rejects non-https, protocol-relative, backslash, and whitespace image URLs while allowing valid https and root-relative paths', () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.constantFrom(
            'https://cdn.daoyuan.mayuworld.com/img.webp',
            '/images/banner.webp',
            'http://evil.example/img.webp',
            'javascript:alert(1)',
            'data:image/svg+xml,<svg/>',
            '//evil.example/img.webp',
            '/img\\evil.webp',
            'https://cdn.daoyuan.mayuworld.com/a b.webp',
          ),
          uuidArb.map((id) => `/assets/${id}.webp`),
        ),
        (src) => {
          const parsed = notificationOptionImageSchema.safeParse({ src });
          const expectedValid = (src.startsWith('https://') || (src.startsWith('/') && !src.startsWith('//')))
            && !/[\s\\]/u.test(src);
          expect(parsed.success).toBe(expectedValid);
        },
      ),
      { numRuns: 100, seed: 20261240 },
    );
  });
});
