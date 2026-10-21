import { errors } from '@upstash/redis';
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

function envelope(data: unknown): string {
  return JSON.stringify({ schemaVersion: 1, data });
}

function createFixture(response: unknown) {
  const evaluate = vi.fn<(keys: string[], args: string[]) => Promise<unknown>>(async () => {
    if (response instanceof Error) throw response;
    return response;
  });
  const redis: ArtifactRedisBoundary = {
    createScript: () => ({ eval: evaluate }),
  };
  const authority = createRedisArtifactDownloadAuthority({
    environment: 'preview',
    redis,
  });
  return { evaluate, authority };
}

describe('artifact download Redis adapter', () => {
  it('passes the policy-scoped consumer key to the limiter', async () => {
    const fixture = createFixture(envelope({ kind: 'allowed' }));

    await expect(fixture.authority.limiter.admit(identifier)).resolves.toEqual({
      allowed: true,
    });
    expect(fixture.evaluate).toHaveBeenCalledWith(
      [`workshop:artifact-download:v1:preview:limiter:${identifier}`],
      [],
    );
  });

  it('returns a canonical retry delay and rejects script failures or future envelopes', async () => {
    const limited = createFixture(envelope({
      kind: 'rate_limited',
      retryAfterSeconds: 2,
    }));
    await expect(limited.authority.limiter.admit(identifier)).resolves.toEqual({
      allowed: false,
      retryAfterSeconds: 2,
    });

    const unavailable = createFixture(envelope({ kind: 'failure' }));
    await expect(unavailable.authority.limiter.admit(identifier))
      .rejects.toThrow('limiter is unavailable');

    const future = createFixture(JSON.stringify({
      schemaVersion: 2,
      data: { kind: 'allowed' },
    }));
    await expect(future.authority.limiter.admit(identifier)).rejects.toThrow();
  });

  it('passes an artifact identity and Beijing day to the counting authority', async () => {
    const fixture = createFixture(envelope({ kind: 'counted', redisNowMs, downloadCount: 7 }));
    const result = await fixture.authority.counts.record({
      identifier,
      packageId,
      version: '1.2.3',
      artifactSha256,
      now,
    });

    expect(result).toEqual({ counted: true, downloadCount: 7 });
    // The fixture's Beijing date, 2026-07-24, is day 20658 since 1970-01-01.
    expect(fixture.evaluate).toHaveBeenCalledWith(
      [
        'workshop:artifact-download:v1:preview:dedupe:20658:ca27be146480492eb4f11bd5f4ec534d484c5742502df1f0709ae2500a4bcca1',
        'workshop:artifact-download:v1:preview:counts',
      ],
      ['20658', packageId],
    );
  });

  it('preserves rejected limiter facts without including the consumer identity', async () => {
    const fixture = createFixture(envelope({ kind: 'failure', reason: 'invalid_ttl', count: 2, ttl: -1 }));
    const error = await fixture.authority.limiter.admit(identifier).catch((caught: unknown) => caught);
    expect(error).toMatchObject({
      diagnostics: {
        provider: 'redis', environment: 'preview', operation: 'artifact_consumer_limit',
        reason: 'invalid_ttl', count: 2, ttl: -1, limit: 120, windowSeconds: 60,
      },
    });
    expect(JSON.stringify(error)).not.toContain(identifier);
  });

  it('decodes a duplicate issuance result with its unchanged aggregate count', async () => {
    const fixture = createFixture(envelope({ kind: 'duplicate', redisNowMs, downloadCount: 7 }));
    await expect(fixture.authority.counts.record({
      identifier,
      packageId,
      version: '1.2.3',
      artifactSha256,
      now,
    })).resolves.toEqual({ counted: false, downloadCount: 7 });
  });

  it('fails closed on authority transport errors without retrying the issuance event', async () => {
    const fixture = createFixture(new Error('transport failed'));
    await expect(fixture.authority.counts.record({
      identifier,
      packageId,
      version: '1.2.3',
      artifactSha256,
      now,
    })).rejects.toThrow('transport failed');
    expect(fixture.evaluate).toHaveBeenCalledOnce();
  });

  it('decodes a canonical snapshot and rejects duplicate or future package facts', async () => {
    const valid = createFixture(envelope({
      kind: 'snapshot',
      redisNowMs,
      counts: [[packageId, '9']],
    }));
    const snapshot = await valid.authority.counts.readSnapshot();
    expect(snapshot.asOf).toBe(now.toISOString());
    expect([...snapshot.counts]).toEqual([[packageId, 9]]);
    expect(valid.evaluate).toHaveBeenCalledWith(
      ['workshop:artifact-download:v1:preview:counts'],
      [],
    );

    const duplicate = createFixture(envelope({
      kind: 'snapshot',
      redisNowMs,
      counts: [[packageId, 1], [packageId, 2]],
    }));
    await expect(duplicate.authority.counts.readSnapshot())
      .rejects.toMatchObject({
        message: expect.stringContaining('duplicate packages'),
        code: 'WORKSHOP_ARTIFACT_REDIS_SNAPSHOT_INVALID',
      });

    const future = createFixture(JSON.stringify({
      schemaVersion: 2,
      data: { kind: 'snapshot', redisNowMs, counts: [] },
    }));
    await expect(future.authority.counts.readSnapshot()).rejects.toThrow();
  });

  it.each([null, '{private provider response'])('classifies undecodable snapshot responses', async (response) => {
    const fixture = createFixture(response);

    await expect(fixture.authority.counts.readSnapshot()).rejects.toMatchObject({
      code: 'WORKSHOP_ARTIFACT_REDIS_RESPONSE_INVALID',
    });
  });

  it('distinguishes a script rejection from an invalid snapshot timestamp', async () => {
    const rejected = createFixture(envelope({ kind: 'failure' }));
    await expect(rejected.authority.counts.readSnapshot()).rejects.toMatchObject({
      code: 'WORKSHOP_ARTIFACT_REDIS_SNAPSHOT_REJECTED',
    });

    const invalid = createFixture(envelope({
      kind: 'snapshot',
      redisNowMs: Number.MAX_SAFE_INTEGER,
      counts: [],
    }));
    await expect(invalid.authority.counts.readSnapshot()).rejects.toMatchObject({
      name: 'RangeError',
      code: 'WORKSHOP_ARTIFACT_REDIS_SNAPSHOT_INVALID',
    });
  });

  it('preserves snapshot transport errors and their codes without retrying', async () => {
    const error = Object.assign(new Error('private transport failure'), { code: 'ECONNRESET' });
    const fixture = createFixture(error);

    await expect(fixture.authority.counts.readSnapshot()).rejects.toBe(error);
    expect(fixture.evaluate).toHaveBeenCalledOnce();
  });

  it.each([
    [new errors.UpstashError('private provider detail and command'), 'WORKSHOP_ARTIFACT_REDIS_PROVIDER_FAILED'],
    [new errors.UpstashJSONParseError('private response body'), 'WORKSHOP_ARTIFACT_REDIS_RESPONSE_INVALID'],
  ])('classifies typed provider failures while preserving their identity', async (error, code) => {
    const fixture = createFixture(error);

    await expect(fixture.authority.counts.readSnapshot()).rejects.toBe(error);
    expect(error).toMatchObject({ code });
    expect(fixture.evaluate).toHaveBeenCalledOnce();
  });

  it('classifies the SDK request deadline consistently with the complete read deadline', async () => {
    const fixture = createFixture(new DOMException('private request detail', 'TimeoutError'));

    await expect(fixture.authority.counts.readSnapshot()).rejects.toMatchObject({
      code: 'WORKSHOP_ARTIFACT_REDIS_TIMEOUT',
    });
    expect(fixture.evaluate).toHaveBeenCalledOnce();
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
