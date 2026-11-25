import 'server-only';

// Longer than a normal cold read (fetch, digest and decode) of the largest
// shipped Index, so waiting reads rarely fetch a second copy.
const COLD_READ_LEASE_MILLISECONDS = 3_000;
const COLD_READ_POLL_MILLISECONDS = 25;

type ColdReadLease = Readonly<{ expiresAt: number }>;

type ColdReadLeases = Readonly<{
  /**
   * Returns the settled value for `key`, or loads it while holding the key's
   * lease. A concurrent cold read of the same key polls `readSettled` on its
   * own timer instead of loading another copy.
   */
  read<Value>(
    key: string,
    readSettled: () => Value | undefined,
    load: () => Promise<Value>,
  ): Promise<Value>;
}>;

/**
 * Coordinates cold reads of immutable objects across the requests of one
 * isolate with settled values only: a lease is an expiry time, never a
 * promise, so no read awaits another request's I/O. A failed load releases
 * its lease at once; a canceled request whose I/O never settles stops holding
 * the others back when its lease expires, and they then load themselves.
 * `load` must make its value visible to `readSettled` before it resolves.
 */
export function createColdReadLeases(): ColdReadLeases {
  const leases = new Map<string, ColdReadLease>();

  return Object.freeze({
    async read<Value>(
      key: string,
      readSettled: () => Value | undefined,
      load: () => Promise<Value>,
    ): Promise<Value> {
      for (;;) {
        const settled = readSettled();
        if (settled !== undefined) return settled;
        const holder = leases.get(key);
        const now = Date.now();
        if (holder === undefined || holder.expiresAt <= now) break;
        await new Promise<void>((resolve) => {
          setTimeout(resolve, Math.min(COLD_READ_POLL_MILLISECONDS, holder.expiresAt - now));
        });
      }
      const now = Date.now();
      for (const [heldKey, held] of leases) {
        if (held.expiresAt <= now) leases.delete(heldKey);
      }
      const lease: ColdReadLease = Object.freeze({ expiresAt: now + COLD_READ_LEASE_MILLISECONDS });
      leases.set(key, lease);
      try {
        return await load();
      } finally {
        if (leases.get(key) === lease) leases.delete(key);
      }
    },
  });
}
