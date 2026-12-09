import { Redis } from '@upstash/redis';
import { describe, vi } from 'vitest';

/**
 * Shared harness for the Upstash Redis provider contract suites. The suites
 * only run when their `DAOYUAN_TEST_*` gate env flag is exactly `1` (set by
 * the provider-test runner); otherwise they skip.
 */
export function describeRedisProvider(
  envFlag: string,
  name: string,
  suite: () => void,
): void {
  const providerEnabled = process.env[envFlag] === '1';
  (providerEnabled ? describe : describe.skip)(name, () => {
    vi.setConfig({ hookTimeout: 30_000, testTimeout: 30_000 });
    suite();
  });
}

export function createRedisProviderClient(
  config: Readonly<{ url: string; token: string }>,
): Redis {
  return new Redis({
    ...config,
    retry: { retries: 0 },
    signal: () => AbortSignal.timeout(5_000),
    enableAutoPipelining: false,
    enableTelemetry: false,
  });
}

export async function assertRedisKeysCleaned(
  redis: Redis,
  keys: readonly string[],
  label: string,
): Promise<void> {
  try {
    await Promise.all(keys.map((key) => redis.del(key)));
    const remaining = await redis.exists(...keys);
    if (remaining !== 0) throw new Error('Provider test keys remain');
  } catch (error) {
    throw new Error(`Redis provider cleanup failed for ${label}`, { cause: error });
  }
}
