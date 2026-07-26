/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
} from '@daoyuan/auth/contracts';
import { StrictMode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  WorkshopConsumerReleaseContentError,
  WorkshopPreviewSession,
  type WorkshopPreviewRegistrySnapshotSourceV1,
  type WorkshopPreviewWorkerLike,
} from '@/modules/local-preview/client';
import {
  decodeWorkshopPreviewWorkerRequest,
  encodeWorkshopPreviewWorkerResponse,
  workshopPreviewWorkerViewStateSchemaV4,
  type WorkshopPreviewWorkerResponseV4,
} from '@/modules/local-preview/worker';
import { createEmptyLocalPreviewProjectionV1 } from '@/modules/local-preview/ui/view-model';
import {
  createWorkshopPreviewArtifactAuthorizationPort,
  WorkshopPreviewSessionBoundary,
  useWorkshopPreview,
  type WorkshopPreviewSessionFactory,
} from './WorkshopPreviewProvider';
import {
  createWorkshopPreviewRegistryBytesPort,
  resolveWorkshopRegistryCurrentUrl,
} from './create-workshop-preview-session';

const READY_STATE = workshopPreviewWorkerViewStateSchemaV4.parse({
  analysis: {
    status: 'no-verdict',
    verdict: null,
    reason: 'pending-card-context',
  },
  readOnly: false,
  card: null,
  installedReleases: [],
  packageIntents: [],
  locks: 0,
  exclusions: 0,
  undoDepth: 0,
  closure: null,
  transition: null,
  projection: createEmptyLocalPreviewProjectionV1(),
});

describe('Workshop artifact browser authorization', () => {
  it('pins authorization and resource fetches to the shared Workshop policy', async () => {
    const fetchConsumer = vi.fn(async () => new Response(null, { status: 200 }));
    const requestConsumerAuthorization = vi.fn(async () => true);
    const port = createWorkshopPreviewArtifactAuthorizationPort({
      facade: { fetchConsumer },
      requestConsumerAuthorization,
    });

    await expect(port.require()).resolves.toBe(true);
    await expect(port.fetchCapability('https://workshop.example/artifact', {
      method: 'GET',
    })).resolves.toHaveProperty('status', 200);
    expect(requestConsumerAuthorization).toHaveBeenCalledWith(
      WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
    );
    expect(fetchConsumer).toHaveBeenCalledWith(
      WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
      'https://workshop.example/artifact',
      { method: 'GET' },
    );
  });
});

type MessageListener = (event: MessageEvent<unknown>) => void;
type ErrorListener = (event: Event) => void;

function createRespondingWorker() {
  const messageListeners = new Set<MessageListener>();
  const errorListeners = new Set<ErrorListener>();
  const messageErrorListeners = new Set<MessageListener>();
  const requests: string[] = [];
  const terminate = vi.fn();

  const worker: WorkshopPreviewWorkerLike = {
    addEventListener(type, listener) {
      if (type === 'message') messageListeners.add(listener as MessageListener);
      else if (type === 'messageerror') {
        messageErrorListeners.add(listener as MessageListener);
      } else {
        errorListeners.add(listener as ErrorListener);
      }
    },
    removeEventListener(type, listener) {
      if (type === 'message') messageListeners.delete(listener as MessageListener);
      else if (type === 'messageerror') {
        messageErrorListeners.delete(listener as MessageListener);
      } else {
        errorListeners.delete(listener as ErrorListener);
      }
    },
    postMessage(message) {
      const request = decodeWorkshopPreviewWorkerRequest(message);
      requests.push(request.kind);
      const response: WorkshopPreviewWorkerResponseV4 = {
        kind: 'state',
        sessionRevision: request.sessionRevision,
        actionId: request.actionId,
        state: READY_STATE,
      };
      queueMicrotask(() => {
        const event = new MessageEvent('message', {
          data: encodeWorkshopPreviewWorkerResponse(response),
        });
        for (const listener of messageListeners) listener(event);
      });
    },
    terminate,
  };

  return { requests, terminate, worker };
}

