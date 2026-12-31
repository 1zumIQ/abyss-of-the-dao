import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  compareNotificationReminders,
  getNotificationStage,
  notificationContentSchema,
  notificationOptionImageSchema,
  type NotificationReminder,
} from './contracts';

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

/** Facts as the store derives them from a row, its read mark and the server clock. */
const reminderFactsArb = (now: number) => fc.record({
  id: fc.constantFrom('a', 'b', 'c', 'd', 'e', 'f'),
  publishedAt: fc.integer({ min: 0, max: 10 }),
  closesAt: fc.option(fc.integer({ min: 0, max: 10 }), { nil: null }),
  readStage: fc.constantFrom<0 | 1 | 2>(0, 1, 2),
}).map(({ id, publishedAt, closesAt, readStage }): NotificationReminder => {
  const currentStage = getNotificationStage(closesAt, now);
  return { id, pollCount: closesAt === null ? 0 : 1, currentStage, unread: readStage < currentStage, publishedAt, closesAt };
});
const remindersArb = fc.integer({ min: 0, max: 10 }).chain((now) => fc.uniqueArray(
  reminderFactsArb(now),
  { selector: ({ id }) => id, maxLength: 6 },
));

describe('Notification reminder order', () => {
  it('orders reminders totally: antisymmetric, transitive and zero only for the same notice', () => {
    fc.assert(
      fc.property(remindersArb, (facts) => {
        for (const left of facts) {
          for (const right of facts) {
            const forward = Math.sign(compareNotificationReminders(left, right));
            expect(forward).toBe(-Math.sign(compareNotificationReminders(right, left)) || 0);
            expect(forward === 0).toBe(left.id === right.id);
            for (const third of facts) {
              if (forward <= 0 && compareNotificationReminders(right, third) <= 0) {
                expect(compareNotificationReminders(left, third)).toBeLessThanOrEqual(0);
              }
            }
          }
        }
      }),
      { numRuns: 200, seed: 20261241 },
    );
  });

  it('lists open polls, then other unread notices, then read ones, newest reminder first in each, whatever the arrival order', () => {
    fc.assert(
      fc.property(
        remindersArb.chain((facts) => fc.tuple(fc.constant(facts), fc.shuffledSubarray(facts, { minLength: facts.length }))),
        ([facts, shuffled]) => {
          const sorted = [...facts].sort(compareNotificationReminders);
          expect([...shuffled].sort(compareNotificationReminders)).toEqual(sorted);
          const tier = (notice: NotificationReminder) => (
            notice.pollCount > 0 && notice.currentStage === 1 ? 0 : notice.unread ? 1 : 2
          );
          // A closed poll reminds at its deadline; everything else at publication.
          const reminderAt = (notice: NotificationReminder) => (
            notice.currentStage === 2 && notice.closesAt !== null ? notice.closesAt : notice.publishedAt
          );
          for (let index = 1; index < sorted.length; index += 1) {
            const [previous, current] = [sorted[index - 1]!, sorted[index]!];
            expect(tier(previous)).toBeLessThanOrEqual(tier(current));
            if (tier(previous) === tier(current)) expect(reminderAt(previous)).toBeGreaterThanOrEqual(reminderAt(current));
          }
        },
      ),
      { numRuns: 200, seed: 20261242 },
    );
  });
});
