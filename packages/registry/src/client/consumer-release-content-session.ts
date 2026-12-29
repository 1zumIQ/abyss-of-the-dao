import { registryContentUrl } from '@daoyuan/domain/registry/authority';
import { readFailureFault } from '@daoyuan/monitoring/failure-facts';
import { reportWorkshopClientFailure } from '@daoyuan/workshop-observability/browser-reporter';

import {
  REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES,
  RegistryClientProfileLimitExceededError,
  verifyReleaseDocumentBytesAgainstIndexReleaseV1,
  type RegistryAvailablePackageV6,
  registryReleaseRuntimeEntryCount,
} from '@daoyuan/domain/registry/snapshot';
import { findVisiblePackage, findVisibleRelease } from '@daoyuan/registry/domain/visible-release';
import {
  entrySearchTextsMatch,
  releaseDocumentEntrySearchTexts,
  consumerReleaseContentViewSchemaV1,
  type ConsumerReleaseContentViewV1,
  projectOrderedReleaseAssets,
  type ConsumerReleaseAssetItemV1,
  projectConsumerReleaseAssetPage,
  projectConsumerReleaseContent,
  projectConsumerReleaseEntryDetailPage,
  projectConsumerReleaseEntryPage,
  projectConsumerReleaseReadmePage,
  projectConsumerReleaseStyleDetailPage,
  projectConsumerReleaseStylePage,
  measureConsumerReleaseTextSource,
  type ConsumerReleaseContentV1,
  type ConsumerReleaseTextSource,
  type ConsumerReleaseTextSourceReader,
} from '@daoyuan/registry/domain/release-document-presentation';
import { indexReleaseImages, type ReleaseImagesByUrl } from '@daoyuan/registry/domain/modal-entry-presentation';
import { deepFreeze } from '@daoyuan/schema/deep-freeze';
import * as Cause from 'effect/Cause';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Fiber from 'effect/Fiber';

