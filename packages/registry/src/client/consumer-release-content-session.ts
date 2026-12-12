import { z } from 'zod';
import { reportWorkshopClientFailure } from '@daoyuan/workshop-observability/browser-reporter';

import {
  MAX_PUBLIC_RELEASE_ASSET_ITEMS,
} from '@daoyuan/registry/domain/contracts';
import {
  REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES,
  RegistryClientProfileLimitExceededError,
  verifyReleaseDocumentBytesAgainstIndexReleaseV1,
  type RegistryAvailablePackageV6,
  registryReleaseRuntimeEntryCount,
} from '@daoyuan/domain/registry/snapshot';
import { RELEASE_DOCUMENT_MAX_ENTRIES } from '@daoyuan/domain/registry/snapshot-limits';
import {
  releaseDocumentMatchesEntryQuery,
  consumerReleaseEntryIdSchemaV1,
  consumerReleaseStylePathSchemaV1,
  projectConsumerReleaseAssetPage,
  projectConsumerReleaseContent,
  projectConsumerReleaseEntryDetailPage,
  projectConsumerReleaseEntryPage,
  projectConsumerReleaseReadmePage,
  projectConsumerReleaseStyleDetailPage,
  projectConsumerReleaseStylePage,
  type ConsumerReleaseContentV1,
} from '@daoyuan/registry/domain/release-document-presentation';
import * as Effect from 'effect/Effect';

import { fork, type EffectRunner } from '@daoyuan/effect-kit/run';
import { timerSleep } from '@daoyuan/effect-kit/timers';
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
  type WorkshopConsumerReleaseContentViewV1,
} from './consumer-contracts';
import {
  fetchAuthenticatedReleaseDocumentBytes,
  type WorkshopConsumerReleaseDocumentFetch,
} from './authenticated-release-document-fetch';
import type { WorkshopRegistrySnapshotHandle } from './snapshot-client';

const MAX_PENDING_RELEASE_DOCUMENTS = 6;
const MAX_CACHED_RELEASE_DOCUMENTS = 4;
export const RELEASE_DOCUMENT_DEADLINE_MS = 30_000;

class WorkshopConsumerReleaseDocumentDeadlineError extends Error {}
class WorkshopConsumerReleaseDocumentSnapshotExpiryError extends Error {}

const releaseContentViewSchemaV1 = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('entries'),
    offset: z.number().int().nonnegative()
      .max(RELEASE_DOCUMENT_MAX_ENTRIES).safe(),
  }),
  z.object({
    kind: z.literal('assets'),
    offset: z.number().int().nonnegative()
      .max(MAX_PUBLIC_RELEASE_ASSET_ITEMS).safe(),
  }),
  z.object({
    kind: z.literal('styles'),
    offset: z.number().int().nonnegative().safe(),
  }),
  z.object({
    kind: z.literal('readme'),
    offset: z.number().int().nonnegative().safe(),
  }),
  z.object({
    kind: z.literal('entry-detail'),
    collection: z.literal('opening-presets').optional(),
    entryId: consumerReleaseEntryIdSchemaV1,
    offset: z.number().int().nonnegative().safe(),
  }),
  z.object({
    kind: z.literal('style-detail'),
    path: consumerReleaseStylePathSchemaV1,
    offset: z.number().int().nonnegative().safe(),
  }),
]);

type CachedReleaseDocument = Readonly<{
  workshopPackage: RegistryAvailablePackageV6;
  version: string;
  document: Awaited<
    ReturnType<typeof verifyReleaseDocumentBytesAgainstIndexReleaseV1>
  >['wire'];
  overview: ConsumerReleaseContentV1;
  byteLength: number;
}>;

type InFlightReleaseDocument = Readonly<{
  controller: AbortController;
  byteLength: number;
  consumers: Set<symbol>;
  promise: Promise<CachedReleaseDocument>;
}>;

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

function freezeTree<Output>(value: Output): Output {
  const visited = new WeakSet<object>();
  const freeze = (input: unknown): void => {
    if (typeof input !== 'object' || input === null || visited.has(input)) return;
    visited.add(input);
    for (const child of Object.values(input)) freeze(child);
    Object.freeze(input);
  };
  freeze(value);
  return value;
}

