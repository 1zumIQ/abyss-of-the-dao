import * as Sentry from '@sentry/cloudflare';
import { env } from 'cloudflare:workers';
import { expect, it, vi } from 'vitest';

import { nativeSubtleForTest } from '@daoyuan/crypto/testing/native-subtle';
import { REPORTED_FAILURE_LIMITS } from '@daoyuan/monitoring/failure-limits';
import { reportWorkshopServerFailure } from '@daoyuan/workshop-observability/server';
import { registerWorkshopObservability, workshopCloudflareSentryOptions } from '@/platform/providers/cloudflare/observability-server';
import { recordWorkflowSentryEvents } from '../../../../tooling/testing/workflow-sentry-transport';
import { identifyRegistryCanonicalJson, RegistryIndexSchemaVersion, registryIndexWireSchemaV1, verifyRegistryIndexCanonicalBytes } from '@daoyuan/domain/registry/snapshot';
import { composeRegistryIndexPublicationV1 } from '@daoyuan/registry/server/publication';

// This suite uses Node with Cloudflare stubs; the Sentry SDK and wire encoding are real.
it.each(['identity', 'crypto'] as const)('delivers frozen representation %s failures through the serialized SDK event', async fault => {
  const historical = await identifyRegistryCanonicalJson(registryIndexWireSchemaV1, {
    schemaVersion: 1, cardManifests: [], packages: [],
  });
  const verifiedIndex = await verifyRegistryIndexCanonicalBytes(historical.bytes);
  const input = {
    base: { kind: 'previous' as const, verifiedIndex },
    sourceEnvelope: { schemaVersion: 2, data: { kind: 'card_manifests_changed', cardManifests: [] } },
    expectedReleaseExecutionIdentity: null,
  };
  const current = await composeRegistryIndexPublicationV1(input);
  if (current.kind === 'snapshot_renewal' || current.openingDirectory === null) {
    throw new Error('Expected a composed fixture with an opening directory');
  }
  const openingDirectory = current.openingDirectory;
  const digest = fault === 'crypto'
    ? vi.spyOn(nativeSubtleForTest(), 'digest').mockRejectedValue(new DOMException('Digest unavailable', 'NotSupportedError'))
    : undefined;
  let failure: unknown;
  try {
    await composeRegistryIndexPublicationV1({
      ...input,
      resolveOpeningDirectory: async () => ({ directory: openingDirectory, stored: false }),
      frozenIndexIdentity: fault === 'crypto' ? current.verifiedIndex.identity
        : { sha256: '0'.repeat(64), byteLength: verifiedIndex.identity.byteLength },
    });
  } catch (error) {
    failure = error;
  } finally {
    digest?.mockRestore();
  }
  expect(failure).toBeInstanceOf(Error);
  const causes = (failure as Error).cause as AggregateError;
  expect(causes).toBeInstanceOf(AggregateError);
  // A v2 source can replay every representation from v2 through the current Index.
  expect(causes.errors).toHaveLength(RegistryIndexSchemaVersion - 1);
  if (fault === 'crypto') Object.assign(causes.errors[2], { accessToken: 'aggregate-secret' });

  const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    const { events } = recordWorkflowSentryEvents();
    // SDK 11 types the result as a handler or an entrypoint class; this one is a handler.
    const worker = Sentry.withSentry<CloudflareEnv>(workshopCloudflareSentryOptions, {
      fetch() {
        registerWorkshopObservability();
        reportWorkshopServerFailure(failure, 'cloudflare-worker', {
          boundary: 'maintenance', subsystem: 'registry', operation: 'compose_registry_index',
        });
        return new Response(null, { status: 503 });
      },
    } satisfies ExportedHandler<CloudflareEnv>) as ExportedHandler<CloudflareEnv>;
    const waits: Promise<unknown>[] = [];
    await worker.fetch!(
      new Request('https://example.test/workshop') as Parameters<NonNullable<typeof worker.fetch>>[0],
      env,
      { waitUntil: (promise: Promise<unknown>) => waits.push(promise), passThroughOnException() {}, props: {} } as unknown as ExecutionContext,
    );
    await Promise.all(waits);
    await vi.waitFor(() => expect(events).toHaveLength(1));
    const values = events[0]!.exception?.values ?? [];
    // LinkedErrors walks the chain depth first and stops after five related
    // errors (`REPORTED_FAILURE_LIMITS.causes`): the aggregate, then its
    // children in order, each with its own cause.
    expect(values).toHaveLength(REPORTED_FAILURE_LIMITS.causes + 1);
    const delivered = fault === 'crypto' ? [0, 1, 2] : [0, 1, 2, 3];
    expect(values.map(({ mechanism }) => mechanism?.source).filter(source => source?.startsWith('errors[')))
      .toEqual(delivered.map(index => `errors[${index}]`).reverse());
    for (const index of delivered) {
      const cause = (causes.errors as Error[])[index]!;
      expect(values).toContainEqual(expect.objectContaining({
        type: cause.name, value: cause.message,
        mechanism: expect.objectContaining({ source: `errors[${index}]` }),
        stacktrace: { frames: expect.any(Array) },
      }));
    }
    if (fault === 'crypto') {
      expect(Object.values(events[0]!.contexts ?? {})).toContainEqual(expect.objectContaining({
        code: 'CRYPTO_FAILED', reason: 'CRYPTO_ALGORITHM_UNSUPPORTED',
        algorithm: 'SHA-256', operation: 'digest', accessToken: '[Redacted]',
      }));
      expect(JSON.stringify(events[0])).not.toContain('aggregate-secret');
    }
  } finally {
    output.mockRestore();
  }
});
