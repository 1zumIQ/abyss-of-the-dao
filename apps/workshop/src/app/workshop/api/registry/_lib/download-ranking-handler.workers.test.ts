import * as Sentry from '@sentry/cloudflare';
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { registryPackageDownloadCountApiPath } from '@daoyuan/registry/domain';
import { createRedisArtifactDownloadCounts } from '@daoyuan/registry/server/artifact-download-metrics';
import { createDownloadRankingService } from '@daoyuan/registry/server/download-rankings';
import { createWorkshopMaterializedRegistryRuntime } from '@daoyuan/registry/server/materialized/read-runtime';
import { resolveWorkshopMaterializedRegistryConfiguration } from '@/platform/registry/materialized-runtime';
import { readWorkshopFailureId } from '@daoyuan/workshop-observability/support';
import {
  registerWorkshopObservability,
  workshopCloudflareSentryOptions,
} from '@/platform/providers/cloudflare/observability-server';
import { createWorkshopBlobReadPlatform } from '#workshop/provider/blob-read';

import { recordWorkflowSentryEvents } from '../../../../../../tooling/testing/workflow-sentry-transport';
import { createDownloadRankingHttpHandlers } from './download-ranking-handler';

type RecordedException = Readonly<{ name?: string; message?: string; stack?: string }>;
type TraceRecord = {
  name: string;
  parent?: string;
  ended: boolean;
  status?: { code: 'error' };
  exception?: RecordedException;
};
const traceState = vi.hoisted(() => ({ spans: [] as TraceRecord[] }));

vi.mock('cloudflare:workers', async () => {
  // Native spans nest by async context; record each span's active parent.
  const { AsyncLocalStorage } = await import('node:async_hooks');
  const active = new AsyncLocalStorage<TraceRecord>();
  return {
    env: { DAOYUAN_ENVIRONMENT: 'preview' },
    tracing: {
      enterSpan(name: string, callback: (span: {
        setStatus(status: { code: 'error' }): void;
        recordException(exception: RecordedException): void;
      }) => Promise<unknown>): Promise<unknown> {
        const parent = active.getStore()?.name;
        const span: TraceRecord = { name, ...(parent === undefined ? {} : { parent }), ended: false };
        traceState.spans.push(span);
        return active.run(span, () => callback({
          setStatus(status) { span.status = status; },
          recordException(exception) { span.exception = exception; },
        }))
          .finally(() => { span.ended = true; });
      },
    },
  };
});

class R2Error extends Error {
  override readonly name = 'R2Error';

  constructor(message: string, readonly code: number, options?: ErrorOptions) {
    super(message, options);
  }
}

const rayId = 'a4d624afffca686e';
const packageId = `mod:pub_v1_${'a'.repeat(32)}.registry`;
const r2Config = Object.freeze({
  environment: 'preview',
  publicOrigin: 'https://workshop-content.example',
  accountId: 'a'.repeat(32),
  publicBucketName: 'daoyuan-workshop-preview-public',
  privateBucketName: 'daoyuan-workshop-preview-private',
  accessKeyId: 'r2-access-key-id',
  secretAccessKey: 'r2-secret-access-key',
} as const);
const registryDiagnostics = {
  trustDomain: 'preview',
  contentBaseUrl: `${r2Config.publicOrigin}/`,
  verifiedCacheEnabled: true,
  verifiedCacheEntries: 0,
  verifiedCacheBytes: 0,
};

beforeEach(() => { traceState.spans = []; });
afterEach(() => vi.restoreAllMocks());

/** Production composition from the private R2 binding to the count HTTP handler. */
function createPackageCountWorker(bucket: R2Bucket) {
  Object.assign(env, { WORKSHOP_PRIVATE_OBJECTS: bucket });
  const registry = createWorkshopMaterializedRegistryRuntime({
    configuration: resolveWorkshopMaterializedRegistryConfiguration({
      DAOYUAN_ENVIRONMENT: 'preview',
      DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN: r2Config.publicOrigin,
      DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY: JSON.stringify({
        schemaVersion: 1,
        data: {
          trustDomain: 'preview',
          keys: {
            'preview-registry-v1': {
              algorithm: 'Ed25519',
              format: 'raw',
              encoding: 'base64url',
              value: Buffer.alloc(32, 1).toString('base64url'),
            },
          },
        },
      }),
    }),
    fetch: vi.fn(),
    currentPointerStore: () => createWorkshopBlobReadPlatform(r2Config).privateStore,
  });
  const counts = createRedisArtifactDownloadCounts({
    environment: 'preview',
    redis: { createScript: () => ({ execute: vi.fn() }), runOperation: (operation) => operation() },
  });
  const handlers = createDownloadRankingHttpHandlers({
    environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
    service: createDownloadRankingService({
      environment: 'preview',
      readCurrent: registry.readCurrent,
      counts,
      cache: { get: async () => null, set: async () => undefined },
      background: { schedule: () => undefined },
    }),
  });
  // SDK 11 types the result as a handler or an entrypoint class; this one is a handler.
  return Sentry.withSentry<CloudflareEnv>(workshopCloudflareSentryOptions, {
    fetch(request) {
      registerWorkshopObservability();
      return handlers.packageCount(request, Promise.resolve({ packageId }));
    },
  } satisfies ExportedHandler<CloudflareEnv>) as ExportedHandler<CloudflareEnv>;
}

