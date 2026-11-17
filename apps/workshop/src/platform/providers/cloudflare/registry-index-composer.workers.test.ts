import * as Sentry from '@sentry/cloudflare';
import { env } from 'cloudflare:workers';
import { expect, it, vi } from 'vitest';

import { nativeSubtleForTest } from '@daoyuan/crypto/testing/native-subtle';
import { reportWorkshopServerFailure } from '@daoyuan/workshop-observability/server';
import { registerWorkshopObservability, workshopCloudflareSentryOptions } from '@/platform/providers/cloudflare/observability-server';
import { recordWorkflowSentryEvents } from '../../../../tooling/testing/workflow-sentry-transport';
import { identifyRegistryCanonicalJson, registryIndexWireSchemaV1, verifyRegistryIndexCanonicalBytes } from '@daoyuan/domain/registry/snapshot';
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
      resolveOpeningDirectory: async () => openingDirectory,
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
  // V3, V2, then each registered compact version (v4, v5, v6).
  expect(causes.errors).toHaveLength(5);
  if (fault === 'crypto') Object.assign(causes.errors[2], { accessToken: 'aggregate-secret' });

  const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    const { events } = recordWorkflowSentryEvents();
    const worker = Sentry.withSentry<CloudflareEnv>(workshopCloudflareSentryOptions, {
      fetch() {
        registerWorkshopObservability();
        reportWorkshopServerFailure(failure, 'cloudflare-worker', {
          boundary: 'maintenance', subsystem: 'registry', operation: 'compose_registry_index',
        });
        return new Response(null, { status: 503 });
      },
    } satisfies ExportedHandler<CloudflareEnv>);
    const waits: Promise<unknown>[] = [];
    await worker.fetch!(
      new Request('https://example.test/workshop') as Parameters<NonNullable<typeof worker.fetch>>[0],
      env,
      { waitUntil: (promise: Promise<unknown>) => waits.push(promise), passThroughOnException() {}, props: {} } as unknown as ExecutionContext,
    );
    await Promise.all(waits);
    await vi.waitFor(() => expect(events).toHaveLength(1));
    const values = events[0]!.exception?.values ?? [];
    for (const [index, cause] of (causes.errors as Error[]).entries()) {
      expect(values).toContainEqual(expect.objectContaining({
        type: cause.name, value: cause.message,
        mechanism: expect.objectContaining({ source: `errors[${index}]` }),
        stacktrace: { frames: expect.any(Array) },
      }));
    }
    expect(values).toHaveLength(fault === 'crypto' ? 8 : 7);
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
