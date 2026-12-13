'use client';
import { isWorkshopBrowserReportingAvailable } from '@/platform/observability/browser-reporting';

import * as Effect from 'effect/Effect';
import { useMemo, type ReactNode } from 'react';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID } from '@daoyuan/auth/contracts';
import { presentWorkshopRegistryFailure } from '@daoyuan/registry/ui/client/registry-failure-presentation';

import {
  useWorkshopConsumerRegistry,
} from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext';
import {
  useWorkshopBrowserAuth,
} from '@daoyuan/workshop-client/shell/useWorkshopBrowserAuth';
import {
  createBrowserWorkshopPreviewSessionFactory,
} from '@daoyuan/previewer/workshop/session/load-session';
import {
  type WorkshopPreviewArtifactAuthorizationPort,
  WorkshopPreviewSessionBoundary,
} from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';

/**
 * Binds the consumer's browser auth, pinned Registry bytes and the configured
 * preview Worker into one preview session for the consumer pages. Deployment
 * checks locate the Worker asset through this client chunk's closure.
 */
export function WorkshopPreviewProvider({ children }: Readonly<{
  children: ReactNode;
}>) {
  const { facade, requestConsumerAuthorization } = useWorkshopBrowserAuth();
  const registry = useWorkshopConsumerRegistry();
  const artifactAuthorization = useMemo<WorkshopPreviewArtifactAuthorizationPort>(() => ({
    fetchCapability: (resource, init) => facade.fetchConsumer(
      WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
      resource,
      init,
    ),
    require: () => requestConsumerAuthorization(
      WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
    ),
  }), [facade, requestConsumerAuthorization]);
  const createSession = useMemo(() => createBrowserWorkshopPreviewSessionFactory({
    loadWorkerFactory: () => runPromise(Effect.map(
      portStep(() => import('#workshop/provider/preview-worker')),
      (provider) => provider.createWorkshopPreviewWorker,
    )),
    loadRegistryResourceReader: () => runPromise(Effect.map(
      portStep(() => import('@daoyuan/registry/client/authenticated-resource-reader')),
      (reader) => ({
        assertResource: reader.assertWorkshopAuthenticatedExactResource,
        readBytes: reader.readWorkshopAuthenticatedExactResourceBytes,
      }),
    )),
    registryBytes: Object.freeze({
      loadForWorker: registry.copyPinnedBytesForPreview,
    }),
  }), [registry.copyPinnedBytesForPreview]);

  return (
    <WorkshopPreviewSessionBoundary
      reportingAvailable={isWorkshopBrowserReportingAvailable()}
      presentRegistryFailure={presentWorkshopRegistryFailure}
      artifactAuthorization={artifactAuthorization}
      createSession={createSession}
    >
      {children}
    </WorkshopPreviewSessionBoundary>
  );
}