function PreviewProbe({ location }: Readonly<{ location: string }>) {
  const preview = useWorkshopPreview();
  return (
    <div>
      <output data-testid="location">{location}</output>
      <output data-testid="reason">{preview.state.analysis.reason}</output>
      <output data-testid="registry-source">
        {preview.registrySnapshotSource ?? 'none'}
      </output>
      {preview.error ? <p role="alert">{preview.error.message}</p> : null}
    </div>
  );
}

function ConsumerRegistryProbe({
  location,
  observedClients,
  observedReleaseContentClients,
}: Readonly<{
  location: string;
  observedClients: unknown[];
  observedReleaseContentClients: unknown[];
}>) {
  const preview = useWorkshopPreview();
  observedClients.push(preview.consumerRegistry);
  observedReleaseContentClients.push(preview.releaseContent);
  return (
    <button
      type="button"
      onClick={() => void preview.consumerRegistry.query({
        kind: 'latest-package',
        packageId: `dlc:daoyuan.${location}`,
      })}
    >
      query {location}
    </button>
  );
}

function ReleaseContentErrorProbe() {
  const preview = useWorkshopPreview();
  return (
    <div>
      <output data-testid="reason">{preview.state.analysis.reason}</output>
      <button
        type="button"
        onClick={() => void preview.releaseContent.open(
          'dlc:daoyuan.release_content_error',
          '1.0.0',
        ).catch(() => undefined)}
      >
        open content
      </button>
      {preview.error ? <p role="alert">{preview.error.message}</p> : null}
    </div>
  );
}

