'use client';
import { isWorkshopBrowserReportingAvailable } from '@/platform/observability/browser-reporting';

import { useMemo, type ReactNode } from 'react';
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
  createWorkshopPreviewArtifactAuthorizationPort,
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
  const auth = useWorkshopBrowserAuth();
  const registry = useWorkshopConsumerRegistry();
  const artifactAuthorization = useMemo(() => createWorkshopPreviewArtifactAuthorizationPort({
    facade: auth.facade,
    requestConsumerAuthorization: auth.requestConsumerAuthorization,
  }), [auth.facade, auth.requestConsumerAuthorization]);
  const createSession = useMemo(() => createBrowserWorkshopPreviewSessionFactory({
    loadWorkerFactory: () => import(
      '#workshop/provider/preview-worker'
    ).then((provider) => provider.createWorkshopPreviewWorker),
    loadRegistryResourceReader: () => import(
      '@daoyuan/registry/client/authenticated-resource-reader'
    ).then((reader) => ({
      assertResource: reader.assertWorkshopAuthenticatedExactResource,
      readBytes: reader.readWorkshopAuthenticatedExactResourceBytes,
    })),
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
