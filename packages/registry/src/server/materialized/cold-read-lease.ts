import 'server-only';

import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';

// Longer than a normal cold read (fetch, digest and decode) of the largest
// shipped Index, so waiting reads rarely fetch a second copy.
const COLD_READ_LEASE_MILLISECONDS = 3_000;
const COLD_READ_POLL_MILLISECONDS = 25;

type ColdReadLease = Readonly<{ expiresAt: number }>;

type ColdReadLeases = Readonly<{
  read<Value, E>(
    key: string,
    readSettled: () => Value | undefined,
    load: Effect.Effect<Value, E>,
  ): Effect.Effect<Value, E>;
}>;

/**
 * Coordinates cold reads of immutable objects across the requests of one
 * isolate with settled values only: a lease is an expiry time, never a
 * promise, so no read awaits another request's I/O. A failed load releases
 * its lease at once; a canceled request whose I/O never settles stops holding
 * the others back when its lease expires, and they then load themselves.
 * `load` must make its value visible to `readSettled` before it resolves.
 * Leases and polls run on the clock of the runner that runs the read.
 */
export function createColdReadLeases(): ColdReadLeases {
  const leases = new Map<string, ColdReadLease>();

  return Object.freeze({
    read<Value, E>(
      key: string,
      readSettled: () => Value | undefined,
      load: Effect.Effect<Value, E>,
    ): Effect.Effect<Value, E> {
      return Effect.gen(function* () {
        for (;;) {
          const settled = readSettled();
          if (settled !== undefined) return settled;
          const holder = leases.get(key);
          const now = yield* Clock.currentTimeMillis;
          if (holder === undefined || holder.expiresAt <= now) break;
          yield* Effect.sleep(Math.min(COLD_READ_POLL_MILLISECONDS, holder.expiresAt - now));
        }
        const now = yield* Clock.currentTimeMillis;
        for (const [heldKey, held] of leases) {
          if (held.expiresAt <= now) leases.delete(heldKey);
        }
        const lease: ColdReadLease = Object.freeze({ expiresAt: now + COLD_READ_LEASE_MILLISECONDS });
        leases.set(key, lease);
        // The load's own failure is the read's: it is passed on as raised.
        return yield* load.pipe(
          Effect.ensuring(Effect.sync(() => {
            if (leases.get(key) === lease) leases.delete(key);
          })),
        );
      }).pipe(Effect.withSpan('registry.cold-read'));
    },
  });
}