import { nextEvent } from '@daoyuan/effect-kit/dom';
import { timerSleep } from '@daoyuan/effect-kit/timers';
import { failWithRecordedDefects } from '@daoyuan/effect-kit/failure';
import { fork, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';
import {
  resolveSessionNow,
  resolveSessionRunner,
  type ConsumerSessionTimeOptions,
} from './session-runner';

import {
  WorkshopConsumerReleaseContentCancelledError,
  WorkshopConsumerReleaseContentError,
  type WorkshopConsumerReleaseContentClient,
  type WorkshopConsumerReleaseContentRequestOptions,
  type WorkshopConsumerReleaseContentViewResultV1,
} from './consumer-contracts';
import {
  readReleaseDocumentBytes,
  type WorkshopConsumerReleaseDocumentFetch,
} from './authenticated-release-document-fetch';
import type { WorkshopRegistrySnapshotHandle } from './snapshot-client';

const MAX_PENDING_RELEASE_DOCUMENTS = 6;
const MAX_CACHED_RELEASE_DOCUMENTS = 4;
export const RELEASE_DOCUMENT_DEADLINE_MS = 30_000;

class WorkshopConsumerReleaseDocumentDeadlineError extends Error {}
class WorkshopConsumerReleaseDocumentSnapshotExpiryError extends Error {}

/** Why a release document was not usable, as the step that failed knows it. */
function documentFailureReason(error: unknown, stage: 'fetch' | 'verify' | 'project'): string {
  if (error instanceof WorkshopConsumerReleaseDocumentDeadlineError) return 'RELEASE_DOCUMENT_DEADLINE_EXCEEDED';
  if (stage === 'verify') return 'RELEASE_DOCUMENT_VERIFICATION_FAILED';
  if (stage === 'project') return 'RELEASE_DOCUMENT_PROJECTION_FAILED';
  // The shared read states whether the request, the transfer or the response failed.
  return readFailureFault(error)?.reason ?? 'RELEASE_DOCUMENT_READ_FAILED';
}

type ReleaseDocument = Awaited<
  ReturnType<typeof verifyReleaseDocumentBytesAgainstIndexReleaseV1>
>['wire'];

type CachedReleaseDocument = Readonly<{
  document: ReleaseDocument;
  overview: ConsumerReleaseContentV1;
  assets: readonly ConsumerReleaseAssetItemV1[];
  imagesByUrl: ReleaseImagesByUrl;
  byteLength: number;
}>;

/**
 * One verified document. `opened` projects it for the detail page and takes a
 * cache slot, once for all consumers of the read; a search only reads
 * `document`.
 */
type VerifiedReleaseDocument = Readonly<{
  document: ReleaseDocument;
  opened: Effect.Effect<CachedReleaseDocument, unknown>;
}>;

/** The selected entry or style source of one cached document, kept while it pages. */
type ActiveTextSource = Readonly<{
  document: CachedReleaseDocument;
  selection: string;
  text: ConsumerReleaseTextSource;
}>;

/**
 * One release document read shared by every consumer that asked for it. The
 * last consumer to leave abandons it, which interrupts the read.
 */
type InFlightReleaseDocument = {
  readonly consumers: Set<symbol>;
  readonly fiber: Fiber.Fiber<VerifiedReleaseDocument, unknown>;
  abandoned: boolean;
};

/** What a request for a release document does next. */
type DocumentPlan =
  | Readonly<{ kind: 'cached'; document: CachedReleaseDocument }>
  | Readonly<{ kind: 'join'; pending: InFlightReleaseDocument }>
  | Readonly<{ kind: 'after-abandoned'; pending: InFlightReleaseDocument }>;

export type WorkshopConsumerReleaseContentSessionPort =
  WorkshopConsumerReleaseContentClient & Readonly<{
    dispose(): void;
  }>;

export type WorkshopConsumerReleaseContentSessionOptions = ConsumerSessionTimeOptions & Readonly<{
  handle: WorkshopRegistrySnapshotHandle;
  now?: () => number;
  fetch?: WorkshopConsumerReleaseDocumentFetch;
}>;

function releaseContentKey(packageId: string, version: string): string {
  return `${packageId}\u0000${version}`;
}

/**
 * A shared read is joined by its consumers, so its failure reaches them; a
 * failure that needs a report was reported where it was classified.
 */
function failureReachesConsumers(): void {}

/** The failure a consumer of a settled shared read receives. */
function consumerFailure(cause: Cause.Cause<unknown>): Error {
  if (Cause.hasInterruptsOnly(cause)) return new WorkshopConsumerReleaseContentCancelledError();
  const error = Cause.squash(cause);
  return error instanceof Error ? error : new WorkshopConsumerReleaseContentError('INTERNAL', { cause: error });
}

/** Refuses a document that does not fit; the violation says which budget and by how much. */
function profileLimitFailure(violation: RegistryClientProfileLimitExceededError): WorkshopConsumerReleaseContentError {
  return new WorkshopConsumerReleaseContentError('CLIENT_PROFILE_LIMIT_EXCEEDED', { cause: violation });
}

class WorkshopConsumerReleaseContentSession
implements WorkshopConsumerReleaseContentSessionPort {
  readonly #handle: WorkshopRegistrySnapshotHandle;
  readonly #now: () => number;
  readonly #fetch: WorkshopConsumerReleaseDocumentFetch | undefined;
  readonly #runner: EffectRunner;
  readonly #cache = new Map<string, CachedReleaseDocument>();
  // Search survives document eviction, but yields its space first when another read needs it.
  readonly #searchTexts = new Map<string, { texts: readonly string[]; byteLength: number }>();
  readonly #inFlight = new Map<string, InFlightReleaseDocument>();
  // At most one formatted source, counted in #cachedBytes beside the documents.
  #activeSource: ActiveTextSource | null = null;
  #cachedBytes = 0;
  #pendingBytes = 0;
  #disposed = false;

  constructor(options: WorkshopConsumerReleaseContentSessionOptions) {
    this.#handle = options.handle;
    this.#runner = resolveSessionRunner(options);
    this.#now = resolveSessionNow(options.now, options.runner);
    this.#fetch = options.fetch;
  }

  readonly open = (
    packageId: string,
    version: string,
    options: WorkshopConsumerReleaseContentRequestOptions = {},
  ): Promise<ConsumerReleaseContentV1> => this.#run(
    this.#loadDocument(packageId, version, options).pipe(
      Effect.flatMap((verified) => verified.opened),
      Effect.map((document) => document.overview),
    ),
  );

  readonly matchesEntries = (
    packageId: string,
    version: string,
    query: string,
    signal: AbortSignal,
  ): Promise<boolean> => {
    const key = releaseContentKey(packageId, version);
    const known = Effect.try({
      try: () => {
        this.#assertActive();
        if (signal.aborted) throw new WorkshopConsumerReleaseContentCancelledError();
        return this.#searchTexts.get(key)?.texts;
      },
      catch: (cause) => cause,
    });
    return this.#run(known.pipe(
      Effect.flatMap((texts) => (texts
        ? Effect.succeed(texts)
        : this.#loadDocument(packageId, version, { signal }, true).pipe(
            Effect.flatMap(({ document }) => Effect.map(known, (shared) => {
              if (shared) return shared;
              const texts = releaseDocumentEntrySearchTexts(document);
              // Charge the retained UTF-16 code units without encoding copies of every label.
              const byteLength = texts.reduce((sum, text) => sum + text.length, 0) * Uint16Array.BYTES_PER_ELEMENT;
              if (this.#cachedBytes + this.#pendingBytes + byteLength <= REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES) {
                this.#searchTexts.set(key, { texts, byteLength });
                this.#cachedBytes += byteLength;
              }
              return texts;
            })),
          ))),
      Effect.map((texts) => entrySearchTextsMatch(texts, query)),
    ));
  };

  #run<A, E>(effect: Effect.Effect<A, E>): Promise<A> {
    return runPromise(effect, { runner: this.#runner });
  }

  #loadDocument(
    packageId: string,
    version: string,
    options: WorkshopConsumerReleaseContentRequestOptions = {},
    search = false,
  ): Effect.Effect<VerifiedReleaseDocument, unknown> {
    return Effect.try({
      try: () => this.#planDocument(packageId, version, options),
      catch: (cause) => cause,
    }).pipe(Effect.flatMap((plan) => {
      if (plan.kind === 'cached') {
        return Effect.succeed({ document: plan.document.document, opened: Effect.succeed(plan.document) });
      }
      if (plan.kind === 'join') return this.#awaitInFlight(plan.pending, search, options.signal);
      // Wait only for the abandoned read to release its slot; its consumers
      // received its outcome.
      return Fiber.await(plan.pending.fiber).pipe(
        Effect.andThen(Effect.suspend(() => this.#loadDocument(packageId, version, options, search))),
      );
    }));
  }

  #planDocument(
    packageId: string,
    version: string,
    options: WorkshopConsumerReleaseContentRequestOptions,
  ): DocumentPlan {
    this.#assertActive();
    if (options.signal?.aborted) {
      throw new WorkshopConsumerReleaseContentCancelledError();
    }
    const key = releaseContentKey(packageId, version);
    const cached = this.#cache.get(key);
    if (cached) {
      this.#touch(key, cached);
      return { kind: 'cached', document: cached };
    }
    this.#assertFresh();

    const existing = this.#inFlight.get(key);
    if (existing) {
      return existing.abandoned
        ? { kind: 'after-abandoned', pending: existing }
        : { kind: 'join', pending: existing };
    }

    const workshopPackage = findVisiblePackage(this.#handle.index, packageId);
    const release = workshopPackage && findVisibleRelease(workshopPackage, version, 'listed');
    if (!release) {
      throw new WorkshopConsumerReleaseContentError('RELEASE_NOT_FOUND');
    }
    const millisecondsUntilExpiry = (
      this.#handle.expiresAtEpochMilliseconds - this.#now()
    );
    if (millisecondsUntilExpiry <= 0) {
      throw new WorkshopConsumerReleaseContentError('SNAPSHOT_EXPIRED');
    }
    if (this.#inFlight.size >= MAX_PENDING_RELEASE_DOCUMENTS) {
      // A search in handoff must never displace an active read.
      for (const pending of this.#inFlight.values()) {
        if (pending.consumers.size !== 0) continue;
        this.#abandon(pending);
        return { kind: 'after-abandoned', pending };
      }
      throw profileLimitFailure(new RegistryClientProfileLimitExceededError(
        'releases', this.#inFlight.size + 1, MAX_PENDING_RELEASE_DOCUMENTS,
      ));
    }
    this.#evictForReservation(release.releaseDocument.byteLength);

    const url = registryContentUrl(
      this.#handle.descriptor.contentBaseUrl,
      release.releaseDocument.pathname,
    );
    if (url === null) {
      throw new WorkshopConsumerReleaseContentError('INTERNAL');
    }

    const byteLength = release.releaseDocument.byteLength;
    this.#pendingBytes += byteLength;
    const expiresBeforeDeadline = (
      millisecondsUntilExpiry
      <= RELEASE_DOCUMENT_DEADLINE_MS
    );
    let stage: 'fetch' | 'verify' = 'fetch';
    const current = Effect.try({
      try: () => this.#assertCurrent(),
      catch: (cause) => cause,
    });
    const read = current.pipe(
      Effect.andThen(readReleaseDocumentBytes({ url, byteLength }, { fetch: this.#fetch })),
      Effect.tap(() => current),
      Effect.flatMap((bytes) => {
        stage = 'verify';
        return Effect.tryPromise({
          try: () => verifyReleaseDocumentBytesAgainstIndexReleaseV1(
            workshopPackage,
            version,
            bytes,
          ),
          catch: (cause) => cause,
        });
      }),
      Effect.tap(() => current),
    );
    const document = read.pipe(
      // The request's deadline, on the session's clock: the earlier of the
      // document deadline and the snapshot's signed expiry.
      Effect.timeoutOrElse({
        duration: Math.min(RELEASE_DOCUMENT_DEADLINE_MS, millisecondsUntilExpiry),
        orElse: () => Effect.fail(expiresBeforeDeadline
          ? new WorkshopConsumerReleaseDocumentSnapshotExpiryError()
          : new WorkshopConsumerReleaseDocumentDeadlineError()),
      }),
      // A bug while reading is reported below, as the failure of its step.
      failWithRecordedDefects,
      Effect.catch((error) => Effect.fail(this.#documentFailure(error, {
        stage, packageId, version, release,
      }))),
      Effect.ensuring(Effect.sync(() => { this.#pendingBytes -= byteLength; })),
      Effect.flatMap((verified) => Effect.cached(Effect.try({
        try: () => {
          const assets = projectOrderedReleaseAssets(this.#handle.descriptor.contentBaseUrl, verified.wire);
          const overview = deepFreeze(projectConsumerReleaseContent(assets, release, verified.wire));
          const entry = Object.freeze({
            document: verified.wire,
            assets,
            imagesByUrl: indexReleaseImages(assets),
            overview,
            byteLength: verified.identity.byteLength,
          });
          this.#assertCurrent();
          this.#cacheDocument(key, entry);
          return entry;
        },
        catch: (error) => this.#documentFailure(error, { stage: 'project', packageId, version, release }),
      })).pipe(Effect.map((opened) => ({ document: verified.wire, opened })))),
    );
    const fiber = fork(document, { runner: this.#runner, onFailure: failureReachesConsumers });
    const pending: InFlightReleaseDocument = {
      consumers: new Set<symbol>(),
      fiber,
      abandoned: false,
    };
    this.#inFlight.set(key, pending);
    fiber.addObserver(() => {
      if (this.#inFlight.get(key) === pending) this.#inFlight.delete(key);
    });
    return { kind: 'join', pending };
  }

  #documentFailure(
    error: unknown,
    context: Readonly<{
      stage: 'fetch' | 'verify' | 'project';
      packageId: string;
      version: string;
      release: RegistryAvailablePackageV6['releases'][number];
    }>,
  ): unknown {
    if (error instanceof WorkshopConsumerReleaseDocumentSnapshotExpiryError) {
      return new WorkshopConsumerReleaseContentError('SNAPSHOT_EXPIRED', { cause: error });
    }
    if (error instanceof WorkshopConsumerReleaseContentError) return error;
    if (error instanceof RegistryClientProfileLimitExceededError) {
      return profileLimitFailure(error);
    }
    const { stage, packageId, version, release } = context;
    const failure = new WorkshopConsumerReleaseContentError(
      'RELEASE_DOCUMENT_INVALID',
      { cause: error, stage, reason: documentFailureReason(error, stage) },
      {
        packageId,
        version,
        documentBytes: release.releaseDocument.byteLength,
        entryCount: registryReleaseRuntimeEntryCount(release.counts),
        worldbookEntryCount: release.counts.worldbookEntries,
        characterEntryCount: release.counts.characterEntries,
        regexEntryCount: release.counts.regexEntries,
        openingPresetCount: release.counts.openingPresets,
        styleCount: release.counts.styles,
        assetCount: release.counts.assets,
        cachedDocumentCount: this.#cache.size,
        cachedBytes: this.#cachedBytes,
        pendingDocumentCount: this.#inFlight.size,
        pendingBytes: this.#pendingBytes,
        ...(error instanceof WorkshopConsumerReleaseDocumentDeadlineError
          ? { deadlineMs: RELEASE_DOCUMENT_DEADLINE_MS } : {}),
      },
    );
    reportWorkshopClientFailure(failure, {
      subsystem: 'registry', operation: 'load_release_document',
    });
    return failure;
  }

  readonly query = (
    packageId: string,
    version: string,
    viewInput: ConsumerReleaseContentViewV1,
    options: WorkshopConsumerReleaseContentRequestOptions = {},
  ): Promise<WorkshopConsumerReleaseContentViewResultV1> => this.#run(Effect.try({
    try: () => this.#queryNow(packageId, version, viewInput, options),
    catch: (cause) => cause,
  }));

  #queryNow(
    packageId: string,
    version: string,
    viewInput: ConsumerReleaseContentViewV1,
    options: WorkshopConsumerReleaseContentRequestOptions,
  ): WorkshopConsumerReleaseContentViewResultV1 {
    this.#assertActive();
    if (options.signal?.aborted) {
      throw new WorkshopConsumerReleaseContentCancelledError();
    }
    const key = releaseContentKey(packageId, version);
    const cached = this.#cache.get(key);
    if (!cached) {
      throw new WorkshopConsumerReleaseContentError('CONTENT_NOT_LOADED');
    }
    const parsed = consumerReleaseContentViewSchemaV1.safeParse(viewInput);
    if (!parsed.success) {
      throw new WorkshopConsumerReleaseContentError('QUERY_INVALID', { cause: parsed.error });
    }

    try {
      const view = parsed.data;
      let result: WorkshopConsumerReleaseContentViewResultV1;
      if (view.kind === 'entries') {
        result = {
          kind: 'entries',
          projection: projectConsumerReleaseEntryPage(
            packageId,
            version,
            cached.document,
            view.offset,
          ),
        };
      } else if (view.kind === 'assets') {
        result = {
          kind: 'assets',
          projection: projectConsumerReleaseAssetPage(
            packageId,
            version,
            cached.assets,
            view.offset,
          ),
        };
      } else if (view.kind === 'styles') {
        result = {
          kind: 'styles',
          projection: projectConsumerReleaseStylePage(
            packageId,
            version,
            cached.document,
            view.offset,
          ),
        };
      } else if (view.kind === 'readme') {
        result = {
          kind: 'readme',
          projection: projectConsumerReleaseReadmePage(
            packageId,
            version,
            cached.document,
            view.offset,
            cached.overview.readme.totalByteLength,
          ),
        };
      } else if (view.kind === 'entry-detail') {
        result = {
          kind: 'entry-detail',
          projection: projectConsumerReleaseEntryDetailPage(
            cached.imagesByUrl,
            packageId,
            version,
            cached.document,
            view.entryId,
            view.offset,
            view.collection,
            this.#textSourceReader(cached),
          ),
        };
      } else {
        result = {
          kind: 'style-detail',
          projection: projectConsumerReleaseStyleDetailPage(
            packageId,
            version,
            cached.document,
            view.path,
            view.offset,
            this.#textSourceReader(cached),
          ),
        };
      }
      if (options.signal?.aborted) {
        throw new WorkshopConsumerReleaseContentCancelledError();
      }
      this.#touch(key, cached);
      return deepFreeze(result);
    } catch (error) {
      if (error instanceof WorkshopConsumerReleaseContentCancelledError) {
        throw error;
      }
      if (error instanceof RegistryClientProfileLimitExceededError) {
        throw profileLimitFailure(error);
      }
      const failure = new WorkshopConsumerReleaseContentError('QUERY_INVALID', {
        cause: error, stage: 'query', reason: 'RELEASE_DOCUMENT_PROJECTION_FAILED',
      }, {
        packageId, version, documentBytes: cached.byteLength,
        viewKind: parsed.data.kind, offset: parsed.data.offset,
      });
      reportWorkshopClientFailure(failure, {
        subsystem: 'registry', operation: 'query_release_document',
      });
      throw failure;
    }
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    for (const pending of this.#inFlight.values()) this.#abandon(pending);
    this.#inFlight.clear();
    this.#cache.clear();
    this.#searchTexts.clear();
    this.#activeSource = null;
    this.#cachedBytes = 0;
  }

  /**
   * Keeps the source of the selection being paged, so each page cuts from one
   * formatted source and its known length. Another selection or document
   * replaces it; a source that does not fit the session budget is not kept.
   */
  #textSourceReader(cached: CachedReleaseDocument): ConsumerReleaseTextSourceReader {
    return (selection, format) => {
      const active = this.#activeSource;
      if (active?.document === cached && active.selection === selection) return active.text;
      this.#releaseActiveSource();
      const text = measureConsumerReleaseTextSource(format());
      if (
        this.#cachedBytes + this.#pendingBytes + text.byteLength
          <= REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES
      ) {
        this.#activeSource = Object.freeze({ document: cached, selection, text });
        this.#cachedBytes += text.byteLength;
      }
      return text;
    };
  }

  /** Releases the active source, or only the one of `document` when given. */
  #releaseActiveSource(document?: CachedReleaseDocument): void {
    const active = this.#activeSource;
    if (!active || (document !== undefined && active.document !== document)) return;
    this.#activeSource = null;
    this.#cachedBytes -= active.text.byteLength;
  }

  #assertActive(): void {
    if (this.#disposed) {
      throw new WorkshopConsumerReleaseContentError('INTERNAL');
    }
  }

  #assertFresh(): void {
    if (!this.#handle.isFreshAt(this.#now())) {
      throw new WorkshopConsumerReleaseContentError('SNAPSHOT_EXPIRED');
    }
  }

  #assertCurrent(): void {
    this.#assertActive();
    this.#assertFresh();
  }

  /**
   * Waits for a shared read until it settles or this consumer's `signal`
   * aborts; the last consumer to leave abandons the read.
   */
  #awaitInFlight(
    pending: InFlightReleaseDocument,
    search: boolean,
    signal?: AbortSignal,
  ): Effect.Effect<VerifiedReleaseDocument, unknown> {
    return Effect.suspend(() => {
      if (signal?.aborted) {
        if (pending.consumers.size === 0) this.#abandon(pending);
        return Effect.fail(new WorkshopConsumerReleaseContentCancelledError());
      }
      const consumer = Symbol('release-document-consumer');
      pending.consumers.add(consumer);
      const settled = Fiber.await(pending.fiber).pipe(
        Effect.flatMap((exit) => {
          if (signal?.aborted) return Effect.fail(new WorkshopConsumerReleaseContentCancelledError());
          return Exit.isSuccess(exit) ? Effect.succeed(exit.value) : Effect.fail(consumerFailure(exit.cause));
        }),
        Effect.ensuring(Effect.sync(() => { pending.consumers.delete(consumer); })),
      );
      if (signal === undefined) return settled;
      const cancelled = nextEvent(signal, 'abort').pipe(
        Effect.andThen(Effect.sync(() => {
          pending.consumers.delete(consumer);
        })),
        // The replacement query can join this document during the same render
        // turn, even when it first skips earlier, already indexed candidates.
        Effect.andThen(() => search && pending.consumers.size === 0 ? timerSleep(0) : Effect.void),
        Effect.andThen(Effect.sync(() => {
          if (pending.consumers.size === 0) this.#abandon(pending);
        })),
        Effect.andThen(Effect.fail(new WorkshopConsumerReleaseContentCancelledError())),
      );
      return Effect.raceFirst(settled, cancelled);
    });
  }

  #abandon(pending: InFlightReleaseDocument): void {
    if (pending.abandoned) return;
    pending.abandoned = true;
    pending.fiber.interruptUnsafe();
  }

  /** Removes one cached document with the active source cut from it. */
  #evictCached(key: string): void {
    const evicted = this.#cache.get(key);
    if (!evicted) return;
    this.#cache.delete(key);
    this.#cachedBytes -= evicted.byteLength;
    this.#releaseActiveSource(evicted);
  }

  #touch(key: string, cached: CachedReleaseDocument): void {
    this.#cache.delete(key);
    this.#cache.set(key, cached);
  }

  #makeRoomForDocument(byteLength: number): void {
    for (const [key, entry] of this.#searchTexts) {
      if (this.#cachedBytes + this.#pendingBytes + byteLength <= REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES) break;
      this.#searchTexts.delete(key);
      this.#cachedBytes -= entry.byteLength;
    }
  }

  #evictForReservation(byteLength: number): void {
    this.#makeRoomForDocument(byteLength);
    while (
      this.#cachedBytes + this.#pendingBytes + byteLength
        > REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES
    ) {
      // The active source gives way before any document does.
      if (this.#activeSource) {
        this.#releaseActiveSource();
        continue;
      }
      const oldestKey = this.#cache.keys().next().value;
      if (typeof oldestKey !== 'string') {
        throw profileLimitFailure(new RegistryClientProfileLimitExceededError(
          'releaseDocumentBytes',
          this.#cachedBytes + this.#pendingBytes + byteLength,
          REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES,
        ));
      }
      this.#evictCached(oldestKey);
    }
  }

  #cacheDocument(key: string, cached: CachedReleaseDocument): void {
    this.#evictCached(key);
    this.#makeRoomForDocument(cached.byteLength);
    while (
      this.#cache.size >= MAX_CACHED_RELEASE_DOCUMENTS
      || this.#cachedBytes + this.#pendingBytes + cached.byteLength
        > REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES
    ) {
      if (this.#cache.size < MAX_CACHED_RELEASE_DOCUMENTS && this.#activeSource) {
        this.#releaseActiveSource();
        continue;
      }
      const oldestKey = this.#cache.keys().next().value;
      if (typeof oldestKey !== 'string') break;
      this.#evictCached(oldestKey);
    }
    this.#cache.set(key, cached);
    this.#cachedBytes += cached.byteLength;
  }
}

export function createWorkshopConsumerReleaseContentSession(
  options: WorkshopConsumerReleaseContentSessionOptions,
): WorkshopConsumerReleaseContentSessionPort {
  return new WorkshopConsumerReleaseContentSession(options);
}
