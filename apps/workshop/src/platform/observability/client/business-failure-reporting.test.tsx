/** @vitest-environment jsdom */

import { nativeSubtleForTest } from '@daoyuan/crypto/testing/native-subtle';
import { presentWorkshopRegistryFailure } from '@daoyuan/registry/ui/client/registry-failure-presentation';
import {
  assertWorkshopAuthenticatedExactResource,
  readWorkshopAuthenticatedExactResourceBytes,
} from '@daoyuan/registry/client/authenticated-resource-reader';

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getClient, getCurrentScope } from '@sentry/browser';
import type { Envelope, ErrorEvent } from '@sentry/core';
import { ToastProvider } from '@daoyuan/ui/toast';
import { writeErrorReportingPreference } from '@daoyuan/monitoring/error-reporting-preference';

const delivered = vi.hoisted(() => [] as Envelope[]);
vi.mock('@sentry/browser', async () => {
  const sdk = await vi.importActual<typeof import('@sentry/browser')>('@sentry/browser');
  const { createTransport, parseEnvelope } = await vi.importActual<typeof import('@sentry/core')>('@sentry/core');
  return {
    ...sdk,
    makeFetchTransport: (options: Parameters<typeof sdk.makeFetchTransport>[0]) => createTransport(options, async (request) => {
      delivered.push(parseEnvelope(request.body));
      return { statusCode: 200 };
    }),
  };
});
vi.mock('@sentry/nextjs', async () => import('@sentry/browser'));

import { initializeWorkshopBrowserObservability } from './bootstrap';
import { dymodPublicKeyRegistryCodec } from '@daoyuan/domain/dymod/key-registry';
import { createWorkshopConsumerRegistrySession } from '@daoyuan/registry/client/consumer-session';
import {
  createWorkshopRegistrySnapshotClient,
  WORKSHOP_REGISTRY_BUILD_TRUST_ENVIRONMENT_VARIABLES,
} from '@daoyuan/registry/client';
import {
  createWorkshopPrivateArtifactClient,
} from '@daoyuan/previewer/workshop/client/private-artifact-fetch';
import { WorkshopPrivateArtifactReadError } from '@daoyuan/previewer/workshop/client/errors';
import { artifactDownloadCapabilityResponseCodec } from '@daoyuan/domain/registry/artifact-download';
import {
  createWorkshopPreviewRegistryResourceBytesPort,
} from '@daoyuan/previewer/workshop/client/release-document-fetch';
import {
  WorkshopPreviewSession,
  type WorkshopPreviewRegistryResourceBytesPort,
  type WorkshopPreviewWorkerLike,
} from '@daoyuan/previewer/workshop/client/session';
import {
  createEmptyWorkshopPreviewWorkerProjection,
  decodeWorkshopPreviewWorkerRequest,
  encodeWorkshopPreviewWorkerResponse,
  type WorkshopPreviewWorkerResponse,
} from '@daoyuan/previewer/worker/protocol';
import { WorkshopPreviewSessionBoundary, useWorkshopPreview } from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';

const serverFailureId = 'f127cdbc-8304-48da-b42c-56a5a83b051f';

function outgoingEvents(): ErrorEvent[] {
  return delivered.flatMap(([, items]) => items
    .filter(([header]) => header.type === 'event')
    .map(([, event]) => event as ErrorEvent));
}

beforeEach(() => {
  delivered.length = 0;
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  window.localStorage.clear();
  writeErrorReportingPreference(true);
  expect(initializeWorkshopBrowserObservability('https://public@sentry.example/42', 'preview')).toBe(true);
});

