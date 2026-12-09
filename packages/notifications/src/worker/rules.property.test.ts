import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { NotificationContent, NotificationPoll } from '@daoyuan/notifications/contracts';

import {
  NotificationDomainError,
  assertNotificationEdit,
  isSameNotificationContent,
  rankPollOptions,
  validateNotificationVote,
} from './rules';

const optionIds = Array.from({ length: 6 }, (_, index) => `00000000-0000-4000-8000-00000000000${index}`);
const pollArb = fc.record({
  id: fc.constant('843284cd-3b5a-4454-9d23-56638c8b05c1'),
  question: fc.constant('Which?'),
  type: fc.constantFrom<'single' | 'multiple'>('single', 'multiple'),
  options: fc.shuffledSubarray(optionIds, { minLength: 2 }).map((ids) => ids.map((id) => ({ id, label: id.slice(-1) }))),
}) satisfies fc.Arbitrary<NotificationPoll>;
const votesArb = fc.array(fc.nat({ max: 4 }), { minLength: optionIds.length, maxLength: optionIds.length })
  .map((counts) => new Map(optionIds.map((id, index) => [id, counts[index]!])));

function rejection(run: () => unknown): string | undefined {
  try {
    run();
  } catch (error) {
    if (error instanceof NotificationDomainError) return error.code;
    throw error;
  }
  return undefined;
}

describe('notification poll rules', () => {
  it('ranks options by votes with competition ranks, keeping published order among ties', () => {
    fc.assert(
      fc.property(pollArb, votesArb, (poll, votes) => {
        const ranked = rankPollOptions(poll, votes);
        const count = (id: string) => votes.get(id) ?? 0;
        expect(ranked.map(({ id }) => id).sort()).toEqual(poll.options.map(({ id }) => id).sort());
        for (const option of ranked) {
          expect(option.votes).toBe(count(option.id));
          // Competition rank: one more than the number of options with strictly more votes.
          expect(option.rank).toBe(1 + poll.options.filter(({ id }) => count(id) > option.votes).length);
        }
        for (let index = 1; index < ranked.length; index += 1) {
          const [previous, current] = [ranked[index - 1]!, ranked[index]!];
          expect(previous.votes).toBeGreaterThanOrEqual(current.votes);
          if (previous.votes === current.votes) {
            const order = (id: string) => poll.options.findIndex((option) => option.id === id);
            expect(order(previous.id)).toBeLessThan(order(current.id));
          }
        }
      }),
      { numRuns: 200, seed: 20261236 },
    );
  });

  it('accepts a ballot only for the current revision of an open poll, returning its choices in published order', () => {
    fc.assert(
      fc.property(
        pollArb,
        fc.uniqueArray(fc.constantFrom(...optionIds), { minLength: 1, maxLength: optionIds.length }),
        fc.integer({ min: 1, max: 3 }),
        fc.integer({ min: 1, max: 3 }),
        fc.option(fc.integer({ min: 0, max: 4 }), { nil: null }),
        fc.integer({ min: 0, max: 4 }),
        (poll, selected, revision, commandRevision, closesAt, now) => {
          const outcome = rejection(() => validateNotificationVote(
            { contentRevision: revision, closesAt, polls: [poll] },
            { pollId: poll.id, selectedOptionIds: selected, contentRevision: commandRevision },
            now,
          ));
          const known = selected.every((id) => poll.options.some((option) => option.id === id));
          const expected = commandRevision !== revision ? 'CONTENT_REVISION_CONFLICT'
            : closesAt === null || now >= closesAt ? 'POLL_CLOSED'
              : (poll.type === 'single' && selected.length !== 1) || !known ? 'INVALID_SELECTION'
                : undefined;
          expect(outcome).toBe(expected);
          if (expected === undefined) {
            expect(validateNotificationVote(
              { contentRevision: revision, closesAt, polls: [poll] },
              { pollId: poll.id, selectedOptionIds: selected, contentRevision: commandRevision },
              now,
            )).toEqual(poll.options.map(({ id }) => id).filter((id) => selected.includes(id)));
          }
        },
      ),
      { numRuns: 300, seed: 20261237 },
    );
  });

  it('allows any edit that keeps polls and deadline, and treats content as the same only when unchanged', () => {
    fc.assert(
      fc.property(
        fc.array(pollArb, { maxLength: 2 }),
        fc.option(fc.integer({ min: 0, max: 10 }), { nil: null }),
        fc.integer({ min: 0, max: 10 }),
        fc.string({ minLength: 1, maxLength: 5 }),
        (polls, closesAt, now, title) => {
          const content: NotificationContent = { title: 'Title', body: 'Body', polls, closesAt };
          const reworded: NotificationContent = { ...content, title };
          expect(rejection(() => assertNotificationEdit(content, reworded, now))).toBeUndefined();
          expect(isSameNotificationContent(content, structuredClone(content))).toBe(true);
          expect(isSameNotificationContent(content, reworded)).toBe(title === 'Title');
          expect(isSameNotificationContent(reworded, content)).toBe(isSameNotificationContent(content, reworded));
        },
      ),
      { numRuns: 200, seed: 20261238 },
    );
  });

  it('for every pair of deadlines around now, allows a deadline change only between two future deadlines', () => {
    const deadlines = [null, 4, 5, 6, 7] as const;
    const now = 5;
    for (const current of deadlines) {
      for (const desired of deadlines) {
        const outcome = rejection(() => assertNotificationEdit(
          { title: 'T', body: 'B', polls: [], closesAt: current },
          { title: 'T', body: 'B', polls: [], closesAt: desired },
          now,
        ));
        const allowed = current === desired
          || (current !== null && current > now && desired !== null && desired > now);
        expect(outcome, `${current} -> ${desired}`).toBe(allowed ? undefined : 'DEADLINE_CHANGE_NOT_ALLOWED');
      }
    }
  });
});
