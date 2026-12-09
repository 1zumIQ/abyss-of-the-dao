/**
 * @vitest-environment node
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { RuntimeCache } from '@daoyuan/cache/contracts';
import {
  APPLAUSE_CACHE_FRESHNESS_HEADROOM_MS,
  APPLAUSE_FULL_CHAIN_FRESH_MS,
  APPLAUSE_SCHEMA_VERSION,
  type ApplauseRankingResponse,
} from '@daoyuan/applause/protocol';
import { getBeijingPeriods } from '@daoyuan/applause/domain';
import { ACTIVE_APPLAUSE_CHARACTERS } from '@daoyuan/content/character/registry';

import { createApplauseRankingCache, getApplauseRankingSharedMaxAgeSeconds } from './ranking-cache';

function fullSnapshot(asOfMs: number): ApplauseRankingResponse {
  return {
    schemaVersion: APPLAUSE_SCHEMA_VERSION,
    asOf: new Date(asOfMs).toISOString(),
    timezone: 'Asia/Shanghai',
    periods: getBeijingPeriods(new Date(asOfMs)),
    characters: ACTIVE_APPLAUSE_CHARACTERS.map(({ characterId }, index) => ({
      characterId,
      counts: { day: index, week: index + 1, month: index + 2, year: index + 3, total: index + 4 },
    })),
  };
}

const instantArb = fc.integer({ min: Date.UTC(2025, 0, 1), max: Date.UTC(2030, 0, 1) });

describe('Applause ranking shared freshness', () => {
  it('shares whole seconds that end, with delivery headroom, inside both the snapshot and the full-chain budget', () => {
    fc.assert(
      fc.property(instantArb, fc.integer({ min: -60_000, max: 60_000 }), (nowMs, remainingMs) => {
        const freshUntilMs = nowMs + remainingMs;
        const seconds = getApplauseRankingSharedMaxAgeSeconds(freshUntilMs, nowMs);
        const budgetMs = Math.min(remainingMs, APPLAUSE_FULL_CHAIN_FRESH_MS) - APPLAUSE_CACHE_FRESHNESS_HEADROOM_MS;
        expect(Number.isSafeInteger(seconds) && seconds >= 0).toBe(true);
        // Never past the budget, and the longest whole-second lifetime within it.
        if (seconds > 0) expect(seconds * 1_000).toBeLessThanOrEqual(budgetMs);
        expect((seconds + 1) * 1_000).toBeGreaterThan(budgetMs);
        // A later response never shares longer.
        expect(getApplauseRankingSharedMaxAgeSeconds(freshUntilMs, nowMs + 1)).toBeLessThanOrEqual(seconds);
      }),
      { numRuns: 300, seed: 20261218 },
    );
  });

  it('keeps and serves a live snapshot only while a whole shared second remains in its full-chain budget', async () => {
    await fc.assert(
      fc.asyncProperty(
        instantArb,
        fc.integer({ min: 0, max: APPLAUSE_FULL_CHAIN_FRESH_MS + 2_000 }),
        fc.integer({ min: 0, max: APPLAUSE_FULL_CHAIN_FRESH_MS + 2_000 }),
        async (asOfMs, writeDelayMs, readDelayMs) => {
          let nowMs = asOfMs + writeDelayMs;
          const values = new Map<string, unknown>();
          const ttls: number[] = [];
          const runtime: RuntimeCache = {
            get: async (key) => values.get(key),
            set: async (key, value, options) => {
              values.set(key, value);
              ttls.push(options.ttl);
            },
          };
          const cache = createApplauseRankingCache({ environment: 'preview', cache: runtime, now: () => nowMs });
          const snapshot = fullSnapshot(asOfMs);

          await cache.setFull(snapshot);
          const writeBudgetMs = asOfMs + APPLAUSE_FULL_CHAIN_FRESH_MS - APPLAUSE_CACHE_FRESHNESS_HEADROOM_MS - nowMs;
          for (const ttl of ttls) expect(ttl * 1_000).toBeLessThanOrEqual(writeBudgetMs);

          nowMs += readDelayMs;
          const served = await cache.getFull(snapshot.periods);
          const readBudgetMs = asOfMs + APPLAUSE_FULL_CHAIN_FRESH_MS - APPLAUSE_CACHE_FRESHNESS_HEADROOM_MS - nowMs;
          if (served !== undefined) expect(readBudgetMs).toBeGreaterThanOrEqual(1_000);
        },
      ),
      { numRuns: 200, seed: 20261219 },
    );
  });
});