afterEach(async () => {
  cleanup();
  await getClient()?.close(1_000);
  getCurrentScope().setClient(undefined);
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

async function artifactInput() {
  const releaseDocumentBytes = new TextEncoder().encode('release-document');
  const digest = await nativeSubtleForTest().digest('SHA-256', Uint8Array.from(releaseDocumentBytes).buffer);
  return {
    release: {
      packageId: 'mod:pub_v1_0123456789abcdef0123456789abcdef.business_sdk',
      version: '1.2.3',
      artifact: { sha256: 'a'.repeat(64), byteLength: 4, mediaType: 'application/vnd.daoyuan.dymod+zip' as const },
      releaseDocumentSha256: [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join(''),
    },
    releaseDocumentBytes,
  };
}

function registryHttpFailure(failureId?: string) {
  vi.stubEnv(WORKSHOP_REGISTRY_BUILD_TRUST_ENVIRONMENT_VARIABLES.contentBaseUrl, 'https://content.example/');
  vi.stubEnv(WORKSHOP_REGISTRY_BUILD_TRUST_ENVIRONMENT_VARIABLES.publicKeyRegistry,
    dymodPublicKeyRegistryCodec.encodeJson({ trustDomain: 'preview', keys: {
      'preview-fixture': { algorithm: 'Ed25519', format: 'raw', encoding: 'base64url', value: 'A'.repeat(43) },
    } }));
  return createWorkshopConsumerRegistrySession({
    createSnapshotClient: () => createWorkshopRegistrySnapshotClient({
      currentUrl: 'https://workshop.example/workshop-static/registry/v1/current.json',
      cacheStorage: null,
      fetch: async () => new Response(null, {
        status: 503, headers: failureId ? { 'X-Workshop-Failure-Id': failureId } : {},
      }),
    }),
  });
}

function releasePlanWorker(): WorkshopPreviewWorkerLike {
  const listeners = new Set<(event: MessageEvent<unknown>) => void>();
  return {
    addEventListener(type, listener) {
      if (type === 'message') listeners.add(listener as (event: MessageEvent<unknown>) => void);
    },
    removeEventListener(type, listener) {
      if (type === 'message') listeners.delete(listener as (event: MessageEvent<unknown>) => void);
    },
    postMessage(message) {
      const request = decodeWorkshopPreviewWorkerRequest(message);
      const response: WorkshopPreviewWorkerResponse = request.kind === 'bootstrap-registry'
        ? {
          kind: 'state', sessionRevision: request.sessionRevision, actionId: request.actionId,
          state: {
            analysis: { status: 'no-verdict', verdict: null, reason: 'pending-card-context' },
            readOnly: false, card: null, baseline: 0, undoDepth: 0, packageIntentDirection: null,
            projection: createEmptyWorkshopPreviewWorkerProjection(),
          },
        }
        : {
          kind: 'release-document-fetch-plan', sessionRevision: request.sessionRevision,
          actionId: request.actionId, requestId: request.actionId,
          resources: [{ url: 'https://content.example/release-document.json', byteLength: 12 }],
        };
      queueMicrotask(() => {
        for (const listener of listeners) listener(new MessageEvent('message', {
          data: encodeWorkshopPreviewWorkerResponse(response),
        }));
      });
    },
    terminate() { listeners.clear(); },
  };
}

function DownloadProbe() {
  const preview = useWorkshopPreview();
  return <>
    <button type="button" onClick={() => void preview.actions.setPackageIntent(
      'dlc:daoyuan.business_sdk', { operation: 'add-unlocked' },
    )}>Load release</button>
    <output aria-label="failure">{preview.actionError?.details?.code ?? 'none'}</output>
  </>;
}

function previewSession(registryResources: WorkshopPreviewRegistryResourceBytesPort) {
  return new WorkshopPreviewSession({
    workerFactory: releasePlanWorker,
    registryBytes: { loadForWorker: async () => ({
      descriptorBytes: new Uint8Array([1]), indexBytes: new Uint8Array([2]),
    }) },
    registryResources,
    lifecycleTarget: null,
  });
}

async function reportThroughPreviewOwner(failure: unknown) {
  const session = previewSession(createWorkshopPreviewRegistryResourceBytesPort({
    assertResource: assertWorkshopAuthenticatedExactResource,
    readBytes: readWorkshopAuthenticatedExactResourceBytes,
  }));
  vi.spyOn(session, 'setPackageIntent').mockRejectedValue(failure);
  render(<ToastProvider><WorkshopPreviewSessionBoundary reportingAvailable={false} presentRegistryFailure={presentWorkshopRegistryFailure}
      artifactAuthorization={{ require: vi.fn(), fetchCapability: vi.fn() }} createSession={() => session} lifecycleTarget={null}>
    <DownloadProbe />
  </WorkshopPreviewSessionBoundary></ToastProvider>);
  fireEvent.click(screen.getByRole('button', { name: 'Load release' }));
  await waitFor(() => expect(screen.getByLabelText('failure')).not.toHaveTextContent('none'));
  cleanup();
}

describe('business failure owners through the serialized browser Sentry transport', () => {
  it.each([undefined, serverFailureId])('reports Registry HTTP failure with correlation %s', async (failureId) => {
    const registry = registryHttpFailure(failureId);
    expect(await registry.retry()).toBe(false);
    await getClient()!.flush(1_000);
    expect(outgoingEvents()).toHaveLength(1);
    const [event] = outgoingEvents();
    expect(event?.tags?.['workshop.failure_id']).toBe(failureId ?? registry.getSnapshot().failure?.failureId);
    expect(event?.tags?.['workshop.operation']).toBe('load_consumer_snapshot');
    expect(event?.contexts?.WorkshopRegistrySnapshotUnavailableError).toMatchObject({
      reason: 'DESCRIPTOR_SOURCE_UNAVAILABLE', diagnostic: { httpStatus: 503 },
    });
  });

  it.each([401, 403, 404, 429, 503])('classifies Artifact HTTP %s before the SDK sees it with a fresh client', async (status) => {
    const input = await artifactInput();
    const client = createWorkshopPrivateArtifactClient({
      origin: 'https://workshop.example',
      fetchCapability: async () => new Response(null, {
        status, headers: { 'X-Workshop-Failure-Id': serverFailureId },
      }),
    });
    const failure = await client.download(input).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(WorkshopPrivateArtifactReadError);
    await reportThroughPreviewOwner(failure);
    await getClient()!.flush(1_000);
    expect(outgoingEvents()).toHaveLength(status === 503 ? 1 : 0);
    if (status === 503) expect(outgoingEvents()[0]?.tags?.['workshop.failure_id']).toBe(serverFailureId);
  });

  it.each([404, 410])('reports a signed object %s after a valid capability without the capability URL', async (status) => {
    const input = await artifactInput();
    const signedUrl = 'https://private-blob.example/artifact.dymod?token=private-capability';
    const client = createWorkshopPrivateArtifactClient({
      origin: 'https://workshop.example',
      fetchCapability: async () => {
        const capability = new TextEncoder().encode(JSON.stringify(artifactDownloadCapabilityResponseCodec.encode({
          packageId: input.release.packageId,
          version: input.release.version,
          artifact: input.release.artifact,
          signingKeyId: 'workshop-signing-key',
          download: { url: signedUrl, validUntil: new Date(Date.now() + 300_000).toISOString() },
        })));
        return new Response(new ReadableStream({ start(controller) {
          controller.enqueue(Uint8Array.from(capability));
          controller.close();
        } }), { headers: { 'Content-Type': 'application/json' } });
      },
      fetch: async () => new Response(null, { status }),
    });
    const failure = await client.download(input).catch((error: unknown) => error);
    await reportThroughPreviewOwner(failure);
    await getClient()!.flush(1_000);
    expect(outgoingEvents()).toHaveLength(1);
    expect(outgoingEvents()[0]?.contexts?.WorkshopPrivateArtifactReadError).toMatchObject({ status, stage: 'artifact' });
    expect(JSON.stringify(delivered)).not.toContain('private-capability');
  });

  it('keeps a later 503 after 401, 403, 404 and 429 in one SDK client and deduplicates the UI report', async () => {
    const input = await artifactInput();
    let status = 401;
    const client = createWorkshopPrivateArtifactClient({
      origin: 'https://workshop.example', fetchCapability: async () => new Response(null, { status }),
    });
    for (status of [401, 403, 404, 429, 503]) {
      const failure = await client.download(input).catch((error: unknown) => error);
      await reportThroughPreviewOwner(failure);
    }
    await getClient()!.flush(1_000);
    expect(outgoingEvents()).toHaveLength(1);
    expect(outgoingEvents()[0]?.contexts?.WorkshopPrivateArtifactReadError).toMatchObject({ status: 503 });
  });

  it.each([true, false])('reports a real ReleaseDocument download failure from the final React owner with consent %s', async (enabled) => {
    writeErrorReportingPreference(enabled);
    const transportFailure = new TypeError('Network unavailable while loading release document');
    const session = previewSession(createWorkshopPreviewRegistryResourceBytesPort({
      assertResource: assertWorkshopAuthenticatedExactResource,
      readBytes: (resource, options) => readWorkshopAuthenticatedExactResourceBytes(resource, {
        ...options,
        fetch: async () => { throw transportFailure; },
      }),
    }));
    render(<ToastProvider><WorkshopPreviewSessionBoundary reportingAvailable={false} presentRegistryFailure={presentWorkshopRegistryFailure}
      artifactAuthorization={{ require: vi.fn(), fetchCapability: vi.fn() }} createSession={() => session} lifecycleTarget={null}>
      <DownloadProbe />
    </WorkshopPreviewSessionBoundary></ToastProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Load release' }));
    await waitFor(() => expect(screen.getByLabelText('failure')).toHaveTextContent('RELEASE_DOCUMENT_LOAD_FAILED'));
    await getClient()!.flush(1_000);
    expect(outgoingEvents()).toHaveLength(enabled ? 1 : 0);
    if (enabled) {
      const [event] = outgoingEvents();
      expect(event?.tags?.['workshop.operation']).toBe('local_preview_set_package_intent');
      // Browsing the same release reads through the same component, so both group together.
      expect(event?.fingerprint).toEqual(['workshop', 'component', 'registry_release_document', 'request-failed', 'fetch']);
      expect(event?.exception?.values).toEqual(expect.arrayContaining([
        expect.objectContaining({ type: 'TypeError', value: transportFailure.message }),
      ]));
      expect(event?.contexts).toMatchObject({
        WorkshopPreviewWorkerActionError: {
          cause: {
            WorkshopPreviewReleaseDocumentReadError: {
              workload: { documentCount: 1, totalBytes: 12, completedDocumentCount: 0, completedBytes: 0 },
            },
          },
        },
      });
    }
  });

  it('respects withdrawn consent at the actual Registry and Artifact event boundaries', async () => {
    writeErrorReportingPreference(false);
    expect(await registryHttpFailure(serverFailureId).retry()).toBe(false);
    const client = createWorkshopPrivateArtifactClient({
      origin: 'https://workshop.example', fetchCapability: async () => new Response(null, { status: 503 }),
    });
    await expect(client.download(await artifactInput())).rejects.toBeInstanceOf(WorkshopPrivateArtifactReadError);
    await getClient()!.flush(1_000);
    expect(outgoingEvents()).toHaveLength(0);
  });
});
