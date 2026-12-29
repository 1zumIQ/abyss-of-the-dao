import 'server-only';

import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';
import * as Schedule from 'effect/Schedule';

// A request which disappears can leave an expiry behind, never its I/O.
const COLD_READ_LEASE_MILLISECONDS = 3_000;
/** How long one live read may hold the others back, well below the object timeout. */
const COLD_READ_MAX_HOLD_MILLISECONDS = 10_000;
const COLD_READ_POLL_MILLISECONDS = 25;

type ColdReadLease = { expiresAt: number };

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
      return Effect.scoped(Effect.gen(function* () {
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
        const lease = { expiresAt: now + COLD_READ_LEASE_MILLISECONDS };
        leases.set(key, lease);
        // Only a live request can renew, and only for a slow read: one that
        // hangs lets the next request try before its own timeout.
        const deadline = now + COLD_READ_MAX_HOLD_MILLISECONDS;
        const interval = COLD_READ_LEASE_MILLISECONDS / 2;
        yield* Effect.forkScoped(Clock.currentTimeMillis.pipe(
          Effect.map((at) => {
            lease.expiresAt = Math.min(deadline, at + COLD_READ_LEASE_MILLISECONDS);
            return lease.expiresAt === deadline;
          }),
          Effect.repeat({ schedule: Schedule.spaced(interval), until: (finished) => finished }),
          Effect.delay(interval),
        ));
        // The load's own failure is the read's: it is passed on as raised.
        return yield* load.pipe(
          Effect.ensuring(Effect.sync(() => {
            if (leases.get(key) === lease) leases.delete(key);
          })),
        );
      })).pipe(Effect.withSpan('registry.cold-read'));
    },
  });
}
