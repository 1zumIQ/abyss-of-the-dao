/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeBrowserFailureReporter } from '@daoyuan/monitoring/testing/browser-failure-reporter';
import { workshopFailureFingerprint } from '@daoyuan/workshop-observability/failure';
import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure/contract';
import type { WorkshopPreviewWorkerLike } from '@daoyuan/previewer/workshop/client/session';
import type { Envelope, ErrorEvent } from '@sentry/core';

const delivered = vi.hoisted(() => [] as Envelope[]);
vi.mock('@sentry/browser', async () => {
  const sdk = await vi.importActual<typeof import('@sentry/browser')>('@sentry/browser');
  const { createTransport, parseEnvelope } = await import('@sentry/core');
  return {
    ...sdk,
    makeFetchTransport: (options: Parameters<typeof sdk.makeFetchTransport>[0]) => createTransport(options, async request => {
      delivered.push(parseEnvelope(request.body));
      return { statusCode: 200 };
    }),
  };
});
vi.mock('@sentry/nextjs', async () => import('@sentry/browser'));

async function createFixture(startPreview = true) {
  vi.resetModules();
  const [registry, preview, errors, details, reporting, failures] = await Promise.all([
    import('@daoyuan/registry/client/consumer-session'),
    import('@daoyuan/previewer/workshop/client/session'),
    import('@daoyuan/previewer/workshop/client/errors'),
    import('@daoyuan/previewer/workshop/session/failure-details'),
    import('@daoyuan/workshop-observability/browser-reporter'),
    import('@daoyuan/domain/registry/consumer-failure'),
  ]);
  let rejectLoad!: (error: unknown) => void;
  const load = new Promise<never>((_resolve, reject) => { rejectLoad = reject; });
  const source = registry.createWorkshopConsumerRegistrySession({
    createSnapshotClient: () => ({
      load: () => load,
      dispose: () => rejectLoad(new failures.WorkshopRegistrySnapshotUnavailableError('SNAPSHOT_ABORTED', {
        cause: new DOMException('Registry lifetime ended', 'AbortError'),
      })),
    }),
  });
  const disconnect = source.connect();
  const worker: WorkshopPreviewWorkerLike = {
    addEventListener() {}, removeEventListener() {}, postMessage() {}, terminate() {},
  };
  const session = new preview.WorkshopPreviewSession({
    workerFactory: () => worker,
    registryBytes: { loadForWorker: source.copyPinnedBytesForPreview },
    registryResources: { fetchReleaseDocuments: async () => [] },
    lifecycleTarget: null,
  });
  const pending = startPreview ? session.start().catch((error: unknown) => error) : Promise.resolve(null);

  const present = (error: unknown) => details.reportWorkshopPreviewFailure(error, 'start');

  return {
    ...reporting, ...errors, ...failures, source, session, pending, rejectLoad, disconnect, present,
    dispose() { disconnect(); session.dispose(); },
  };
}