describe('Registry current-pointer failure diagnostics', () => {
  const requestFailure = new R2Error(
    'get: We encountered an internal error. Please try again. (10001)',
    10001,
    { cause: new TypeError('Network connection lost.') },
  );
  const bodyFailure = Object.assign(new TypeError('Network connection lost.'), { retryable: true });

  it.each([
    {
      stage: 'R2 request',
      phase: 'registry_current_read',
      classification: { classification: 'unknown' },
      bucket: { get: async () => { throw requestFailure; } },
      exception: [
        { name: 'R2Error', message: requestFailure.message, properties: { code: 10001 } },
        { name: 'TypeError', message: 'Network connection lost.' },
      ],
      spans: [],
    },
    {
      stage: 'body read',
      phase: 'registry_current_body_read',
      classification: { classification: 'provider_transient', retryable: true },
      bucket: {
        get: async (key: string) => ({
          key,
          size: 512,
          etag: 'current',
          uploaded: new Date('2026-10-20T07:00:00.000Z'),
          httpMetadata: { contentType: 'application/json' },
          body: new ReadableStream({ pull: (controller) => controller.error(bodyFailure) }),
        }),
      },
      exception: [
        { name: 'TypeError', message: 'Network connection lost.', properties: { retryable: true } },
      ],
      spans: [{
        name: 'registry_current_body_read', parent: 'registry_current_read', ended: true, status: { code: 'error' },
        exception: { name: 'TypeError', message: 'Network connection lost.', stack: expect.any(String) },
      }],
    },
  ])('correlates the original $stage failure across the log, Sentry, spans and an unchanged 503', async ({
    phase, classification, bucket, exception, spans,
  }) => {
    const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { events } = recordWorkflowSentryEvents();
    const waits: Promise<unknown>[] = [];
    const worker = createPackageCountWorker(bucket as unknown as R2Bucket);

    const response = await worker.fetch!(
      new Request(`https://daoyuan.example${registryPackageDownloadCountApiPath(packageId)}`, {
        headers: { 'cf-ray': rayId, cookie: 'private-cookie' },
      }) as Parameters<NonNullable<typeof worker.fetch>>[0],
      env,
      { waitUntil: (promise: Promise<unknown>) => waits.push(promise), passThroughOnException() {}, props: {} } as unknown as ExecutionContext,
    );
    await Promise.all(waits);

    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(await response.json()).toEqual({
      schemaVersion: 1,
      data: { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop Registry is temporarily unavailable' },
    });

    expect(output).toHaveBeenCalledOnce();
    const { exception: logged, invocation, ...failure } = JSON.parse(
      String(output.mock.calls[0]?.[0]),
    ) as Record<string, unknown> & { invocation?: { isolateId?: unknown } };
    expect(failure).toMatchObject({
      event: 'workshop.failure',
      failureId: readWorkshopFailureId(response.headers),
      requestId: rayId,
      environment: 'preview',
      runtime: 'cloudflare-worker',
      boundary: 'http',
      subsystem: 'registry',
      operation: 'get_package_count',
      httpStatus: 503,
      httpCode: 'SERVICE_UNAVAILABLE',
      error: { kind: 'UnknownFailure', phase, durationMs: expect.any(Number), ...classification },
    });
    // The public mapping keeps the original failure chain as its cause.
    expect(logged).toEqual({
      name: 'MaterializedRegistryReadError',
      message: 'Materialized Registry is unavailable',
      stack: expect.any(String),
      properties: { code: 'MATERIALIZED_REGISTRY_READ_FAILED', diagnostics: registryDiagnostics },
      cause: exception.reduceRight<object | undefined>((cause, entry) => ({
        ...entry, stack: expect.any(String), ...(cause === undefined ? {} : { cause }),
      }), undefined),
    });
    expect(String(output.mock.calls[0]?.[0])).not.toContain('private-cookie');

    await vi.waitFor(() => expect(events).toHaveLength(1));
    const [event] = events;
    expect(event?.exception?.values?.map(({ type, value }) => ({ type, value }))).toEqual([
      ...exception.map(({ name, message }) => ({ type: name, value: message })).reverse(),
      { type: 'MaterializedRegistryReadError', value: 'Materialized Registry is unavailable' },
    ]);
    for (const value of event?.exception?.values ?? []) {
      expect(value.stacktrace?.frames?.length).toBeGreaterThan(0);
    }
    expect(event?.tags).toMatchObject({
      'workshop.failure_id': failure.failureId,
      'workshop.request_id': rayId,
      'workshop.stage': phase,
      // The log record and the event name the same isolate.
      'daoyuan.isolate_id': invocation?.isolateId,
    });
    expect(invocation?.isolateId).toMatch(/^[0-9a-f]{16}$/u);
    expect(event?.contexts?.workshop).toEqual(failure);
    expect(event?.contexts?.MaterializedRegistryReadError).toMatchObject({
      diagnostics: registryDiagnostics,
    });
    if (phase === 'registry_current_read') {
      expect(event?.contexts?.MaterializedRegistryReadError).toMatchObject({
        cause: { R2Error: { code: 10001 } },
      });
    } else {
      expect(event?.contexts?.MaterializedRegistryReadError).toMatchObject({
        cause: { TypeError: { retryable: true } },
      });
    }
    expect(JSON.stringify(event)).not.toMatch(/private-cookie|r2-secret-access-key/u);

    // One owner report: no logging span, and native-style nesting is preserved.
    // Each failed span records the error that left it.
    const [{ name, message }] = exception;
    expect(traceState.spans).toEqual([
      {
        name: 'registry_read', ended: true, status: { code: 'error' },
        exception: { name: 'MaterializedRegistryReadError', message: 'Materialized Registry is unavailable', stack: expect.any(String) },
      },
      {
        name: 'registry_current_read', parent: 'registry_read', ended: true, status: { code: 'error' },
        exception: { name, message, stack: expect.any(String) },
      },
      ...spans,
    ]);
  });
});
