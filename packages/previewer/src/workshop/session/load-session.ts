'use client';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import {
  listMissingEmbedCapabilities,
  readEmbedCapabilities,
  type EmbedCapabilities,
  type EmbedCapability,
} from '@daoyuan/embed/host/capabilities';
import {
  WorkshopPreviewBootstrapError,
} from '@daoyuan/previewer/workshop/client/errors';
import type {
  WorkshopPreviewRegistryBytesPort,
  WorkshopPreviewSession,
} from '@daoyuan/previewer/workshop/client/session';

import type {
  WorkshopPreviewWorkerFactory,
} from './create-session';

import type { WorkshopPreviewRegistryResourceReader } from '@daoyuan/previewer/workshop/client/release-document-fetch';

type WorkshopPreviewSessionModule = Readonly<{
  createBrowserWorkshopPreviewSession(
    registryBytes: WorkshopPreviewRegistryBytesPort,
    workerFactory: WorkshopPreviewWorkerFactory,
    registryResourceReader: WorkshopPreviewRegistryResourceReader,
  ): WorkshopPreviewSession;
}>;

/**
 * Engine features the preview uses without a fallback: the resolver Worker and
 * its WebAssembly, Registry reads with their cancellation, and the Tavern
 * bridge's random channel identity. Checked before any module loads, so an
 * unsupported browser is reported when preview starts, not midway through an
 * action. A feature with a fallback, such as `AbortSignal.any`, is not listed.
 */
const WORKSHOP_PREVIEW_REQUIRED_CAPABILITIES = Object.freeze([
  'worker',
  'webAssembly',
  'fetch',
  'abortController',
  'abortSignalReason',
  'abortSignalThrowIfAborted',
  'cryptoRandomValues',
] as const satisfies readonly EmbedCapability[]);

export function loadBrowserWorkshopPreviewSession(input: Readonly<{
  capabilities: EmbedCapabilities;
  loadModule(): Promise<WorkshopPreviewSessionModule>;
  loadWorkerFactory(): Promise<WorkshopPreviewWorkerFactory>;
  loadRegistryResourceReader(): Promise<WorkshopPreviewRegistryResourceReader>;
  registryBytes: WorkshopPreviewRegistryBytesPort;
}>): Promise<WorkshopPreviewSession> {
  return runPromise(Effect.gen(function* () {
    const missingCapabilities = listMissingEmbedCapabilities(
      input.capabilities,
      WORKSHOP_PREVIEW_REQUIRED_CAPABILITIES,
    );
    if (missingCapabilities.length > 0) {
      return yield* Effect.fail(new WorkshopPreviewBootstrapError('browser-capabilities', { missingCapabilities }));
    }

    const [sessionModule, workerFactory, registryResourceReader] = yield* portStep(() => Promise.all([
      input.loadModule(),
      input.loadWorkerFactory(),
      input.loadRegistryResourceReader(),
    ])).pipe(Effect.mapError((error) => new WorkshopPreviewBootstrapError('session-module-load', {
      cause: error,
    })));

    return yield* Effect.try({
      try: () => sessionModule.createBrowserWorkshopPreviewSession(
        input.registryBytes,
        workerFactory,
        registryResourceReader,
      ),
      catch: (error) => new WorkshopPreviewBootstrapError('session-create', { cause: error }),
    });
  }));
}

/**
 * Loads the session and the App's configured Worker and Registry reader on first
 * use, so their execution code stays outside the initial page bundle.
 */
export function createBrowserWorkshopPreviewSessionFactory(input: Readonly<{
  loadWorkerFactory(): Promise<WorkshopPreviewWorkerFactory>;
  loadRegistryResourceReader(): Promise<WorkshopPreviewRegistryResourceReader>;
  registryBytes: WorkshopPreviewRegistryBytesPort;
}>): () => Promise<WorkshopPreviewSession> {
  return () => loadBrowserWorkshopPreviewSession({
    capabilities: readEmbedCapabilities(globalThis.window),
    loadModule: () => import('./create-session'),
    loadWorkerFactory: input.loadWorkerFactory,
    registryBytes: input.registryBytes,
    loadRegistryResourceReader: input.loadRegistryResourceReader,
  });
}