beforeEach(() => {
  delivered.length = 0;
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe('Registry failures through Local Preview startup and browser delivery', () => {
  it('reports ordinary Registry consumers without inventing Preview context', async () => {
    const fixture = await createFixture(false);
    const destination = createFakeBrowserFailureReporter<SanitizedWorkshopFailure>();
    fixture.setWorkshopClientRemoteReporter(destination);
    const original = new fixture.WorkshopRegistrySnapshotUnavailableError('DESCRIPTOR_SOURCE_UNAVAILABLE');
    fixture.rejectLoad(original);
    await expect(fixture.source.retry()).resolves.toBe(false);
    expect(destination.reports).toHaveLength(1);
    expect(destination.reports[0]?.failure.operation).toBe('load_consumer_snapshot');
    expect(original.previewConsumer).toBeUndefined();
    fixture.dispose();
  });

  it('keeps last-lease cancellation local while Preview is still waiting', async () => {
    const fixture = await createFixture();
    const destination = createFakeBrowserFailureReporter<SanitizedWorkshopFailure>();
    fixture.setWorkshopClientRemoteReporter(destination);
    fixture.disconnect();

    const error = await fixture.pending;
    expect(error).toBeInstanceOf(fixture.WorkshopPreviewSessionTerminatedError);
    expect(fixture.present(error)).toMatchObject({ target: 'action', error: { code: 'session-ended' } });
    expect(destination.reports).toEqual([]);
    expect(console.error).not.toHaveBeenCalled();
    fixture.dispose();
  });

  it('keeps one operation and one group when the reporter is installed after the failure', async () => {
    const fixture = await createFixture();
    const original = new fixture.WorkshopRegistrySnapshotUnavailableError('INDEX_TRANSFER_INTERRUPTED', {
      cause: new TypeError('network error'),
    });
    original.stage = 'index-read';
    fixture.rejectLoad(original);
    const wrapper = await fixture.pending;
    const destination = createFakeBrowserFailureReporter<SanitizedWorkshopFailure>();
    fixture.setWorkshopClientRemoteReporter(destination);
    fixture.present(wrapper);
    await expect(fixture.sendWorkshopClientFailure(wrapper, {
      failureId: original.failureId, subsystem: 'registry', operation: 'local_preview_start',
    })).resolves.toBe('sent');
    expect(destination.reports).toHaveLength(1);
    expect(destination.reports[0]).toMatchObject({
      failure: {
        failureId: original.failureId, operation: 'load_consumer_snapshot',
        stage: 'index-read', error: { reason: 'INDEX_TRANSFER_INTERRUPTED' },
      },
      error: original,
    });
    // The same group a page whose reporter was ready from the start reports into.
    expect(workshopFailureFingerprint(destination.reports[0]!.failure))
      .toEqual(['workshop', 'component', 'registry_snapshot', 'INDEX_TRANSFER_INTERRUPTED', 'index-read']);
    fixture.dispose();
  });

  it('reports the source failure when Preview ends but the Registry remains connected', async () => {
    const fixture = await createFixture();
    const destination = createFakeBrowserFailureReporter<SanitizedWorkshopFailure>();
    fixture.setWorkshopClientRemoteReporter(destination);
    fixture.session.dispose();
    fixture.rejectLoad(new fixture.WorkshopRegistrySnapshotUnavailableError('DESCRIPTOR_SOURCE_UNAVAILABLE'));
    fixture.present(await fixture.pending);
    expect(fixture.source.getSnapshot()).toMatchObject({ status: 'failed', failureReason: 'DESCRIPTOR_SOURCE_UNAVAILABLE' });
    expect(destination.reports).toHaveLength(1);
    expect(destination.reports[0]?.failure.operation).toBe('load_consumer_snapshot');
    fixture.dispose();
  });

  it('delivers descriptor evidence and Preview consumer context in one real Sentry event', async () => {
    const fixture = await createFixture();
    const { loadWorkshopBrowserObservability } = await import('@/platform/observability/client/loader');
    const { writeErrorReportingPreference } = await import('@daoyuan/monitoring/error-reporting-preference');
    const sentry = await import('@sentry/browser');
    window.localStorage.clear();
    writeErrorReportingPreference(true);
    try {
      loadWorkshopBrowserObservability('true', 'https://public@sentry.example/42', 'preview');
      await vi.dynamicImportSettled();
      const cause = new TypeError('Descriptor connection interrupted');
      const original = new fixture.WorkshopRegistrySnapshotUnavailableError('DESCRIPTOR_SOURCE_UNAVAILABLE', { cause });
      original.stage = 'descriptor-fetch';
      original.diagnostic = { deadlineMs: 30_000 };
      fixture.rejectLoad(original);
      const wrapper = await fixture.pending;
      fixture.present(wrapper);
      await expect(fixture.sendWorkshopClientFailure(wrapper, {
        failureId: original.failureId, subsystem: 'registry', operation: 'local_preview_start',
      })).resolves.toBe('sent');
      const events = delivered.flatMap(([, items]) => items
        .filter(([header]) => header.type === 'event')
        .map(([, event]) => event as ErrorEvent));
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        tags: { 'workshop.failure_id': original.failureId, 'workshop.operation': 'load_consumer_snapshot' },
        fingerprint: ['workshop', 'component', 'registry_snapshot', 'DESCRIPTOR_SOURCE_UNAVAILABLE', 'descriptor-fetch'],
        contexts: {
          WorkshopRegistrySnapshotUnavailableError: {
            stage: 'descriptor-fetch',
            diagnostic: { deadlineMs: 30_000 },
            previewConsumer: { operation: 'local_preview_start', stage: 'registry-load' },
          },
        },
      });
      expect(events[0]?.exception?.values).toEqual(expect.arrayContaining([
        expect.objectContaining({ type: 'TypeError', value: cause.message }),
      ]));
    } finally {
      fixture.dispose();
      writeErrorReportingPreference(false);
      await sentry.getClient()?.close(1_000);
      sentry.getCurrentScope().setClient(undefined);
    }
  });
});
