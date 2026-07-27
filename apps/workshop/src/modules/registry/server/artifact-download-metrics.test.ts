import { createHash } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';

import {
  createRedisArtifactDownloadAuthority,
  probeArtifactRedisReadinessFromClient,
  type ArtifactRedisBoundary,
} from './artifact-download-metrics';

const identifier = 'a'.repeat(64);
const packageId = `mod:pub_v1_${'b'.repeat(32)}.metrics`;
const artifactSha256 = 'c'.repeat(64);
const now = new Date('2026-07-24T15:59:59.250+08:00');
const redisNowMs = now.getTime();

type Script = Readonly<{
  source: string;
  eval: ReturnType<typeof vi.fn<(keys: string[], args: string[]) => Promise<unknown>>>;
}>;

function createBoundary(
  responses: readonly unknown[],
): Readonly<{ boundary: ArtifactRedisBoundary; scripts: Script[] }> {
  const scripts: Script[] = [];
  const boundary: ArtifactRedisBoundary = {
    createScript(source) {
      const index = scripts.length;
      const evaluate = vi.fn(async () => {
        const response = responses[index];
        if (response instanceof Error) throw response;
        return response;
      });
      scripts.push({ source, eval: evaluate });
      return { eval: evaluate };
    },
  };
  return { boundary, scripts };
}

function envelope(data: unknown): string {
  return JSON.stringify({ schemaVersion: 1, data });
}

function createFixture(responses: readonly unknown[]) {
  const fixture = createBoundary(responses);
  const authority = createRedisArtifactDownloadAuthority({
    environment: 'preview',
    redis: fixture.boundary,
  });
  return { ...fixture, authority };
}

