// @vitest-environment jsdom
import fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  REGIONAL_AVAILABILITY_HEADER,
  invalidateRegionalAvailability,
  isRegionalDenialConfirmed,
  probeRegionalAvailability,
  recordRegionalAvailability,
} from './regional-availability';

// Two origins with a CDN marker and one without.
const ORIGINS = ['https://daoyuan.mayuworld.com', 'https://preview.daoyuan.mayuworld.com', 'http://localhost:3000'] as const;
type Origin = typeof ORIGINS[number];
const MARKED: ReadonlySet<Origin> = new Set(ORIGINS.slice(0, 2));

type Command =
  | { kind: 'record'; origin: Origin; state: 'available' | 'restricted' }
  | { kind: 'probe'; origin: Origin; marker: 'available' | 'restricted' | 'unknown'; forceRefresh: boolean }
  | { kind: 'invalidate'; origin: Origin | undefined }
  | { kind: 'network-change' }
  | { kind: 'advance'; milliseconds: number };

const originArb = fc.constantFrom(...ORIGINS);
const commandArb: fc.Arbitrary<Command> = fc.oneof(
  fc.record({ kind: fc.constant('record' as const), origin: originArb, state: fc.constantFrom('available' as const, 'restricted' as const) }),
  fc.record({
    kind: fc.constant('probe' as const),
    origin: originArb,
    marker: fc.constantFrom('available' as const, 'restricted' as const, 'unknown' as const),
    forceRefresh: fc.boolean(),
  }),
  fc.record({ kind: fc.constant('invalidate' as const), origin: fc.option(originArb, { nil: undefined }) }),
  fc.constant({ kind: 'network-change' as const }),
  // Around the 15 s unknown and 60 s known lifetimes.
  fc.record({ kind: fc.constant('advance' as const), milliseconds: fc.constantFrom(0, 1, 14_999, 15_000, 15_001, 44_999, 59_999, 60_000, 60_001) }),
);

/** What the host learned about an origin: who said it and until when. */
type Fact = { state: 'available' | 'restricted' | 'unknown'; source: 'target' | 'marker'; until: number };

describe('confirmed regional denial', () => {
  afterEach(() => {
    invalidateRegionalAvailability(window);
    vi.useRealTimers();
  });

  it('is confirmed exactly while the target\'s own unexpired denial is the latest fact about its origin', async () => {
    vi.useFakeTimers();
    await fc.assert(
      fc.asyncProperty(fc.array(commandArb, { maxLength: 24 }), async (commands) => {
        invalidateRegionalAvailability(window);
        let clock = 1_000_000;
        vi.setSystemTime(clock);
        const facts = new Map<Origin, Fact>();
        const live = (origin: Origin) => {
          const fact = facts.get(origin);
          return fact !== undefined && fact.until > clock ? fact : undefined;
        };

        for (const command of commands) {
          switch (command.kind) {
            case 'record':
              recordRegionalAvailability(window, command.origin, command.state);
              facts.set(command.origin, { state: command.state, source: 'target', until: clock + 60_000 });
              break;
            case 'probe': {
              const fetchImpl = vi.fn<typeof fetch>(async () => new Response(null, {
                headers: command.marker === 'unknown' ? {} : { [REGIONAL_AVAILABILITY_HEADER]: command.marker },
              }));
              await probeRegionalAvailability(window, command.origin, {
                fetchImpl, forceRefresh: command.forceRefresh, now: () => clock,
              });
              if (!MARKED.has(command.origin)) {
                if (command.forceRefresh) facts.delete(command.origin);
              } else if (command.forceRefresh || live(command.origin) === undefined) {
                const lifetime = command.marker === 'unknown' ? 15_000 : 60_000;
                facts.set(command.origin, { state: command.marker, source: 'marker', until: clock + lifetime });
              }
              break;
            }
            case 'invalidate':
              invalidateRegionalAvailability(window, command.origin);
              if (command.origin === undefined) facts.clear();
              else facts.delete(command.origin);
              break;
            case 'network-change':
              window.dispatchEvent(new Event('online'));
              facts.clear();
              break;
            case 'advance':
              clock += command.milliseconds;
              vi.setSystemTime(clock);
              break;
          }
          for (const origin of ORIGINS) {
            const fact = live(origin);
            expect(isRegionalDenialConfirmed(window, origin, clock))
              .toBe(fact?.state === 'restricted' && fact.source === 'target');
          }
        }
      }),
      { numRuns: 150, seed: 20261210 },
    );
  });
});