describe('Workshop preview React session boundary', () => {
  it('keeps stable readonly consumer clients across navigation', async () => {
    const observedClients: unknown[] = [];
    const observedReleaseContentClients: unknown[] = [];
    const queryConsumerRegistry = vi.fn(async () => ({
      kind: 'not-found' as const,
      resource: 'package' as const,
    }));
    const createSession: WorkshopPreviewSessionFactory = () => ({
      getSnapshot: () => READY_STATE,
      getRevision: () => 1,
      getRegistrySnapshotSource: () => 'current',
      subscribe: () => () => undefined,
      connect: () => () => undefined,
      start: async () => READY_STATE,
      importCardFile: async () => READY_STATE,
      importCardBytes: async () => READY_STATE,
      importTavernSnapshot: async () => READY_STATE,
      setPackageIntent: async () => READY_STATE,
      repair: async () => READY_STATE,
      undo: async () => READY_STATE,
      hydrateReleaseDocuments: async () => READY_STATE,
      applyDirectSwitch: async () => READY_STATE,
      applyPackageContent: async () => READY_STATE,
      createTavernApplyPlan: async () => {
        throw new Error('unused Tavern apply test seam');
      },
      queryConsumerRegistry,
      openConsumerReleaseContent: async () => {
        throw new Error('unused release content test seam');
      },
      queryConsumerReleaseContent: async () => {
        throw new Error('unused release content test seam');
      },
      loadLocalPreviewNodeDetail: async () => {
        throw new Error('unused local detail test seam');
      },
      loadLocalPreviewEntryContentDetail: async () => {
        throw new Error('unused local entry detail test seam');
      },
    });
    const view = render(
      <WorkshopPreviewSessionBoundary createSession={createSession}>
        <ConsumerRegistryProbe
          location="directory"
          observedClients={observedClients}
          observedReleaseContentClients={observedReleaseContentClients}
        />
      </WorkshopPreviewSessionBoundary>,
    );
    view.rerender(
      <WorkshopPreviewSessionBoundary createSession={createSession}>
        <ConsumerRegistryProbe
          location="package"
          observedClients={observedClients}
          observedReleaseContentClients={observedReleaseContentClients}
        />
      </WorkshopPreviewSessionBoundary>,
    );

    screen.getByRole('button', { name: 'query package' }).click();
    await waitFor(() => expect(queryConsumerRegistry).toHaveBeenCalledWith({
      kind: 'latest-package',
      packageId: 'dlc:daoyuan.package',
    }));
    expect(new Set(observedClients).size).toBe(1);
    expect(new Set(observedReleaseContentClients).size).toBe(1);
  });

  it('keeps consumer content failures outside preview action state', async () => {
    const openConsumerReleaseContent = vi.fn(async () => {
      throw new WorkshopConsumerReleaseContentError('CONTENT_NOT_LOADED');
    });
    const createSession: WorkshopPreviewSessionFactory = () => ({
      getSnapshot: () => READY_STATE,
      getRevision: () => 1,
      getRegistrySnapshotSource: () => 'current',
      subscribe: () => () => undefined,
      connect: () => () => undefined,
      start: async () => READY_STATE,
      importCardFile: async () => READY_STATE,
      importCardBytes: async () => READY_STATE,
      importTavernSnapshot: async () => READY_STATE,
      setPackageIntent: async () => READY_STATE,
      repair: async () => READY_STATE,
      undo: async () => READY_STATE,
      hydrateReleaseDocuments: async () => READY_STATE,
      applyDirectSwitch: async () => READY_STATE,
      applyPackageContent: async () => READY_STATE,
      createTavernApplyPlan: async () => {
        throw new Error('unused Tavern apply test seam');
      },
      queryConsumerRegistry: async () => ({
        kind: 'not-found',
        resource: 'package',
      }),
      openConsumerReleaseContent,
      queryConsumerReleaseContent: async () => {
        throw new Error('unused release content test seam');
      },
      loadLocalPreviewNodeDetail: async () => {
        throw new Error('unused local detail test seam');
      },
      loadLocalPreviewEntryContentDetail: async () => {
        throw new Error('unused local entry detail test seam');
      },
    });
    render(
      <WorkshopPreviewSessionBoundary createSession={createSession}>
        <ReleaseContentErrorProbe />
      </WorkshopPreviewSessionBoundary>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'open content' }));

    await waitFor(() => expect(openConsumerReleaseContent).toHaveBeenCalled());
    expect(screen.getByTestId('reason')).toHaveTextContent(
      'pending-card-context',
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('survives StrictMode replay and child navigation, then ends on unmount', async () => {
    const fakeWorker = createRespondingWorker();
    const registryLoad = vi.fn(async () => ({
      source: 'current' as const,
      descriptorBytes: new Uint8Array([1]),
      indexBytes: new Uint8Array([2]),
    }));
    const workerFactory = vi.fn(() => fakeWorker.worker);
    const createSession = vi.fn(() => new WorkshopPreviewSession({
      workerFactory,
      registryBytes: { loadForWorker: registryLoad },
      registryResources: { fetchReleaseDocuments: async () => [] },
      lifecycleTarget: null,
      createActionId: () => 'provider_bootstrap',
    }));

    const view = render(
      <StrictMode>
        <WorkshopPreviewSessionBoundary createSession={createSession}>
          <PreviewProbe location="directory" />
        </WorkshopPreviewSessionBoundary>
      </StrictMode>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('reason')).toHaveTextContent(
        'pending-card-context',
      );
    });
    expect(createSession).toHaveBeenCalledTimes(1);
    expect(workerFactory).toHaveBeenCalledTimes(1);
    expect(registryLoad).toHaveBeenCalledTimes(1);
    expect(fakeWorker.requests).toEqual(['bootstrap-registry']);
    expect(screen.getByTestId('registry-source')).toHaveTextContent('current');
    expect(fakeWorker.terminate).not.toHaveBeenCalled();

    view.rerender(
      <StrictMode>
        <WorkshopPreviewSessionBoundary createSession={createSession}>
          <PreviewProbe location="package" />
        </WorkshopPreviewSessionBoundary>
      </StrictMode>,
    );
    expect(screen.getByTestId('location')).toHaveTextContent('package');
    expect(createSession).toHaveBeenCalledTimes(1);
    expect(fakeWorker.terminate).not.toHaveBeenCalled();

    view.unmount();
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(fakeWorker.terminate).toHaveBeenCalledTimes(1);
  });

  it.each([
    'current',
    'last-known-good',
  ] satisfies WorkshopPreviewRegistrySnapshotSourceV1[])(
    'exposes the accepted %s source without public snapshot payloads',
    async (source) => {
      const fakeWorker = createRespondingWorker();
      const createSession = () => new WorkshopPreviewSession({
        workerFactory: () => fakeWorker.worker,
        registryBytes: {
          loadForWorker: async () => ({
            source,
            descriptorBytes: new Uint8Array([11]),
            indexBytes: new Uint8Array([22]),
          }),
        },
        registryResources: { fetchReleaseDocuments: async () => [] },
        lifecycleTarget: null,
        createActionId: () => `provider_${source}`,
      });

      render(
        <WorkshopPreviewSessionBoundary createSession={createSession}>
          <PreviewProbe location="directory" />
        </WorkshopPreviewSessionBoundary>,
      );

      await waitFor(() => {
        expect(screen.getByTestId('registry-source')).toHaveTextContent(source);
      });
      expect(document.body).not.toHaveTextContent('descriptorBytes');
      expect(document.body).not.toHaveTextContent('indexBytes');
      expect(document.body).not.toHaveTextContent('locator');
    },
  );

  it('maps unknown asynchronous details to one privacy-safe error', async () => {
    const privateDetail = 'signed-url-and-private-card-text-must-not-leak';
    const fakeWorker = createRespondingWorker();
    const createSession = () => new WorkshopPreviewSession({
      workerFactory: () => fakeWorker.worker,
      registryBytes: {
        loadForWorker: async () => {
          throw new Error(privateDetail);
        },
      },
      registryResources: { fetchReleaseDocuments: async () => [] },
      lifecycleTarget: null,
    });

    render(
      <WorkshopPreviewSessionBoundary createSession={createSession}>
        <PreviewProbe location="directory" />
      </WorkshopPreviewSessionBoundary>,
    );

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        '暂时无法加载公开目录',
      );
    });
    expect(document.body).not.toHaveTextContent(privateDetail);
  });

  it('derives the private pointer from one canonical same-origin root', () => {
    expect(resolveWorkshopRegistryCurrentUrl('https://workshop.example')).toBe(
      'https://workshop.example/workshop-static/registry/v1/current.json',
    );
    expect(() => resolveWorkshopRegistryCurrentUrl(
      'https://workshop.example/nested',
    )).toThrow('Workshop Registry current URL is invalid');
    expect(resolveWorkshopRegistryCurrentUrl('http://127.0.0.1:3001')).toBe(
      'http://127.0.0.1:3001/workshop-static/registry/v1/current.json',
    );
    expect(resolveWorkshopRegistryCurrentUrl('https://workshop.example')).not.toContain(
      '/workshop/workshop-static/',
    );
  });

  it.each([
    'current',
    'last-known-good',
  ] satisfies WorkshopPreviewRegistrySnapshotSourceV1[])(
    'keeps the %s source attached while copying accepted snapshot bytes',
    async (source) => {
      const descriptorBytes = new Uint8Array([1, 2]);
      const indexBytes = new Uint8Array([3, 4]);
      const port = createWorkshopPreviewRegistryBytesPort(() => ({
        load: async () => ({
          source,
          handle: {
            copyDescriptorBytes: () => Uint8Array.from(descriptorBytes),
            copyIndexBytes: () => Uint8Array.from(indexBytes),
          },
        }),
      }));

      await expect(port.loadForWorker()).resolves.toEqual({
        source,
        descriptorBytes,
        indexBytes,
      });
    },
  );
});