class WorkshopConsumerReleaseContentSession
implements WorkshopConsumerReleaseContentSessionPort {
  readonly #handle: WorkshopRegistrySnapshotHandle;
  readonly #now: () => number;
  readonly #fetch: WorkshopConsumerReleaseDocumentFetch | undefined;
  readonly #runner: EffectRunner;
  readonly #cache = new Map<string, CachedReleaseDocument>();
  readonly #inFlight = new Map<string, InFlightReleaseDocument>();
  #cachedBytes = 0;
  #pendingBytes = 0;
  #epoch = 0;
  #disposed = false;

  constructor(options: WorkshopConsumerReleaseContentSessionOptions) {
    this.#handle = options.handle;
    this.#runner = resolveSessionRunner(options);
    this.#now = resolveSessionNow(options.now, options.runner);
    this.#fetch = options.fetch;
  }

  readonly open = async (
    packageId: string,
    version: string,
    options: WorkshopConsumerReleaseContentRequestOptions = {},
  ): Promise<ConsumerReleaseContentV1> => {
    return (await this.#loadDocument(packageId, version, options)).overview;
  };

  readonly #loadDocument = async (
    packageId: string,
    version: string,
    options: WorkshopConsumerReleaseContentRequestOptions = {},
  ): Promise<CachedReleaseDocument> => {
    this.#assertActive();
    if (options.signal?.aborted) {
      throw new WorkshopConsumerReleaseContentCancelledError();
    }
    const key = releaseContentKey(packageId, version);
    const cached = this.#cache.get(key);
    if (cached) {
      this.#touch(key, cached);
      return cached;
    }
    this.#assertFresh();

    const existing = this.#inFlight.get(key);
    if (existing) {
      if (!existing.controller.signal.aborted) {
        return this.#awaitInFlight(existing, options.signal);
      }
      // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- this waits only for the aborted request to release its slot; its consumers received its failure
      await existing.promise.catch(() => undefined);
      this.#assertActive();
      return this.#loadDocument(packageId, version, options);
    }

    const workshopPackage = this.#handle.index.packages.find((candidate) => (
      candidate.packageId === packageId
      && candidate.availability === 'available'
    ));
    if (!workshopPackage || workshopPackage.availability !== 'available') {
      throw new WorkshopConsumerReleaseContentError('RELEASE_NOT_FOUND');
    }
    const release = workshopPackage.releases.find((candidate) => (
      candidate.version === version
    ));
    if (!release) {
      throw new WorkshopConsumerReleaseContentError('RELEASE_NOT_FOUND');
    }
    const millisecondsUntilExpiry = (
      this.#handle.expiresAtEpochMilliseconds - this.#now()
    );
    if (millisecondsUntilExpiry <= 0) {
      throw new WorkshopConsumerReleaseContentError('SNAPSHOT_EXPIRED');
    }
    if (
      this.#inFlight.size >= MAX_PENDING_RELEASE_DOCUMENTS
    ) {
      throw new WorkshopConsumerReleaseContentError(
        'CLIENT_PROFILE_LIMIT_EXCEEDED',
      );
    }
    this.#evictForReservation(release.releaseDocument.byteLength);

    const url = new URL(
      release.releaseDocument.pathname,
      this.#handle.descriptor.contentBaseUrl,
    ).toString();
    if (
      url !== `${this.#handle.descriptor.contentBaseUrl}`
        + release.releaseDocument.pathname
    ) {
      throw new WorkshopConsumerReleaseContentError('INTERNAL');
    }

    const controller = new AbortController();
    const epoch = this.#epoch;
    let pendingBytesReserved = true;
    this.#pendingBytes += release.releaseDocument.byteLength;
    const expiresBeforeDeadline = (
      millisecondsUntilExpiry
      <= RELEASE_DOCUMENT_DEADLINE_MS
    );
    // The request's deadline, on the session's clock: the earlier of the
    // document deadline and the snapshot's signed expiry.
    const deadline = fork(timerSleep(Math.min(
      RELEASE_DOCUMENT_DEADLINE_MS,
      millisecondsUntilExpiry,
    )).pipe(Effect.andThen(Effect.sync(() => controller.abort(
      expiresBeforeDeadline
        ? new WorkshopConsumerReleaseDocumentSnapshotExpiryError()
        : new WorkshopConsumerReleaseDocumentDeadlineError(),
    )))), { runner: this.#runner });
    let stage: 'fetch' | 'verify' | 'project' = 'fetch';
    const promise = (async (): Promise<CachedReleaseDocument> => {
      this.#assertCurrent(epoch, controller.signal, true);
      const bytes = await fetchAuthenticatedReleaseDocumentBytes({
        url,
        byteLength: release.releaseDocument.byteLength,
      }, {
        fetch: this.#fetch,
        signal: controller.signal,
      });
      this.#assertCurrent(epoch, controller.signal, true);
      stage = 'verify';
      const verified = await verifyReleaseDocumentBytesAgainstIndexReleaseV1(
        workshopPackage,
        version,
        bytes,
      );
      this.#assertCurrent(epoch, controller.signal, true);
      stage = 'project';
      const overview = freezeTree(projectConsumerReleaseContent(
        this.#handle.descriptor.contentBaseUrl,
        release,
        verified.wire,
      ));
      const entry = Object.freeze({
        workshopPackage,
        version: release.version,
        document: verified.wire,
        overview,
        byteLength: verified.identity.byteLength,
      });
      this.#assertCurrent(epoch, controller.signal, true);
      this.#pendingBytes = Math.max(
        0,
        this.#pendingBytes - release.releaseDocument.byteLength,
      );
      pendingBytesReserved = false;
      this.#cacheDocument(key, entry);
      return entry;
    })().catch((error: unknown) => {
      if (controller.signal.aborted) {
        if (
          controller.signal.reason
          instanceof WorkshopConsumerReleaseDocumentSnapshotExpiryError
        ) {
          throw new WorkshopConsumerReleaseContentError('SNAPSHOT_EXPIRED', { cause: error });
        }
        if (!(controller.signal.reason instanceof WorkshopConsumerReleaseDocumentDeadlineError)) {
          throw new WorkshopConsumerReleaseContentCancelledError({ cause: error });
        }
      }
      if (error instanceof WorkshopConsumerReleaseContentError) throw error;
      if (error instanceof RegistryClientProfileLimitExceededError) {
        throw new WorkshopConsumerReleaseContentError(
          'CLIENT_PROFILE_LIMIT_EXCEEDED',
          { cause: error },
        );
      }
      const failure = new WorkshopConsumerReleaseContentError(
        'RELEASE_DOCUMENT_INVALID',
        { cause: controller.signal.aborted ? controller.signal.reason : error },
        {
          stage,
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
          ...(controller.signal.reason instanceof WorkshopConsumerReleaseDocumentDeadlineError
            ? { deadlineMs: RELEASE_DOCUMENT_DEADLINE_MS } : {}),
        },
      );
      reportWorkshopClientFailure(failure, {
        subsystem: 'registry', operation: 'load_release_document',
      });
      throw failure;
    }).finally(() => {
      deadline.interruptUnsafe();
      if (this.#inFlight.get(key)?.promise === promise) {
        this.#inFlight.delete(key);
      }
      if (pendingBytesReserved) {
        this.#pendingBytes = Math.max(
          0,
          this.#pendingBytes - release.releaseDocument.byteLength,
        );
      }
    });
    const pending = Object.freeze({
      controller,
      byteLength: release.releaseDocument.byteLength,
      consumers: new Set<symbol>(),
      promise,
    });
    this.#inFlight.set(key, pending);
    return this.#awaitInFlight(pending, options.signal);
  };

  readonly matchesEntries = async (packageId: string, version: string, query: string, signal: AbortSignal): Promise<boolean> => {
    const loaded = await this.#loadDocument(packageId, version, { signal });
    this.#assertActive();
    if (signal.aborted) throw new WorkshopConsumerReleaseContentCancelledError();
    return releaseDocumentMatchesEntryQuery(loaded.document, query);
  };

  readonly query = async (
    packageId: string,
    version: string,
    viewInput: WorkshopConsumerReleaseContentViewV1,
    options: WorkshopConsumerReleaseContentRequestOptions = {},
  ): Promise<WorkshopConsumerReleaseContentViewResultV1> => {
    this.#assertActive();
    if (options.signal?.aborted) {
      throw new WorkshopConsumerReleaseContentCancelledError();
    }
    const cached = this.#cache.get(releaseContentKey(packageId, version));
    if (!cached) {
      throw new WorkshopConsumerReleaseContentError('CONTENT_NOT_LOADED');
    }
    const parsed = releaseContentViewSchemaV1.safeParse(viewInput);
    if (!parsed.success) {
      throw new WorkshopConsumerReleaseContentError('QUERY_INVALID');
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
            this.#handle.descriptor.contentBaseUrl,
            packageId,
            version,
            cached.document,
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
          ),
        };
      } else if (view.kind === 'entry-detail') {
        result = {
          kind: 'entry-detail',
          projection: projectConsumerReleaseEntryDetailPage(
            this.#handle.descriptor.contentBaseUrl,
            packageId,
            version,
            cached.document,
            view.entryId,
            view.offset,
            view.collection,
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
          ),
        };
      }
      if (options.signal?.aborted) {
        throw new WorkshopConsumerReleaseContentCancelledError();
      }
      this.#touch(releaseContentKey(packageId, version), cached);
      return freezeTree(result);
    } catch (error) {
      if (error instanceof WorkshopConsumerReleaseContentCancelledError) {
        throw error;
      }
      if (error instanceof RegistryClientProfileLimitExceededError) {
        throw new WorkshopConsumerReleaseContentError(
          'CLIENT_PROFILE_LIMIT_EXCEEDED',
          { cause: error },
        );
      }
      const failure = new WorkshopConsumerReleaseContentError('QUERY_INVALID', { cause: error }, {
        stage: 'query', packageId, version, documentBytes: cached.byteLength,
        viewKind: parsed.data.kind, offset: parsed.data.offset,
      });
      reportWorkshopClientFailure(failure, {
        subsystem: 'registry', operation: 'query_release_document',
      });
      throw failure;
    }
  };

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#epoch += 1;
    for (const pending of this.#inFlight.values()) pending.controller.abort();
    this.#inFlight.clear();
    this.#cache.clear();
    this.#cachedBytes = 0;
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

  #assertCurrent(
    epoch: number,
    signal: AbortSignal,
    requireFresh: boolean,
  ): void {
    if (signal.aborted) {
      throw new WorkshopConsumerReleaseContentCancelledError();
    }
    if (this.#disposed || this.#epoch !== epoch) {
      throw new WorkshopConsumerReleaseContentError('INTERNAL');
    }
    if (requireFresh) this.#assertFresh();
  }

  #awaitInFlight(
    pending: InFlightReleaseDocument,
    signal?: AbortSignal,
  ): Promise<CachedReleaseDocument> {
    if (signal?.aborted) {
      if (
        pending.consumers.size === 0
        && !pending.controller.signal.aborted
      ) {
        pending.controller.abort();
      }
      return Promise.reject(
        new WorkshopConsumerReleaseContentCancelledError(),
      );
    }
    const consumer = Symbol('release-document-consumer');
    pending.consumers.add(consumer);
    return new Promise<CachedReleaseDocument>((resolve, reject) => {
      let settled = false;
      const finish = (
        operation: () => void,
        abortWhenUnused: boolean,
      ): void => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener('abort', abort);
        pending.consumers.delete(consumer);
        if (
          abortWhenUnused
          && pending.consumers.size === 0
          && !pending.controller.signal.aborted
        ) {
          pending.controller.abort();
        }
        operation();
      };
      const abort = (): void => finish(
        () => reject(new WorkshopConsumerReleaseContentCancelledError()),
        true,
      );
      signal?.addEventListener('abort', abort, { once: true });
      if (signal?.aborted) {
        abort();
        return;
      }
      pending.promise.then(
        (value) => finish(() => resolve(value), false),
        (error: unknown) => finish(
          () => reject(error instanceof Error
            ? error
            : new WorkshopConsumerReleaseContentError('INTERNAL')),
          false,
        ),
      );
    });
  }

  #touch(key: string, cached: CachedReleaseDocument): void {
    this.#cache.delete(key);
    this.#cache.set(key, cached);
  }

  #evictForReservation(byteLength: number): void {
    if (
      !Number.isSafeInteger(byteLength)
      || byteLength < 1
      || byteLength > REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES
    ) {
      throw new WorkshopConsumerReleaseContentError(
        'CLIENT_PROFILE_LIMIT_EXCEEDED',
      );
    }
    while (
      this.#cachedBytes + this.#pendingBytes + byteLength
        > REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES
    ) {
      const oldestKey = this.#cache.keys().next().value;
      if (typeof oldestKey !== 'string') {
        throw new WorkshopConsumerReleaseContentError(
          'CLIENT_PROFILE_LIMIT_EXCEEDED',
        );
      }
      const oldest = this.#cache.get(oldestKey);
      this.#cache.delete(oldestKey);
      if (oldest) this.#cachedBytes -= oldest.byteLength;
    }
  }

  #cacheDocument(key: string, cached: CachedReleaseDocument): void {
    if (cached.byteLength > REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES) {
      throw new WorkshopConsumerReleaseContentError(
        'CLIENT_PROFILE_LIMIT_EXCEEDED',
      );
    }
    const replaced = this.#cache.get(key);
    if (replaced) {
      this.#cachedBytes -= replaced.byteLength;
      this.#cache.delete(key);
    }
    while (
      this.#cache.size >= MAX_CACHED_RELEASE_DOCUMENTS
      || this.#cachedBytes + this.#pendingBytes + cached.byteLength
        > REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES
    ) {
      const oldestKey = this.#cache.keys().next().value;
      if (typeof oldestKey !== 'string') break;
      const oldest = this.#cache.get(oldestKey);
      this.#cache.delete(oldestKey);
      if (oldest) this.#cachedBytes -= oldest.byteLength;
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
