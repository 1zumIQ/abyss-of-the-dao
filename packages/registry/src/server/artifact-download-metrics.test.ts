import { createUpstashRedisStore } from '@daoyuan/redis/server';
import { describe, expect, it, vi } from 'vitest';

import {
  createRedisArtifactDownloadCounts,
} from './artifact-download-metrics';

const identifier = 'a'.repeat(64);
const packageId = `mod:pub_v1_${'b'.repeat(32)}.metrics`;
const artifactSha256 = 'c'.repeat(64);
const now = new Date('2026-07-24T15:59:59.250+08:00');
const redisNowMs = now.getTime();

const input = { identifier, packageId, version: '1.2.3', artifactSha256, now };

function envelope(data: unknown, schemaVersion = 1): string {
  return JSON.stringify({ schemaVersion, data });
}

function createFixture(response: unknown) {
  const evaluate = vi.fn<(keys: readonly string[], args: readonly string[], flags: string) => Promise<unknown>>(async () => {
    if (response instanceof Error) throw response;
    return response;
  });
  const counts = createRedisArtifactDownloadCounts({
    environment: 'preview',
    redis: {
      runOperation: (operation) => operation(),
      createScript: (source) => ({
        execute: (keys, args) => evaluate(keys, args, source.split('\n', 1)[0]!),
      }),
    },
  });
  return { evaluate, counts };
}

describe('artifact download Redis adapter', () => {
  it('passes an artifact identity and Beijing day to the counting authority', async () => {
    const fixture = createFixture(envelope({ kind: 'success' }, 2));
    await fixture.counts.record(input);

    // The fixture's Beijing date, 2026-07-24, is day 20658 since 1970-01-01.
    expect(fixture.evaluate).toHaveBeenCalledWith(
      [
        'workshop:artifact-download:v1:preview:dedupe:20658:ca27be146480492eb4f11bd5f4ec534d484c5742502df1f0709ae2500a4bcca1',
        'workshop:artifact-download:v1:preview:counts',
      ],
      ['20658', packageId],
      '#!lua flags=allow-key-locking',
    );
  });

  it('shares the original deadline on rollover and uses the same marker as a new-day issuance', async ({ onTestFinished }) => {
    // The Redis endpoint is already on July 25 in Beijing. Remember each accepted marker.
    const markers = new Set<string>();
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const [, , , marker, , day] = JSON.parse(String(init?.body)) as string[];
      if (day !== '20659') return Response.json({ result: envelope({ kind: 'day-mismatch', day: 20659 }, 2) });
      markers.add(marker!);
      return Response.json({ result: envelope({ kind: 'success' }, 2) });
    });
    onTestFinished(() => fetch.mockRestore());
    const counts = createRedisArtifactDownloadCounts({
      environment: 'preview',
      redis: createUpstashRedisStore({
        url: 'https://redis.example', token: 'test-token', failurePhasePrefix: 'test.redis',
        operationDeadlineMs: 10_000, retry: { retries: 0 }, automaticDeserialization: false,
        enableAutoPipelining: false, enableTelemetry: false,
      }),
    });

    await counts.record({ ...input, now: new Date('2026-07-24T23:59:59.832+08:00') });
    await counts.record({ ...input, now: new Date('2026-07-25T00:00:00.100+08:00') });

    expect([...markers]).toEqual([
      'workshop:artifact-download:v1:preview:dedupe:20659:31e34e31c2413596ebaf6d0ea32ced00182e1e01068f48cc6b2809d0dc73a2f3',
    ]);
    const signals = fetch.mock.calls.map(([, init]) => init?.signal);
    expect(signals).toHaveLength(3);
    expect(signals[0]).toBeInstanceOf(AbortSignal);
    expect(signals[1]).toBe(signals[0]);
    expect(signals[2]).not.toBe(signals[0]);
  });

  it.each(['corrupt-marker', 'invalid-count'])('fails closed on %s without retrying', async (reason) => {
    const fixture = createFixture(envelope({ kind: 'failure', reason }, 2));
    await expect(fixture.counts.record(input)).rejects.toMatchObject({ reason });
    expect(fixture.evaluate).toHaveBeenCalledOnce();
  });

  it('fails closed if the authoritative day changes again on retry', async () => {
    const fixture = createFixture(envelope({ kind: 'day-mismatch', day: 20660 }, 2));
    fixture.evaluate.mockResolvedValueOnce(envelope({ kind: 'day-mismatch', day: 20659 }, 2));
    await expect(fixture.counts.record(input)).rejects.toMatchObject({ reason: 'day-mismatch' });
    expect(fixture.evaluate).toHaveBeenCalledTimes(2);
  });

  it.each([
    [new Error('transport failed'), { name: 'Error' }],
    [new DOMException('deadline expired', 'TimeoutError'), { name: 'TimeoutError' }],
    [envelope({ kind: 'day-mismatch' }, 2), { name: 'ZodError' }],
    [envelope({ kind: 'day-mismatch', day: 20658 }, 2), { reason: 'day-mismatch' }],
  ])('does not replay an ambiguous count outcome (%#)', async (response, error) => {
    const fixture = createFixture(response);
    await expect(fixture.counts.record(input)).rejects.toMatchObject(error);
    expect(fixture.evaluate).toHaveBeenCalledOnce();
  });

  it.each([
    { counts: [], expected: [] },
    { counts: [[packageId, '9']], expected: [[packageId, 9]] },
  ])('decodes a key-locked read-only snapshot with $counts', async ({ counts, expected }) => {
    const fixture = createFixture(envelope({ kind: 'snapshot', redisNowMs, counts }));
    const snapshot = await fixture.counts.readSnapshot();
    expect(snapshot.asOf).toBe(now.toISOString());
    expect([...snapshot.counts]).toEqual(expected);
    expect(fixture.evaluate).toHaveBeenCalledWith(
      ['workshop:artifact-download:v1:preview:counts'], [], '#!lua flags=no-writes,allow-key-locking',
    );
  });

  it('rejects duplicate or future package facts', async () => {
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
