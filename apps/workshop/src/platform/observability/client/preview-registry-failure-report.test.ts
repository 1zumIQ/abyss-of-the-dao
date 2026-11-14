/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeBrowserFailureReporter } from '@daoyuan/monitoring/testing/browser-failure-reporter';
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
  const [registry, preview, errors, policy, reporting, failures] = await Promise.all([
    import('@daoyuan/registry/client/consumer-session'),
    import('@daoyuan/previewer/workshop/client/session'),
    import('@daoyuan/previewer/workshop/client/errors'),
    import('@daoyuan/previewer/workshop/session/failure-policy'),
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

  function present(error: unknown) {
    const disposition = policy.classifyWorkshopPreviewFailure(error);
    if (disposition.report !== null) {
      reporting.reportWorkshopClientFailure(error, {
        failureId: disposition.ui?.error.failureId ?? undefined,
        subsystem: 'registry', operation: 'local_preview_start',
        errorProjection: disposition.report.projection,
      }, { capture: disposition.report.error });
    }
    return disposition;
  }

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
    const disposition = fixture.present(error);
    expect(disposition.report).toBeNull();
    expect(disposition.ui).toMatchObject({ target: 'action', error: { code: 'session-ended' } });
    expect(destination.reports).toEqual([]);
    expect(console.error).not.toHaveBeenCalled();
    fixture.dispose();
  });

  it('keeps the wrapper deliverable when the original report had no reporter', async () => {
    const fixture = await createFixture();
    const original = new fixture.WorkshopRegistrySnapshotUnavailableError('INDEX_INTEGRITY_INVALID', {
      cause: new Error('Index digest mismatch'),
    });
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
        failureId: original.failureId, operation: 'local_preview_start',
        error: { phase: 'registry-load', reason: 'INDEX_INTEGRITY_INVALID' },
      },
      error: original,
    });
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
    loadWorkshopBrowserObservability('true', 'https://public@sentry.example/42', 'preview');
    await vi.waitFor(() => expect(sentry.getClient()).toBeDefined());
    try {
      const cause = new TypeError('Descriptor connection interrupted');
      const original = new fixture.WorkshopRegistrySnapshotUnavailableError('DESCRIPTOR_SOURCE_UNAVAILABLE', { cause });
      original.diagnostic = { phase: 'descriptor-fetch' };
      fixture.rejectLoad(original);
      const wrapper = await fixture.pending;
      fixture.present(wrapper);
      await expect(fixture.sendWorkshopClientFailure(wrapper, {
        failureId: original.failureId, subsystem: 'registry', operation: 'local_preview_start',
      })).resolves.toBe('sent');
      await sentry.getClient()!.flush(1_000);
      const events = delivered.flatMap(([, items]) => items
        .filter(([header]) => header.type === 'event')
        .map(([, event]) => event as ErrorEvent));
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        tags: { 'workshop.failure_id': original.failureId, 'workshop.operation': 'load_consumer_snapshot' },
        contexts: {
          WorkshopRegistrySnapshotUnavailableError: {
            diagnostic: { phase: 'descriptor-fetch' },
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
