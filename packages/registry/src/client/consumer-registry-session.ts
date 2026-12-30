import type { ConsumerReleaseContentViewV1 } from '@daoyuan/registry/domain/release-document-presentation';
import { importClientModule } from '@daoyuan/monitoring/client-module';
import {
  noteWorkshopClientFailure,
  reportWorkshopClientFailure,
  workshopClientFailureDetails,
} from '@daoyuan/workshop-observability/browser-reporter';

import {
  consumerDirectoryPageCodec,
  consumerExactReleasePageCodec,
  consumerPackagePageCodec,
  consumerPublisherPageCodec,
  createPublicIndexQuery,
  type PublicIndexQuery,
} from '@daoyuan/registry/domain/public-index-query';
import { WorkshopRegistryError } from '@daoyuan/registry/domain/errors';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Fiber from 'effect/Fiber';

import { failWithRecordedDefects } from '@daoyuan/effect-kit/failure';
import { createLifetime, type Lifetime, type TimerSlot } from '@daoyuan/effect-kit/lifetime';
import { fork, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';
import {
  resolveSessionNow,
  resolveSessionRunner,
  type ConsumerSessionTimeOptions,
} from './session-runner';

import type { WorkshopFailureDetailsData } from '@daoyuan/workshop-observability/support';
import type { PublishedCardManifest } from '@daoyuan/domain/card-manifest';
import {
  WorkshopConsumerRegistryQueryError,
  WorkshopConsumerReleaseContentError,
  workshopConsumerRegistryQuerySchemaV1,
  type WorkshopConsumerRegistryClient,
  type WorkshopConsumerRegistryPinnedBytesV1,
  type WorkshopConsumerRegistryQueryResultV1,
  type WorkshopConsumerRegistryQueryV1,
  type WorkshopConsumerRegistrySessionPort,
  type WorkshopConsumerRegistrySessionSnapshot,
  type WorkshopConsumerReleaseContentClient,
  type WorkshopConsumerReleaseContentRequestOptions,
} from './consumer-contracts';
import type {
  WorkshopConsumerReleaseContentSessionOptions,
  WorkshopConsumerReleaseContentSessionPort,
} from './consumer-release-content-session';
import type {
  WorkshopConsumerReleaseDocumentFetch,
} from './authenticated-release-document-fetch';
import {
  createWorkshopRegistrySnapshotClient,
  type WorkshopRegistrySnapshotAcceptance,
  type WorkshopRegistrySnapshotClient,
} from './snapshot-client';
import {
  asWorkshopRegistrySnapshotUnavailableError,
  WorkshopRegistrySnapshotUnavailableError,
} from '@daoyuan/domain/registry/consumer-failure';
import { REGISTRY_DISCOVERY_PATH_V1 } from '@daoyuan/domain/registry/authority';
import { portStep } from '@daoyuan/effect-kit/ports';

const MAXIMUM_EXPIRY_TIMER_DELAY_MILLISECONDS = 2_147_483_647;
type IndexQueryKind = NonNullable<WorkshopConsumerRegistryQueryError['diagnostic']>['queryKind'];
const QUERY_REPORT = { subsystem: 'registry', operation: 'query_consumer_registry' } as const;

export const INITIAL_CONSUMER_REGISTRY_SNAPSHOT = Object.freeze({
  status: 'loading',
  failureReason: null,
  failure: null,
  refreshFailure: null,
  registrySnapshotSource: null,
}) satisfies WorkshopConsumerRegistrySessionSnapshot;

type ReleaseContentModule = Readonly<{
  createWorkshopConsumerReleaseContentSession(
    options: WorkshopConsumerReleaseContentSessionOptions,
  ): WorkshopConsumerReleaseContentSessionPort;
}>;

export type WorkshopConsumerRegistrySessionOptions = ConsumerSessionTimeOptions & Readonly<{
  createSnapshotClient: () => WorkshopRegistrySnapshotClient;
  now?: () => number;
  fetchReleaseDocument?: WorkshopConsumerReleaseDocumentFetch;
  loadReleaseContentModule?: () => Promise<ReleaseContentModule>;
}>;

function defaultLoadReleaseContentModule(): Promise<ReleaseContentModule> {
  return import('./consumer-release-content-session');
}

/**
 * A shared load is joined by every caller that needs it, so its failure
 * reaches them; it was recorded where it happened and needs no second report.
 */
function failureReachesJoiners(): void {}

export class WorkshopConsumerRegistrySession
implements WorkshopConsumerRegistrySessionPort {
  readonly #createSnapshotClient: () => WorkshopRegistrySnapshotClient;
  readonly #now: () => number;
  readonly #fetchReleaseDocument: WorkshopConsumerReleaseDocumentFetch | undefined;
  readonly #loadReleaseContentModule: () => Promise<ReleaseContentModule>;
  readonly #runner: EffectRunner;
  /** Ends with the session: the expiry wait and nothing else outlive it. */
  readonly #lifetime: Lifetime;
  readonly #expiry: TimerSlot;
  readonly #listeners = new Set<() => void>();
  #snapshotClient: WorkshopRegistrySnapshotClient | null = null;
  #acceptance: WorkshopRegistrySnapshotAcceptance | null = null;
  #refreshFailure: WorkshopFailureDetailsData | null = null;
  #query: PublicIndexQuery | null = null;
  /** The one snapshot load in flight; callers join it instead of starting another. */
  #loadFiber: Fiber.Fiber<
    WorkshopRegistrySnapshotAcceptance,
    WorkshopRegistrySnapshotUnavailableError
  > | null = null;
  #previewReaders = 0;
  /** The release content session, loaded once and kept until it fails. */
  #releaseContentFiber:
    Fiber.Fiber<WorkshopConsumerReleaseContentSessionPort, unknown> | null = null;
  #snapshot: WorkshopConsumerRegistrySessionSnapshot = INITIAL_CONSUMER_REGISTRY_SNAPSHOT;
  #disposed = false;

  readonly consumerRegistry: WorkshopConsumerRegistryClient = Object.freeze({
    query: (query) => this.#queryConsumerRegistry(query),
    collection: (scope) => this.#readIndex('collection', (query) => query.getConsumerCollection(scope)),
    packageCover: (packageId) => this.#readIndex('package-cover', (query) => query.getPackageCover(packageId)),
    packageName: (packageId) => this.#readIndex('package-name', (query) => query.getPackageName(packageId)),
  });

  readonly releaseContent: WorkshopConsumerReleaseContentClient = Object.freeze({
    matchesEntries: (packageId, version, text, signal) => this.#run(
      this.#ensureLoaded().pipe(
        Effect.flatMap((acceptance) => this.#getReleaseContentSession(acceptance)),
        Effect.flatMap((session) => portStep(() => session.matchesEntries(packageId, version, text, signal))),
      ),
    ),
    open: (packageId, version, options) => this.#run(
      this.#openReleaseContent(packageId, version, options),
    ),
    query: (packageId, version, view, options) => this.#run(
      this.#queryReleaseContent(packageId, version, view, options),
    ),
  });

  constructor(options: WorkshopConsumerRegistrySessionOptions) {
    this.#createSnapshotClient = options.createSnapshotClient;
    this.#runner = resolveSessionRunner(options);
    this.#now = resolveSessionNow(options.now, options.runner);
    this.#fetchReleaseDocument = options.fetchReleaseDocument;
    this.#loadReleaseContentModule = options.loadReleaseContentModule
      ?? defaultLoadReleaseContentModule;
    this.#lifetime = createLifetime(this.#runner);
    this.#expiry = this.#lifetime.slot();
  }

  readonly getSnapshot = (): WorkshopConsumerRegistrySessionSnapshot => (
    this.#snapshot
  );

  readonly getServerSnapshot = (): WorkshopConsumerRegistrySessionSnapshot => (
    INITIAL_CONSUMER_REGISTRY_SNAPSHOT
  );

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  /** Loads the snapshot and answers how to end the session; a session has one connection. */
  connect(): () => void {
    if (this.#disposed) {
      throw new WorkshopRegistrySnapshotUnavailableError();
    }
    fork(this.#refresh(), { runner: this.#runner });
    return () => this.#dispose();
  }

  readonly retry = (): Promise<boolean> => this.#run(this.#refresh());

  readonly copyPinnedBytesForPreview = (): Promise<WorkshopConsumerRegistryPinnedBytesV1> => (
    this.#readPinned(({ handle }) => Object.freeze({
      descriptorBytes: handle.copyDescriptorBytes(),
      indexBytes: handle.copyIndexBytes(),
    }))
  );

  readonly cardManifest = (coreVersion: string): Promise<PublishedCardManifest | null> => (
    this.#readPinned(({ handle }) => (
      handle.index.cardManifests.find((card) => card.coreVersion === coreVersion) ?? null
    ))
  );

  /** Reads the pinned snapshot for the preview or a reset; an expired one is refused. */
  #readPinned<A>(read: (acceptance: WorkshopRegistrySnapshotAcceptance) => A): Promise<A> {
    return this.#run(Effect.suspend(() => {
      this.#previewReaders += 1;
      return this.#ensureLoaded().pipe(
        Effect.flatMap((acceptance) => Effect.try({
          try: () => {
            acceptance.handle.assertFreshAt(this.#now());
            return read(acceptance);
          },
          catch: (cause) => cause,
        })),
        Effect.ensuring(Effect.sync(() => { this.#previewReaders -= 1; })),
      );
    }));
  }

  #run<A, E>(effect: Effect.Effect<A, E>): Promise<A> {
    return runPromise(effect, { runner: this.#runner });
  }

  /** Whether the session is ready after loading or re-checking its snapshot. */
  #refresh(): Effect.Effect<boolean> {
    return Effect.suspend(() => {
      if (this.#disposed) return Effect.succeed(false);
      if (this.#acceptance) {
        this.#refreshFreshnessState();
        return Effect.succeed(this.#snapshot.status === 'ready');
      }
      return this.#ensureLoaded().pipe(
        Effect.map(() => this.#snapshot.status === 'ready'),
        // The load already recorded and reported its failure in the snapshot;
        // a retry only answers whether the session is ready.
        Effect.orElseSucceed(() => false),
      );
    });
  }

  #queryConsumerRegistry(
    queryInput: WorkshopConsumerRegistryQueryV1,
  ): Promise<WorkshopConsumerRegistryQueryResultV1> {
    const parsed = workshopConsumerRegistryQuerySchemaV1.safeParse(queryInput);
    if (!parsed.success) {
      return this.#run(Effect.fail(this.#refuseQuery(new WorkshopConsumerRegistryQueryError('QUERY_INVALID', { cause: parsed.error }))));
    }
    const request = parsed.data;
    return this.#run(this.#ensureLoaded().pipe(
      Effect.flatMap(() => {
        const query = this.#query;
        return query
          ? this.#projectQuery(query, request)
          : Effect.fail(new WorkshopRegistrySnapshotUnavailableError());
      }),
      // A bug in the query is classified and reported as INTERNAL below.
      failWithRecordedDefects,
      Effect.catch((error) => this.#queryFailure(request, error)),
    ));
  }

  /** Reads the loaded Index without waiting for one; the caller renders only what a ready session holds. */
  #readIndex<A>(queryKind: IndexQueryKind, read: (query: PublicIndexQuery) => A): A {
    try {
      if (!this.#query) throw new WorkshopRegistrySnapshotUnavailableError();
      return read(this.#query);
    } catch (error) {
      throw this.#fileQueryFailure(queryKind, error);
    }
  }

  /** Validates each page once; its only readers are hooks in the same page. */
  #projectQuery(
    query: PublicIndexQuery,
    request: WorkshopConsumerRegistryQueryV1,
  ): Effect.Effect<WorkshopConsumerRegistryQueryResultV1, unknown> {
    if (request.kind === 'directory') {
      return portStep(() => query.getConsumerDirectoryPage(request.query)).pipe(
        Effect.map((page) => ({
          kind: 'directory',
          projection: consumerDirectoryPageCodec.encode(page).data,
        })),
      );
    }
    if (request.kind === 'publisher') {
      return portStep(() => query.getConsumerPublisherPage(
        request.publisherId,
        request.query,
      )).pipe(
        Effect.map((page) => ({
          kind: 'publisher',
          projection: consumerPublisherPageCodec.encode(page).data,
        })),
      );
    }
    return Effect.try({
      try: (): WorkshopConsumerRegistryQueryResultV1 => (request.kind === 'latest-package'
        ? {
            kind: 'latest-package',
            projection: consumerPackagePageCodec.encode(
              query.getConsumerPackagePage(request.packageId),
            ).data,
          }
        : {
            kind: 'exact-release',
            projection: consumerExactReleasePageCodec.encode(
              query.getConsumerExactReleasePage(
                request.packageId,
                request.version,
              ),
            ).data,
          }),
      catch: (cause) => cause,
    });
  }

  #queryFailure(
    request: WorkshopConsumerRegistryQueryV1,
    error: unknown,
  ): Effect.Effect<WorkshopConsumerRegistryQueryResultV1, WorkshopConsumerRegistryQueryError> {
    return Effect.suspend(() => {
      const notFound = this.#notFoundResult(request, error);
      return notFound ? Effect.succeed(notFound) : Effect.fail(this.#fileQueryFailure(request.kind, error));
    });
  }

  /** Classifies a failed read and reports it when it is a bug of its own. */
  #fileQueryFailure(queryKind: IndexQueryKind, error: unknown): WorkshopConsumerRegistryQueryError {
    if (error instanceof WorkshopRegistrySnapshotUnavailableError) {
      return this.#refuseQuery(new WorkshopConsumerRegistryQueryError('REGISTRY_NOT_READY', { cause: error }));
    }
    const handle = this.#acceptance?.handle;
    const failure = new WorkshopConsumerRegistryQueryError(
      error instanceof WorkshopRegistryError ? 'QUERY_INVALID' : 'INTERNAL',
      { cause: error },
      {
        queryKind,
        ...(handle === undefined ? {} : {
          packageCount: handle.index.packages.length,
          cardManifestCount: handle.index.cardManifests.length,
          indexBytes: handle.descriptor.indexByteLength,
        }),
      },
    );
    if (failure.workerCode !== 'INTERNAL') return this.#refuseQuery(failure);
    reportWorkshopClientFailure(failure, QUERY_REPORT);
    return failure;
  }

  /** Names a query failure that needs no report of its own: the load reported why, or the request was not valid. */
  #refuseQuery(failure: WorkshopConsumerRegistryQueryError): WorkshopConsumerRegistryQueryError {
    noteWorkshopClientFailure(failure, QUERY_REPORT);
    return failure;
  }

  #notFoundResult(
    query: WorkshopConsumerRegistryQueryV1,
    error: unknown,
  ): WorkshopConsumerRegistryQueryResultV1 | null {
    if (!(error instanceof WorkshopRegistryError)) return null;
    if (
      query.kind === 'publisher'
      && error.code === 'PUBLISHER_NOT_FOUND'
    ) {
      return { kind: 'not-found', resource: 'publisher' };
    }
    if (
      (query.kind === 'latest-package' || query.kind === 'exact-release')
      && error.code === 'PACKAGE_NOT_FOUND'
    ) {
      return { kind: 'not-found', resource: 'package' };
    }
    if (
      query.kind === 'exact-release'
      && error.code === 'RELEASE_NOT_FOUND'
    ) {
      return { kind: 'not-found', resource: 'release' };
    }
    return null;
  }

  #openReleaseContent(
    packageId: string,
    version: string,
    options: WorkshopConsumerReleaseContentRequestOptions = {},
  ) {
    return this.#ensureLoaded().pipe(
      Effect.flatMap((acceptance) => {
        if (this.#releaseContentFiber === null && !acceptance.handle.isFreshAt(this.#now())) {
          this.#refreshFreshnessState();
          return Effect.fail(new WorkshopConsumerReleaseContentError('SNAPSHOT_EXPIRED'));
        }
        return this.#getReleaseContentSession(acceptance);
      }),
      Effect.flatMap((releaseContent) => portStep(() => releaseContent.open(packageId, version, options))),
    );
  }

  #queryReleaseContent(
    packageId: string,
    version: string,
    view: ConsumerReleaseContentViewV1,
    options: WorkshopConsumerReleaseContentRequestOptions = {},
  ) {
    return Effect.suspend(() => {
      const releaseContent = this.#releaseContentFiber;
      if (!releaseContent) {
        return Effect.fail(new WorkshopConsumerReleaseContentError('CONTENT_NOT_LOADED'));
      }
      return Fiber.join(releaseContent).pipe(
        Effect.flatMap((session) => portStep(() => session.query(packageId, version, view, options))),
      );
    });
  }

  #getReleaseContentSession(
    acceptance: WorkshopRegistrySnapshotAcceptance,
  ): Effect.Effect<WorkshopConsumerReleaseContentSessionPort, unknown> {
    return Effect.suspend(() => {
      const existing = this.#releaseContentFiber;
      if (existing) return Fiber.join(existing);
      const load = importClientModule('registry_release_content', () => this.#loadReleaseContentModule()).pipe(
        Effect.flatMap((module) => Effect.try({
          try: () => {
            const session = module.createWorkshopConsumerReleaseContentSession({
              handle: acceptance.handle,
              now: this.#now,
              fetch: this.#fetchReleaseDocument,
              runner: this.#runner,
            });
            if (this.#disposed) {
              session.dispose();
              throw new WorkshopConsumerReleaseContentError('INTERNAL');
            }
            return session;
          },
          catch: (cause) => cause,
        })),
        // Reported once here, for every reader that joins the load.
        Effect.tapError((error) => Effect.sync(() => {
          if (this.#disposed) return;
          reportWorkshopClientFailure(error, { subsystem: 'registry', operation: 'load_release_document' });
        })),
      );
      const fiber = fork(load, { runner: this.#runner, onFailure: failureReachesJoiners });
      this.#releaseContentFiber = fiber;
      // A failed load is forgotten, so the next request loads again.
      fiber.addObserver((exit) => {
        if (Exit.isFailure(exit) && this.#releaseContentFiber === fiber) {
          this.#releaseContentFiber = null;
        }
      });
      return Fiber.join(fiber);
    });
  }

  #ensureLoaded(): Effect.Effect<
    WorkshopRegistrySnapshotAcceptance,
    WorkshopRegistrySnapshotUnavailableError
  > {
    return Effect.suspend(() => {
      if (this.#disposed) {
        return Effect.fail(new WorkshopRegistrySnapshotUnavailableError());
      }
      if (this.#acceptance) {
        this.#refreshFreshnessState();
        return Effect.succeed(this.#acceptance);
      }
      if (this.#loadFiber) return Fiber.join(this.#loadFiber);
      this.#setSnapshot(INITIAL_CONSUMER_REGISTRY_SNAPSHOT);
      let snapshotClient = this.#snapshotClient;
      if (!snapshotClient) {
        try {
          snapshotClient = this.#createSnapshotClient();
          this.#snapshotClient = snapshotClient;
        } catch (error) {
          return Effect.fail(this.#recordSnapshotFailure(error));
        }
      }
      const client = snapshotClient;
      const load = portStep(() => client.load()).pipe(
        Effect.flatMap((acceptance) => Effect.try({
          try: () => {
            const query = createPublicIndexQuery(
              acceptance.handle.index,
              acceptance.handle.descriptor.contentBaseUrl,
            );
            if (this.#disposed) {
              throw new WorkshopRegistrySnapshotUnavailableError();
            }
            this.#acceptance = acceptance;
            this.#query = query;
            if (acceptance.source === 'last-known-good') {
              this.#refreshFailure = this.#reportSnapshotFailure(acceptance.refreshFailure);
            }
            this.#refreshFreshnessState();
            return acceptance;
          },
          catch: (cause) => cause,
        })),
        // Every failure of the load, a bug included, is recorded and reported once here.
        failWithRecordedDefects,
        Effect.mapError((error) => this.#recordSnapshotFailure(error)),
      );
      const fiber = fork(load, { runner: this.#runner, onFailure: failureReachesJoiners });
      this.#loadFiber = fiber;
      fiber.addObserver(() => {
        if (this.#loadFiber === fiber) this.#loadFiber = null;
      });
      return Fiber.join(fiber);
    });
  }

  #recordSnapshotFailure(error: unknown): WorkshopRegistrySnapshotUnavailableError {
    const failure = asWorkshopRegistrySnapshotUnavailableError(error, 'UNKNOWN');
    if (this.#disposed || failure.reason === 'SNAPSHOT_ABORTED') return failure;
    this.#setSnapshot(Object.freeze({
      status: 'failed',
      failureReason: failure.reason,
      failure: this.#reportSnapshotFailure(failure),
      refreshFailure: null,
      registrySnapshotSource: null,
    }));
    return failure;
  }

  /** Reports a failed check of the current directory and returns its copyable details. */
  #reportSnapshotFailure(failure: WorkshopRegistrySnapshotUnavailableError): WorkshopFailureDetailsData {
    if (this.#previewReaders > 0) {
      failure.previewConsumer = { operation: 'local_preview_start', stage: 'registry-load' };
    }
    const report = {
      subsystem: 'registry',
      operation: 'load_consumer_snapshot',
      ...(failure.failureId === undefined ? {} : { failureId: failure.failureId }),
    } as const;
    // A failure the server recorded keeps that ID, and is still reported here under it.
    const failureId = reportWorkshopClientFailure(failure, report);
    failure.failureId ??= failureId;
    return workshopClientFailureDetails(failure, report);
  }

  #refreshFreshnessState(): void {
    const acceptance = this.#acceptance;
    if (!acceptance || this.#disposed) return;
    const fresh = acceptance.handle.isFreshAt(this.#now());
    this.#setSnapshot(Object.freeze({
      status: fresh ? 'ready' : 'expired',
      failureReason: null,
      failure: null,
      refreshFailure: this.#refreshFailure,
      registrySnapshotSource: acceptance.source,
    }));
    if (fresh) this.#scheduleExpiry();
    else this.#expiry.clear();
  }

  #scheduleExpiry(): void {
    this.#expiry.clear();
    const acceptance = this.#acceptance;
    if (!acceptance) return;
    const remaining = acceptance.handle.expiresAtEpochMilliseconds - this.#now();
    if (remaining <= 0) {
      this.#refreshFreshnessState();
      return;
    }
    this.#expiry.arm(
      Math.min(remaining, MAXIMUM_EXPIRY_TIMER_DELAY_MILLISECONDS),
      () => { this.#refreshFreshnessState(); },
    );
  }

  #setSnapshot(snapshot: WorkshopConsumerRegistrySessionSnapshot): void {
    if (
      this.#snapshot.status === snapshot.status
      && this.#snapshot.failureReason === snapshot.failureReason
      && this.#snapshot.failure === snapshot.failure
      && this.#snapshot.refreshFailure === snapshot.refreshFailure
      && this.#snapshot.registrySnapshotSource
        === snapshot.registrySnapshotSource
    ) return;
    this.#snapshot = snapshot;
    for (const listener of this.#listeners) listener();
  }

  #dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#lifetime.close();
    this.#snapshotClient?.dispose?.();
    // A session still loading disposes itself when it sees the session closed;
    // one that failed to load has nothing to dispose.
    this.#releaseContentFiber?.addObserver((exit) => {
      if (Exit.isSuccess(exit)) exit.value.dispose();
    });
    this.#listeners.clear();
  }
}

export function createWorkshopConsumerRegistrySession(
  options: WorkshopConsumerRegistrySessionOptions,
): WorkshopConsumerRegistrySession {
  return new WorkshopConsumerRegistrySession(options);
}

export function createBrowserWorkshopConsumerRegistrySession():
  WorkshopConsumerRegistrySession {
  return createWorkshopConsumerRegistrySession({
    createSnapshotClient: () => createWorkshopRegistrySnapshotClient({
      currentUrl: new URL(REGISTRY_DISCOVERY_PATH_V1, globalThis.location.origin).toString(),
      onCacheFailure: (failure) => {
        if (failure.refusedByBrowser) return;
        reportWorkshopClientFailure(failure, { subsystem: 'registry', operation: 'cache_consumer_snapshot' });
      },
    }),
  });
}