describe('artifact download Redis authority', () => {
  it('uses one policy-scoped limiter key for GET and HEAD callers', async () => {
    const fixture = createFixture([
      envelope({ kind: 'allowed' }),
      envelope({ kind: 'failure' }),
      envelope({ kind: 'failure' }),
    ]);

    await expect(fixture.authority.limiter.admit(identifier)).resolves.toEqual({
      allowed: true,
    });
    expect(fixture.scripts[0]?.eval).toHaveBeenCalledWith(
      [`workshop:artifact-download:v1:preview:limiter:${identifier}`],
      [],
    );
    expect(fixture.scripts[0]?.source).toContain('redis.call("INCR", KEYS[1])');
    expect(fixture.scripts[0]?.source).toContain(
      'redis.call("EXPIRE", KEYS[1], 60)',
    );
    expect(fixture.scripts[0]?.source).toContain('count > 120');
  });

  it('returns a canonical retry delay and rejects script failures or future envelopes', async () => {
    const limited = createFixture([
      envelope({
        kind: 'rate_limited',
        retryAfterSeconds: 2,
      }),
      envelope({ kind: 'failure' }),
      envelope({ kind: 'failure' }),
    ]);
    await expect(limited.authority.limiter.admit(identifier)).resolves.toEqual({
      allowed: false,
      retryAfterSeconds: 2,
    });

    const unavailable = createFixture([
      envelope({ kind: 'failure' }),
      envelope({ kind: 'failure' }),
      envelope({ kind: 'failure' }),
    ]);
    await expect(unavailable.authority.limiter.admit(identifier))
      .rejects.toThrow('limiter is unavailable');

    const future = createFixture([
      JSON.stringify({
        schemaVersion: 2,
        data: { kind: 'allowed' },
      }),
      envelope({ kind: 'failure' }),
      envelope({ kind: 'failure' }),
    ]);
    await expect(future.authority.limiter.admit(identifier)).rejects.toThrow();
  });

  it('atomically deduplicates one exact artifact per Beijing day', async () => {
    const fixture = createFixture([
      envelope({ kind: 'failure' }),
      envelope({ kind: 'counted', redisNowMs, downloadCount: 7 }),
      envelope({ kind: 'failure' }),
    ]);
    const result = await fixture.authority.counts.record({
      identifier,
      packageId,
      version: '1.2.3',
      artifactSha256,
      now,
    });

    expect(result).toEqual({ counted: true, downloadCount: 7 });
    const beijingDay = Math.floor((now.getTime() + 28_800_000) / 86_400_000);
    const eventIdentity = createHash('sha256').update([
      identifier,
      packageId,
      '1.2.3',
      artifactSha256,
      String(beijingDay),
    ].join('\0'), 'utf8').digest('hex');
    expect(fixture.scripts[1]?.eval).toHaveBeenCalledWith(
      [
        `workshop:artifact-download:v1:preview:dedupe:${beijingDay}:${eventIdentity}`,
        'workshop:artifact-download:v1:preview:counts',
      ],
      [String(beijingDay), packageId],
    );
    expect(fixture.scripts[1]?.source).toContain(
      'redis.call("SET", KEYS[1], "1", "PX", ttl)',
    );
    expect(fixture.scripts[1]?.source).toContain(
      'redis.call("HSET", KEYS[2], ARGV[2], old + 1)',
    );
  });

  it('reports duplicate issuance without adding a second aggregate count', async () => {
    const fixture = createFixture([
      envelope({ kind: 'failure' }),
      envelope({ kind: 'duplicate', redisNowMs, downloadCount: 7 }),
      envelope({ kind: 'failure' }),
    ]);
    await expect(fixture.authority.counts.record({
      identifier,
      packageId,
      version: '1.2.3',
      artifactSha256,
      now,
    })).resolves.toEqual({ counted: false, downloadCount: 7 });
  });

  it('fails closed on authority transport errors without retrying the issuance event', async () => {
    const fixture = createFixture([
      envelope({ kind: 'failure' }),
      new Error('transport failed'),
      envelope({ kind: 'failure' }),
    ]);
    await expect(fixture.authority.counts.record({
      identifier,
      packageId,
      version: '1.2.3',
      artifactSha256,
      now,
    })).rejects.toThrow('transport failed');
    expect(fixture.scripts[1]?.eval).toHaveBeenCalledOnce();
  });

  it('decodes a canonical snapshot and rejects duplicate or future package facts', async () => {
    const valid = createFixture([
      envelope({ kind: 'failure' }),
      envelope({ kind: 'failure' }),
      envelope({
        kind: 'snapshot',
        redisNowMs,
        counts: [[packageId, '9']],
      }),
    ]);
    const snapshot = await valid.authority.counts.readSnapshot();
    expect(snapshot.asOf).toBe(now.toISOString());
    expect([...snapshot.counts]).toEqual([[packageId, 9]]);

    const duplicate = createFixture([
      envelope({ kind: 'failure' }),
      envelope({ kind: 'failure' }),
      envelope({
        kind: 'snapshot',
        redisNowMs,
        counts: [[packageId, 1], [packageId, 2]],
      }),
    ]);
    await expect(duplicate.authority.counts.readSnapshot())
      .rejects.toThrow('duplicate packages');

    const future = createFixture([
      envelope({ kind: 'failure' }),
      envelope({ kind: 'failure' }),
      JSON.stringify({
        schemaVersion: 2,
        data: { kind: 'snapshot', redisNowMs, counts: [] },
      }),
    ]);
    await expect(future.authority.counts.readSnapshot()).rejects.toThrow();
  });
});

describe('artifact Redis readiness', () => {
  it('accepts only the provider PONG response', async () => {
    const ping = vi.fn().mockResolvedValueOnce('PONG');

    await expect(probeArtifactRedisReadinessFromClient(
      { ping },
    )).resolves.toBeUndefined();
    expect(ping).toHaveBeenCalledOnce();

    ping.mockResolvedValueOnce('unexpected');
    await expect(probeArtifactRedisReadinessFromClient(
      { ping },
    )).rejects.toThrow('Artifact Redis readiness response is invalid');
  });
});
