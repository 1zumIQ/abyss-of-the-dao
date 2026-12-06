import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  getApplausePeriodEndMs,
  getBeijingPeriods,
  getPreviousBeijingWeekId,
  periodsMatchInstant,
} from './periods';
import {
  APPLAUSE_BADGE_TIERS,
  getApplauseBadgeTier,
  rankApplauseDimension,
} from './ranking';

const MIN_TS = Date.UTC(2020, 0, 1);
const MAX_TS = Date.UTC(2039, 11, 31, 23, 59, 59);

describe('Applause Beijing calendar periods & ranking monotonicity', () => {
  it('proves Beijing period end boundaries strictly advance each period and preserve ISO-week rollover continuity', () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.integer({ min: MIN_TS, max: MAX_TS }),
          // Boundary seeds around UTC+8 midnight & ISO year rollover.
          fc.constantFrom(
            Date.UTC(2025, 11, 31, 15, 59, 59, 999),
            Date.UTC(2025, 11, 31, 16, 0, 0, 0),
            Date.UTC(2026, 0, 4, 15, 59, 59, 999),
            Date.UTC(2026, 0, 4, 16, 0, 0, 0),
          ),
        ),
        (ts) => {
          const periods = getBeijingPeriods(new Date(ts));
          expect(periodsMatchInstant(periods, ts)).toBe(true);

          for (const key of ['day', 'week', 'month', 'year'] as const) {
            const endMs = getApplausePeriodEndMs(key, periods[key]);
            expect(endMs).not.toBeNull();
            expect(ts).toBeLessThan(endMs!);
            // 1 ms before endMs stays in the same period; at endMs it rolls over.
            expect(getBeijingPeriods(new Date(endMs! - 1))[key]).toBe(periods[key]);
            expect(getBeijingPeriods(new Date(endMs!))[key]).not.toBe(periods[key]);
          }

          const weekEndMs = getApplausePeriodEndMs('week', periods.week)!;
          expect(getPreviousBeijingWeekId(new Date(weekEndMs))).toBe(periods.week);
        },
      ),
      { numRuns: 250, seed: 20261227 },
    );
  });

  it('proves competition-ranking monotonicity, zero-count unranked exclusion, and non-increasing badge tiers', () => {
    fc.assert(
      fc.property(
        fc.array(fc.tuple(fc.integer({ min: 1, max: 500 }), fc.integer({ min: 0, max: 200 })), {
          maxLength: 40,
        }),
        (entries) => {
          const counts = new Map<number, number>(entries);
          const ranked = rankApplauseDimension(counts);
          expect(ranked.size).toBe(counts.size);

          const positiveItems = [...ranked.entries()].filter(([, v]) => v.count > 0);
          for (const [, item] of ranked) {
            if (item.count === 0) {
              expect(item.rank).toBeUndefined();
              expect(item.badgeTier).toBeUndefined();
            } else {
              expect(item.rank).toBeGreaterThanOrEqual(1);
              expect(item.rank).toBeLessThanOrEqual(positiveItems.length);
              expect(item.badgeTier).toBe(getApplauseBadgeTier(item.rank!));
            }
          }

          // Strict competition-ranking law: higher count => strictly smaller rank; equal count => equal rank.
          for (const [, a] of positiveItems) {
            for (const [, b] of positiveItems) {
              if (a.count > b.count) {
                expect(a.rank!).toBeLessThan(b.rank!);
                expect(APPLAUSE_BADGE_TIERS.indexOf(a.badgeTier!)).toBeLessThanOrEqual(
                  APPLAUSE_BADGE_TIERS.indexOf(b.badgeTier!),
                );
              } else if (a.count === b.count) {
                expect(a.rank).toBe(b.rank);
              }
            }
          }
        },
      ),
      { numRuns: 200, seed: 20261228 },
    );
  });
});
