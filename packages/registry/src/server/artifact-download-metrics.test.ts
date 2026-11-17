import type { RedisScriptRunner } from '@daoyuan/redis/server';
import { describe, expect, it, vi } from 'vitest';

import {
  createRedisArtifactDownloadCounts,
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
  const evaluate = vi.fn<(keys: readonly string[], args: readonly string[]) => Promise<unknown>>(async () => {
    if (response instanceof Error) throw response;
    return response;
  });
  const redis: RedisScriptRunner = {
    createScript: () => ({ execute: evaluate }),
  };
  const counts = createRedisArtifactDownloadCounts({
    environment: 'preview',
    redis,
  });
  return { evaluate, counts };
}

describe('artifact download Redis adapter', () => {
  it('passes an artifact identity and Beijing day to the counting authority', async () => {
    const fixture = createFixture(envelope({ kind: 'success' }));
    await fixture.counts.record({
      identifier,
      packageId,
      version: '1.2.3',
      artifactSha256,
      now,
    });

    // The fixture's Beijing date, 2026-07-24, is day 20658 since 1970-01-01.
    expect(fixture.evaluate).toHaveBeenCalledWith(
      [
        'workshop:artifact-download:v1:preview:dedupe:20658:ca27be146480492eb4f11bd5f4ec534d484c5742502df1f0709ae2500a4bcca1',
        'workshop:artifact-download:v1:preview:counts',
      ],
      ['20658', packageId],
    );
  });

  it('fails closed when the counting script rejects the issuance event', async () => {
    const fixture = createFixture(envelope({ kind: 'failure' }));
    // A rejected issuance carries no code; this message is its only identity.
    await expect(fixture.counts.record({
      identifier,
      packageId,
      version: '1.2.3',
      artifactSha256,
      now,
    })).rejects.toThrow('Artifact download count authority is unavailable');
  });

  it('fails closed on authority transport errors without retrying the issuance event', async () => {
    const transportError = new Error('transport failed');
    const fixture = createFixture(transportError);
    await expect(fixture.counts.record({
      identifier,
      packageId,
      version: '1.2.3',
      artifactSha256,
      now,
    })).rejects.toBe(transportError);
    expect(fixture.evaluate).toHaveBeenCalledOnce();
  });

  it('decodes a canonical snapshot and rejects duplicate or future package facts', async () => {
    const valid = createFixture(envelope({
      kind: 'snapshot',
      redisNowMs,
      counts: [[packageId, '9']],
    }));
    const snapshot = await valid.counts.readSnapshot();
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
    await expect(duplicate.counts.readSnapshot())
      .rejects.toMatchObject({
        name: 'TypeError',
        code: 'WORKSHOP_ARTIFACT_REDIS_SNAPSHOT_INVALID',
      });

    const future = createFixture(JSON.stringify({
      schemaVersion: 2,
      data: { kind: 'snapshot', redisNowMs, counts: [] },
    }));
    await expect(future.counts.readSnapshot()).rejects.toMatchObject({
      name: 'ZodError',
      issues: expect.arrayContaining([expect.objectContaining({ path: ['schemaVersion'] })]),
    });
  });

  it.each([null, '{private provider response'])('classifies undecodable snapshot responses', async (response) => {
    const fixture = createFixture(response);

    await expect(fixture.counts.readSnapshot()).rejects.toMatchObject({
      code: 'WORKSHOP_ARTIFACT_REDIS_RESPONSE_INVALID',
    });
  });

  it('distinguishes a script rejection from an invalid snapshot timestamp', async () => {
    const rejected = createFixture(envelope({ kind: 'failure' }));
    await expect(rejected.counts.readSnapshot()).rejects.toMatchObject({
      code: 'WORKSHOP_ARTIFACT_REDIS_SNAPSHOT_REJECTED',
    });

    const invalid = createFixture(envelope({
      kind: 'snapshot',
      redisNowMs: Number.MAX_SAFE_INTEGER,
      counts: [],
    }));
    await expect(invalid.counts.readSnapshot()).rejects.toMatchObject({
      name: 'RangeError',
      code: 'WORKSHOP_ARTIFACT_REDIS_SNAPSHOT_INVALID',
    });
  });

  it('preserves snapshot transport errors and their codes without retrying', async () => {
    const error = Object.assign(new Error('private transport failure'), { code: 'ECONNRESET' });
    const fixture = createFixture(error);

    await expect(fixture.counts.readSnapshot()).rejects.toBe(error);
    expect(fixture.evaluate).toHaveBeenCalledOnce();
  });

  it.each([
    [Object.assign(new Error('private provider detail and command'), { name: 'UpstashError' }), 'WORKSHOP_ARTIFACT_REDIS_PROVIDER_FAILED'],
    [Object.assign(new Error('private response body'), { name: 'UpstashJSONParseError' }), 'WORKSHOP_ARTIFACT_REDIS_RESPONSE_INVALID'],
  ])('classifies typed provider failures while preserving their identity', async (error, code) => {
    const fixture = createFixture(error);

    await expect(fixture.counts.readSnapshot()).rejects.toBe(error);
    expect(error).toMatchObject({ code });
    expect(fixture.evaluate).toHaveBeenCalledOnce();
  });

  it('classifies the SDK request deadline consistently with the complete read deadline', async () => {
    const fixture = createFixture(new DOMException('private request detail', 'TimeoutError'));

    await expect(fixture.counts.readSnapshot()).rejects.toMatchObject({
      code: 'WORKSHOP_ARTIFACT_REDIS_TIMEOUT',
    });
    expect(fixture.evaluate).toHaveBeenCalledOnce();
  });
});
