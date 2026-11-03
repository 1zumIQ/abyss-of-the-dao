import { registryArtifactDownloadApiPath } from '@daoyuan/domain/registry/artifact-download';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { runFailurePhase, serializeFailure } from '@daoyuan/monitoring/failure-phase';
import { MaterializedRegistryReadError } from '@daoyuan/registry/server/materialized/registry-reader';

import { createWorkshopPrivateArtifactHttpHandlers } from './private-artifact-handler';
import {
  WorkshopRegistryError,
} from '@daoyuan/registry/domain';
import { createSanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';
import { sanitizeWorkshopSentryEvent } from '@daoyuan/workshop-observability/failure';

import { createArtifactDownloadService, createRedisArtifactDownloadAuthority } from '@daoyuan/registry/server/artifact-download-runtime';

const input = { packageId: `mod:pub_v1_${'a'.repeat(32)}.download`, version: '1.0.0' };
const fact = {
  ...input,
  packageRecordId: '01900000-0000-7000-8000-000000000000',
  environment: 'production' as const,
  storeIdentity: 'workshop-blob-private' as const,
  pathname: 'private-artifact-secret',
  etag: 'private-etag',
  signingKeyId: 'production-v1',
  artifact: { sha256: 'b'.repeat(64), byteLength: 2048, mediaType: 'application/vnd.daoyuan.dymod+zip' as const },
};
const now = Date.parse('2026-09-13T14:00:00Z');
const signed = { url: 'https://private.example/artifact?token=secret', validUntil: new Date(now + 300_000).toISOString() };

function fixture() {
  const loadAdmission = vi.fn(async () => ({ ...input, artifact: fact.artifact }));
  const loadPrivateFact = vi.fn(async (): Promise<typeof fact | null> => fact);
  const signer = vi.fn(async () => signed);
  const record = vi.fn(async () => ({ counted: true, downloadCount: 1 }));
  const admit = vi.fn(async () => ({ allowed: true as const }));
  const service = createArtifactDownloadService({
    loadAdmission, loadPrivateFact, signer,
    counts: { record, readSnapshot: async () => ({ asOf: new Date(now).toISOString(), counts: new Map() }) },
    now: () => now,
  });
  const failures: NonNullable<ReturnType<typeof createSanitizedWorkshopFailure>>[] = [];
  const exceptions: unknown[] = [];
  installWorkshopFailureReporter((error, context) => {
    exceptions.push(serializeFailure(error));
    const failure = createSanitizedWorkshopFailure(error, 'cloudflare-worker', context, 'production');
    if (failure) failures.push(failure);
    return failure;
  });
  const handlers = createWorkshopPrivateArtifactHttpHandlers({
    environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
    authenticate: async () => ({ kind: 'authenticated', principal: { identifier: 'c'.repeat(64), transport: 'cookie' } }),
    limiter: { admit }, service,
  });
  const request = (method: 'GET' | 'HEAD' = 'GET') => handlers[method](
    new Request(`https://daoyuan.example${registryArtifactDownloadApiPath(input.packageId, input.version)}`, { method }),
    Promise.resolve(input),
  );
  return { request, failures, exceptions, loadAdmission, loadPrivateFact, signer, record, admit };
}

afterEach(() => {
  installWorkshopFailureReporter(() => undefined);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('download failure diagnostics at the HTTP boundary', () => {
  it.each(['limiter', 'file-check', 'signing', 'counting'] as const)(
    'reports only safe classification and elapsed time for %s failures', async (phase) => {
      let clock = 0;
      vi.spyOn(performance, 'now').mockImplementation(() => (clock += 25));
      const f = fixture();
      const operation = { limiter: f.admit, 'file-check': f.loadPrivateFact, signing: f.signer, counting: f.record }[phase];
      operation.mockRejectedValueOnce(new Error('token=secret private-artifact-secret', {
        cause: { url: signed.url },
      }));
      const response = await f.request();
      expect(response.status).toBe(503);
      expect(response.headers.get('Retry-After')).toBe('5');
      expect(f.failures).toHaveLength(1);
      expect(response.headers.get('X-Workshop-Failure-Id')).toBe(f.failures[0]!.failureId);
      expect(f.failures[0]!.error).toEqual({
        kind: 'ArtifactDownloadStepError', phase, classification: 'operation-failed', durationMs: 25,
      });
      expect(f.exceptions[0]).toMatchObject({
        properties: { diagnostics: input },
        cause: { message: 'token=secret private-artifact-secret' },
      });
      expect(JSON.stringify(f.exceptions[0])).not.toContain('c'.repeat(64));
      if (phase === 'limiter') {
        expect(f.exceptions[0]).toMatchObject({
          properties: { diagnostics: { method: 'GET', consumerTransport: 'cookie' } },
        });
      }
      const sentry = sanitizeWorkshopSentryEvent({ type: undefined, contexts: { workshop: f.failures[0]! } }, {});
      expect(sentry?.contexts?.workshop).toEqual(f.failures[0]);
      expect(JSON.stringify(sentry)).not.toMatch(/token=secret|private-artifact-secret|private\.example/u);
      expect(await response.text()).not.toMatch(/durationMs|phase|token=secret/u);
    },
  );

  it('distinguishes owned Redis timeouts from validation failures', async () => {
    const f = fixture();
    vi.useFakeTimers();
    const authority = createRedisArtifactDownloadAuthority({
      environment: 'production',
      redis: { createScript: () => ({ eval: () => new Promise(() => undefined) }) },
    });
    f.admit.mockImplementationOnce(async () => {
      await authority.limiter.admit('c'.repeat(64));
      return { allowed: true };
    });
    const pending = f.request();
    await vi.advanceTimersByTimeAsync(10_001);
    expect((await pending).status).toBe(503);
    expect(f.failures[0]!.error.classification).toBe('timeout');
    f.loadPrivateFact.mockRejectedValueOnce(z.string().safeParse(42).error);
    await f.request();
    expect(f.failures[1]!.error).toMatchObject({ phase: 'file-check', classification: 'invalid-data' });
  });

  it('classifies an Upstash request-signal timeout as an owned Redis timeout', async () => {
    const f = fixture();
    const authority = createRedisArtifactDownloadAuthority({
      environment: 'production',
      redis: { createScript: () => ({
        eval: () => Promise.reject(new DOMException('expired', 'TimeoutError')),
      }) },
    });
    f.admit.mockImplementationOnce(async () => {
      await authority.limiter.admit('c'.repeat(64));
      return { allowed: true };
    });

    expect((await f.request()).status).toBe(503);
    expect(f.failures[0]!.error).toMatchObject({
      phase: 'limiter',
      classification: 'timeout',
    });
  });

  it.each([
    ['WORKSHOP_REGISTRY_OBJECT_TIMEOUT', 'Registry object deadline exceeded', 'timeout'],
    ['WORKSHOP_BLOB_BODY_TIMEOUT', 'Workshop Blob body timed out', 'timeout'],
    ['WORKSHOP_REGISTRY_OBJECT_UNAVAILABLE', 'Registry object unavailable', 'operation-failed'],
  ] as const)('classifies a materialized Registry read carrying %s', async (code, message, classification) => {
    const f = fixture();
    f.loadAdmission.mockImplementationOnce(() => runFailurePhase('registry_index_read', async () => {
      throw Object.assign(new TypeError(message), { code });
    }).catch((cause: unknown) => {
      throw new MaterializedRegistryReadError({ cause });
    }));

    expect((await f.request()).status).toBe(503);
    expect(f.failures[0]!.error).toMatchObject({ phase: 'file-check', classification });
    expect(f.loadPrivateFact).not.toHaveBeenCalled();
    expect(f.signer).not.toHaveBeenCalled();
  });

  it('preserves a missing release as 404 and reports HEAD file-check failures without issuing a download', async () => {
    const f = fixture();
    f.loadAdmission.mockRejectedValueOnce(new WorkshopRegistryError('RELEASE_NOT_FOUND', 'private detail'));
    expect((await f.request()).status).toBe(404);
    f.loadPrivateFact.mockResolvedValueOnce(null);
    const response = await f.request('HEAD');
    expect(response.status).toBe(503);
    expect(f.failures[1]!.error.phase).toBe('file-check');
    expect(f.signer).not.toHaveBeenCalled();
    expect(f.record).not.toHaveBeenCalled();
  });

  it('does not return a signed URL when counting fails and preserves successful issuance', async () => {
    const f = fixture();
    f.record.mockRejectedValueOnce(new Error('private provider detail'));
    const failed = await f.request();
    expect(failed.status).toBe(503);
    expect(await failed.text()).not.toContain(signed.url);
    expect(f.failures[0]!.error).toMatchObject({ phase: 'counting', classification: 'operation-failed' });
    const success = await f.request();
    expect(success.status).toBe(200);
    expect(await success.json()).toMatchObject({ data: { download: signed } });
    expect(f.failures).toHaveLength(1);
  });
});
