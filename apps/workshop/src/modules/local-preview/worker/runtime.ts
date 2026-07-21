import {
  applyLocalPreviewDirectSwitchActionV1,
  applyLocalPreviewPackageContentOperationV1,
  bindLocalSnapshotToCardManifest,
  createLocalPreviewActualStateV1,
  createLocalPreviewPackageContentStateV1,
  createLocalPreviewProposalStateV1,
  decodeLocalSnapshotBytes,
  hydrateExactReleaseDocumentClosureV1,
  isLocalSnapshotDecodeError,
  projectLocalPreviewPackageContentEntryDetailV1,
  projectLocalPreviewPackageContentInventoryV1,
  recognizeInstalledPackageReleases,
  ReleaseDocumentClosureHydrationError,
  synchronizeLocalPreviewPackageContentSwitchesV1,
  undoLocalPreviewProposalActionV1,
  type HydratedReleaseDocumentClosureV1,
  type InstalledPackageRecognitionV1,
  type LocalCardManifestBindingV1,
  type LocalPreviewActualStateV1,
  type LocalPreviewDirectSwitchActionV1,
  type LocalPreviewPackageContentOperationV1,
  type LocalPreviewPackageContentStateV1,
  type LocalPreviewProposalStateV1,
  type LocalSnapshotV1,
  type VerifiedPinnedRegistryIndexV1,
} from '@/modules/local-preview/domain';
import {
  consumerReleaseAssetPageCodec,
  consumerReleaseContentCodec,
  consumerReleaseEntryDetailPageCodec,
  consumerReleaseEntryPageCodec,
  consumerReleaseReadmePageCodec,
  consumerReleaseStyleDetailPageCodec,
  consumerReleaseStylePageCodec,
  createPublicIndexQuery,
  consumerDirectoryPageCodec,
  consumerExactReleasePageCodec,
  consumerPackagePageCodec,
  consumerPublisherPageCodec,
  projectConsumerReleaseAssetPage,
  projectConsumerReleaseContent,
  projectConsumerReleaseEntryDetailPage,
  projectConsumerReleaseEntryPage,
  projectConsumerReleaseReadmePage,
  projectConsumerReleaseStyleDetailPage,
  projectConsumerReleaseStylePage,
  RegistryClientProfileLimitExceededError,
  RegistrySnapshotFreshnessError,
  WorkshopRegistryError,
  verifyRegistryIndexBytesAgainstDescriptorV1,
  verifyReleaseDocumentBytesAgainstIndexReleaseV1,
  REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES,
  type ConsumerReleaseContentV1,
  type PublicIndexQuery,
  type RegistryAvailablePackageV1,
  type ReleaseDocumentWireV1,
  type RegistrySnapshotDescriptorWireV1,
} from '@/modules/registry/domain';
import {
  createEmptyLocalPreviewProjectionV1,
  createLocalPreviewEffectiveProposalStateV1,
  createLocalPreviewInteractionProjectionV1,
  createLocalPreviewProjectionV1,
  LocalPreviewViewModelProfileError,
  type LocalPreviewInteractionProjectionV1,
  type LocalPreviewProjectionV1,
} from '@/modules/local-preview/ui/view-model';

import {
  decodeWorkshopConsumerReleaseContentRequest,
  encodeWorkshopConsumerReleaseContentResponse,
  type WorkshopConsumerReleaseContentRequestV1,
  type WorkshopConsumerReleaseContentResponseV1,
} from './consumer-release-content-protocol';
import {
  decodeWorkshopConsumerRegistryRequest,
  encodeWorkshopConsumerRegistryResponse,
  type WorkshopConsumerRegistryQueryResultV1,
  type WorkshopConsumerRegistryRequestV1,
  type WorkshopConsumerRegistryResponseV1,
} from './consumer-registry-protocol';
import {
  decodeWorkshopLocalPreviewDetailRequest,
  encodeWorkshopLocalPreviewDetailResponse,
  type WorkshopLocalPreviewDetailErrorCodeV1,
  type WorkshopLocalPreviewDetailRequestV1,
  type WorkshopLocalPreviewDetailResponseV1,
} from './local-preview-detail-protocol';
import {
  decodeWorkshopPreviewWorkerRequest,
  encodeWorkshopPreviewWorkerResponse,
  workshopPreviewWorkerViewStateSchemaV2,
  type WorkshopPreviewWorkerErrorCodeV2,
  type WorkshopPreviewWorkerRequestV3,
  type WorkshopPreviewWorkerResponseV3,
  type WorkshopPreviewWorkerViewStateV2,
} from './protocol';

type PackageIntent = Readonly<{
  operation: 'add-unlocked' | 'pin' | 'remove';
  version: string | null;
}>;

type IntentUndo = Readonly<{
  kind: 'intent';
  packageId: string;
  previousIntent: PackageIntent | undefined;
  previousLock: string | undefined;
  previousExcluded: boolean;
}>;

type DirectSwitchUndo = Readonly<{
  kind: 'direct-switch';
  previousPackageContent: LocalPreviewPackageContentStateV1 | null;
}>;

type PackageContentUndo = Readonly<{
  kind: 'package-content';
  key: string;
  previousPackageContent: LocalPreviewPackageContentStateV1;
}>;

type WorkerUndo = IntentUndo | DirectSwitchUndo | PackageContentUndo;

type RegistryState = Readonly<{
  descriptor: RegistrySnapshotDescriptorWireV1;
  index: VerifiedPinnedRegistryIndexV1;
  query: PublicIndexQuery;
}>;

type PendingReleaseDocumentResource = Readonly<{
  packageId: string;
  version: string;
  url: string;
  byteLength: number;
}>;

type PendingReleaseDocumentHydration = Readonly<{
  lane: 'actual' | 'proposal';
  requestId: string;
  sessionEpoch: number;
  registry: RegistryState;
  selections: readonly Readonly<{ packageId: string; version: string }>[];
  resources: readonly PendingReleaseDocumentResource[];
}>;

type PendingConsumerReleaseContent = {
  readonly requestId: string;
  readonly continuationId: string;
  readonly sessionEpoch: number;
  readonly registry: RegistryState;
  readonly workshopPackage: RegistryAvailablePackageV1;
  readonly version: string;
  readonly byteLength: number;
};

type CachedConsumerReleaseContent = Readonly<{
  registry: RegistryState;
  workshopPackage: RegistryAvailablePackageV1;
  version: string;
  document: ReleaseDocumentWireV1;
  overview: ConsumerReleaseContentV1;
  byteLength: number;
}>;

type WorkerActionCheckpoint = Readonly<{
  sessionEpoch: number;
  readOnly: boolean;
  snapshot: LocalSnapshotV1 | null;
  hasImportedCard: boolean;
  binding: LocalCardManifestBindingV1 | null;
  recognition: InstalledPackageRecognitionV1 | null;
  closure: HydratedReleaseDocumentClosureV1 | null;
  actualState: LocalPreviewActualStateV1 | null;
  proposalState: LocalPreviewProposalStateV1 | null;
  packageContent: readonly (
    readonly [string, LocalPreviewPackageContentStateV1]
  )[];
  packageIntents: readonly (readonly [string, PackageIntent])[];
  locks: readonly (readonly [string, string])[];
  exclusions: readonly string[];
  undo: readonly WorkerUndo[];
  actualReleases: readonly (readonly [string, string])[];
  proposedReleases: readonly (readonly [string, string | null])[];
  lastStableProjection: LocalPreviewProjectionV1;
}>;

type WorkerExecutionOutcome =
  | Readonly<{
    kind: 'state';
    transition: WorkshopPreviewWorkerViewStateV2['transition'];
  }>
  | Readonly<{
    kind: 'release-document-fetch-plan';
    requestId: string;
    resources: readonly Readonly<{ url: string; byteLength: number }>[];
  }>;

export type WorkshopPreviewFirstCardMergeContextV1 = Readonly<{
  index: VerifiedPinnedRegistryIndexV1;
  snapshot: LocalSnapshotV1;
  binding: LocalCardManifestBindingV1;
  recognition: InstalledPackageRecognitionV1;
  stagedPackageIntents: ReadonlyMap<string, PackageIntent>;
}>;

/**
 * Pure Worker-local extension point for the future resolver adapter. It may
 * inspect private state in Worker memory, but must never perform I/O or return
 * private data to the main thread.
 */
export type WorkshopPreviewWorkerAnalysisHooksV1 = Readonly<{
  onFirstCardMerge?(
    context: WorkshopPreviewFirstCardMergeContextV1,
  ): void | Promise<void>;
}>;

export type WorkshopPreviewWorkerRuntimeOptions = Readonly<{
  postMessage(message: unknown): void;
  acceptRegistrySnapshotBytes: WorkshopPreviewWorkerRegistryAcceptancePort;
  now?: () => number;
  timer?: WorkshopPreviewWorkerTimer;
  hooks?: WorkshopPreviewWorkerAnalysisHooksV1;
}>;

export type WorkshopPreviewWorkerAcceptedRegistrySnapshot = Readonly<{
  descriptor: RegistrySnapshotDescriptorWireV1;
}>;

/** Production binds this to the Registry client's build-root-only acceptor. */
export type WorkshopPreviewWorkerRegistryAcceptancePort = (
  input: Readonly<{
    descriptorBytes: Uint8Array;
    indexBytes: Uint8Array;
    observedAtEpochMilliseconds: number;
  }>,
) => Promise<WorkshopPreviewWorkerAcceptedRegistrySnapshot>;

export type WorkshopPreviewWorkerTimer = Readonly<{
  set(callback: () => void, delayMilliseconds: number): unknown;
  clear(handle: unknown): void;
}>;

const MAX_TIMER_DELAY = 2_147_483_647;
const MAX_PENDING_CONSUMER_RELEASE_CONTENT = 16;
const MAX_CACHED_CONSUMER_RELEASE_DOCUMENTS = 4;
const defaultTimer: WorkshopPreviewWorkerTimer = Object.freeze({
  set: (callback, delayMilliseconds) => globalThis.setTimeout(
    callback,
    delayMilliseconds,
  ),
  clear: (handle) => globalThis.clearTimeout(
    handle as ReturnType<typeof setTimeout>,
  ),
});

function compareBinaryText(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function copyIntent(intent: PackageIntent | undefined): PackageIntent | undefined {
  return intent ? Object.freeze({ ...intent }) : undefined;
}

function consumerReleaseContentKey(packageId: string, version: string): string {
  return JSON.stringify([packageId, version]);
}

function localPreviewPackageContentKey(
  packageId: string,
  version: string,
): string {
  return `${packageId}\u0000${version}`;
}

export class WorkshopPreviewWorkerRuntime {
  readonly #postMessage: WorkshopPreviewWorkerRuntimeOptions['postMessage'];
  readonly #acceptRegistrySnapshotBytes: WorkshopPreviewWorkerRegistryAcceptancePort;
  readonly #now: () => number;
  readonly #timer: WorkshopPreviewWorkerTimer;
  readonly #hooks: WorkshopPreviewWorkerAnalysisHooksV1;

  #disposed = false;
  #latestRevision = -1;
  #latestActionId: string | null = null;
  #sessionEpoch = 0;
  #expiryTimer: unknown = null;
  #registry: RegistryState | null = null;
  #registryAttempted = false;
  #snapshot: LocalSnapshotV1 | null = null;
  #hasImportedCard = false;
  #binding: LocalCardManifestBindingV1 | null = null;
  #recognition: InstalledPackageRecognitionV1 | null = null;
  #closure: HydratedReleaseDocumentClosureV1 | null = null;
  #actualState: LocalPreviewActualStateV1 | null = null;
  #proposalState: LocalPreviewProposalStateV1 | null = null;
  #pendingHydration: PendingReleaseDocumentHydration | null = null;
  #consumerReleaseContentSequence = 0;
  #cachedConsumerReleaseDocumentBytes = 0;
  #readOnly = false;
  #lastStableProjection: LocalPreviewProjectionV1 =
    createEmptyLocalPreviewProjectionV1();

  readonly #packageIntents = new Map<string, PackageIntent>();
  readonly #locks = new Map<string, string>();
  readonly #exclusions = new Set<string>();
  readonly #undo = new Array<WorkerUndo>();
  readonly #packageContent = new Map<
    string,
    LocalPreviewPackageContentStateV1
  >();
  readonly #actualReleases = new Map<string, string>();
  readonly #proposedReleases = new Map<string, string | null>();
  readonly #seenActionIds = new Set<string>();
  readonly #pendingConsumerReleaseContent = new Map<
    string,
    PendingConsumerReleaseContent
  >();
  readonly #verifyingConsumerReleaseContent = new Map<
    string,
    PendingConsumerReleaseContent
  >();
  readonly #cachedConsumerReleaseContent = new Map<
    string,
    CachedConsumerReleaseContent
  >();

  constructor(options: WorkshopPreviewWorkerRuntimeOptions) {
    this.#postMessage = options.postMessage;
    this.#acceptRegistrySnapshotBytes = options.acceptRegistrySnapshotBytes;
    this.#now = options.now ?? Date.now;
    this.#timer = options.timer ?? defaultTimer;
    this.#hooks = options.hooks ?? Object.freeze({});
  }

  dispose(): void {
    this.#disposed = true;
    this.#clearExpiryTimer();
    this.#registry = null;
    this.#snapshot = null;
    this.#binding = null;
    this.#recognition = null;
    this.#closure = null;
    this.#actualState = null;
    this.#proposalState = null;
    this.#pendingHydration = null;
    this.#packageContent.clear();
    this.#pendingConsumerReleaseContent.clear();
    this.#verifyingConsumerReleaseContent.clear();
    this.#cachedConsumerReleaseContent.clear();
    this.#cachedConsumerReleaseDocumentBytes = 0;
    this.#packageIntents.clear();
    this.#locks.clear();
    this.#exclusions.clear();
    this.#undo.length = 0;
    this.#actualReleases.clear();
    this.#proposedReleases.clear();
    this.#seenActionIds.clear();
    this.#lastStableProjection = createEmptyLocalPreviewProjectionV1(
      'snapshot-expired',
    );
  }

  async handleMessage(input: unknown): Promise<boolean> {
    let contentRequest: WorkshopConsumerReleaseContentRequestV1 | null = null;
    try {
      contentRequest = decodeWorkshopConsumerReleaseContentRequest(input);
    } catch {
      // Consumer catalog and preview actions use independent protocol lineages.
    }
    if (contentRequest !== null) {
      return this.#handleConsumerReleaseContentRequest(contentRequest);
    }

    let detailRequest: WorkshopLocalPreviewDetailRequestV1 | null = null;
    try {
      detailRequest = decodeWorkshopLocalPreviewDetailRequest(input);
    } catch {
      // Selected preview details have their own bounded request lineage.
    }
    if (detailRequest !== null) {
      return this.#handleLocalPreviewDetailRequest(detailRequest);
    }

    let consumerRequest: WorkshopConsumerRegistryRequestV1 | null = null;
    try {
      consumerRequest = decodeWorkshopConsumerRegistryRequest(input);
    } catch {
      // The preview action protocol is an intentionally separate lineage.
    }
    if (consumerRequest !== null) {
      return this.#handleConsumerRegistryRequest(consumerRequest);
    }

    let request: WorkshopPreviewWorkerRequestV3;
    try {
      request = decodeWorkshopPreviewWorkerRequest(input);
    } catch {
      return false;
    }
    if (this.#disposed) return false;

    if (!this.#acceptAction(request)) {
      this.#emit({
        kind: 'stale',
        sessionRevision: request.sessionRevision,
        actionId: request.actionId,
      });
      return true;
    }

    this.#prepareAction(request);
    const checkpoint = this.#captureActionCheckpoint();

    try {
      this.#emit({
        kind: 'progress',
        sessionRevision: request.sessionRevision,
        actionId: request.actionId,
        state: this.#createViewState(null, true),
      });
      const actionEpoch = this.#sessionEpoch;
      const outcome = await this.#execute(request, actionEpoch);
      if (!this.#isCurrent(request)) return true;
      if (actionEpoch !== this.#sessionEpoch && this.#readOnly) return true;
      if (outcome.kind === 'release-document-fetch-plan') {
        if (this.#snapshotHasExpired()) {
          this.#restoreActionCheckpoint(checkpoint);
          this.#commitSnapshotExpiry(true);
          return true;
        }
        this.#emit({
          kind: 'release-document-fetch-plan',
          sessionRevision: request.sessionRevision,
          actionId: request.actionId,
          requestId: outcome.requestId,
          resources: [...outcome.resources],
        });
        return true;
      }
      const state = this.#createViewState(outcome.transition, false);
      if (this.#snapshotHasExpired()) {
        this.#restoreActionCheckpoint(checkpoint);
        this.#commitSnapshotExpiry(true);
        return true;
      }
      this.#emit({
        kind: 'state',
        sessionRevision: request.sessionRevision,
        actionId: request.actionId,
        state,
      });
    } catch (error) {
      if (error instanceof StaleActionCommitError) return true;
      if (!this.#isCurrent(request)) return true;
      this.#restoreActionCheckpoint(checkpoint);
      this.#expireIfNecessary(true);
      this.#emit({
        kind: 'error',
        sessionRevision: request.sessionRevision,
        actionId: request.actionId,
        code: this.#classifyError(error),
      });
    }
    return true;
  }

  async #handleConsumerRegistryRequest(
    request: WorkshopConsumerRegistryRequestV1,
  ): Promise<boolean> {
    if (this.#disposed) return false;
    const registry = this.#registry;
    if (registry === null) {
      this.#emitConsumerRegistry({
        channel: 'consumer-registry',
        requestId: request.requestId,
        status: 'error',
        code: 'REGISTRY_NOT_READY',
      });
      return true;
    }

    try {
      const result = await this.#executeConsumerRegistryQuery(
        registry.query,
        request,
      );
      if (this.#disposed || this.#registry !== registry) return true;
      this.#emitConsumerRegistry({
        channel: 'consumer-registry',
        requestId: request.requestId,
        status: 'success',
        result,
      });
    } catch (error) {
      if (this.#disposed || this.#registry !== registry) return true;
      const notFound = this.#consumerRegistryNotFoundResult(request, error);
      if (notFound !== null) {
        this.#emitConsumerRegistry({
          channel: 'consumer-registry',
          requestId: request.requestId,
          status: 'success',
          result: notFound,
        });
        return true;
      }
      this.#emitConsumerRegistry({
        channel: 'consumer-registry',
        requestId: request.requestId,
        status: 'error',
        code: error instanceof WorkshopRegistryError ? 'QUERY_INVALID' : 'INTERNAL',
      });
    }
    return true;
  }

  #handleLocalPreviewDetailRequest(
    request: WorkshopLocalPreviewDetailRequestV1,
  ): boolean {
    if (this.#disposed) return false;
    this.#expireIfNecessary(true);
    if (request.sessionRevision !== this.#latestRevision) {
      this.#emitLocalPreviewDetail({
        channel: 'local-preview-detail',
        requestId: request.requestId,
        sessionRevision: request.sessionRevision,
        status: 'stale',
      });
      return true;
    }

    try {
      if (request.kind === 'node') {
        const interaction = this.#createInteractionProjection();
        const node = interaction.nodes.find((candidate) => (
          candidate.kind === request.nodeKind
          && candidate.ownerId === request.ownerId
        ));
        if (!node) {
          this.#emitLocalPreviewDetailError(request, 'PREVIEW_NOT_READY');
          return true;
        }
        this.#emitLocalPreviewDetail({
          channel: 'local-preview-detail',
          requestId: request.requestId,
          sessionRevision: request.sessionRevision,
          status: 'success',
          result: { kind: 'node', node },
        });
        return true;
      }

      const content = this.#packageContent.get(localPreviewPackageContentKey(
        request.packageId,
        request.version,
      ));
      if (!content) {
        this.#emitLocalPreviewDetailError(request, 'PACKAGE_NOT_FOUND');
        return true;
      }
      const inventory = projectLocalPreviewPackageContentInventoryV1(content);
      const entry = inventory.entries.find((candidate) => (
        candidate.entryId === request.entryId
      ));
      if (!entry) {
        this.#emitLocalPreviewDetailError(request, 'ENTRY_NOT_FOUND');
        return true;
      }
      if (entry.actualContentStatus === 'unverified') {
        this.#emitLocalPreviewDetailError(request, 'CONTENT_UNVERIFIED');
        return true;
      }
      this.#emitLocalPreviewDetail({
        channel: 'local-preview-detail',
        requestId: request.requestId,
        sessionRevision: request.sessionRevision,
        status: 'success',
        result: {
          kind: 'package-entry-content',
          detail: projectLocalPreviewPackageContentEntryDetailV1(
            content,
            request.entryId,
          ),
        },
      });
    } catch (error) {
      this.#emitLocalPreviewDetailError(
        request,
        error instanceof LocalPreviewViewModelProfileError
          || error instanceof RegistryClientProfileLimitExceededError
          ? 'CLIENT_PROFILE_LIMIT_EXCEEDED'
          : 'INTERNAL',
      );
    }
    return true;
  }

  async #executeConsumerRegistryQuery(
    query: PublicIndexQuery,
    request: WorkshopConsumerRegistryRequestV1,
  ): Promise<WorkshopConsumerRegistryQueryResultV1> {
    if (request.query.kind === 'directory') {
      return {
        kind: 'directory',
        projection: consumerDirectoryPageCodec.encode(
          await query.getConsumerDirectoryPage(request.query.query),
        ),
      };
    }
    if (request.query.kind === 'publisher') {
      return {
        kind: 'publisher',
        projection: consumerPublisherPageCodec.encode(
          await query.getConsumerPublisherPage(
            request.query.publisherId,
            request.query.query,
          ),
        ),
      };
    }
    if (request.query.kind === 'latest-package') {
      return {
        kind: 'latest-package',
        projection: consumerPackagePageCodec.encode(
          query.getConsumerPackagePage(request.query.packageId),
        ),
      };
    }
    return {
      kind: 'exact-release',
      projection: consumerExactReleasePageCodec.encode(
        query.getConsumerExactReleasePage(
          request.query.packageId,
          request.query.version,
        ),
      ),
    };
  }

  #consumerRegistryNotFoundResult(
    request: WorkshopConsumerRegistryRequestV1,
    error: unknown,
  ): WorkshopConsumerRegistryQueryResultV1 | null {
    if (!(error instanceof WorkshopRegistryError)) return null;
    if (
      request.query.kind === 'publisher'
      && error.code === 'PUBLISHER_NOT_FOUND'
    ) {
      return {
        kind: 'not-found',
        resource: 'publisher',
      };
    }
    if (
      (request.query.kind === 'latest-package'
        || request.query.kind === 'exact-release')
      && error.code === 'PACKAGE_NOT_FOUND'
    ) {
      return {
        kind: 'not-found',
        resource: 'package',
      };
    }
    if (
      request.query.kind === 'exact-release'
      && error.code === 'RELEASE_NOT_FOUND'
    ) {
      return {
        kind: 'not-found',
        resource: 'release',
      };
    }
    return null;
  }

  async #handleConsumerReleaseContentRequest(
    request: WorkshopConsumerReleaseContentRequestV1,
  ): Promise<boolean> {
    if (this.#disposed) return false;
    const requestWasPending = this.#pendingConsumerReleaseContent.has(
      request.requestId,
    ) || this.#verifyingConsumerReleaseContent.has(request.requestId);
    this.#expireIfNecessary(true);
    if (request.kind === 'cancel') {
      this.#pendingConsumerReleaseContent.delete(request.requestId);
      this.#verifyingConsumerReleaseContent.delete(request.requestId);
      return true;
    }
    if (request.kind === 'complete' && this.#readOnly) {
      if (!requestWasPending) {
        this.#emitConsumerReleaseContentError(
          request.requestId,
          'SNAPSHOT_EXPIRED',
        );
      }
      return true;
    }
    const registry = this.#registry;
    if (registry === null) {
      this.#emitConsumerReleaseContentError(request.requestId, 'REGISTRY_NOT_READY');
      return true;
    }

    if (request.kind === 'open') {
      this.#openConsumerReleaseContent(registry, request);
      return true;
    }
    if (request.kind === 'query') {
      this.#queryConsumerReleaseContent(registry, request);
      return true;
    }

    await this.#completeConsumerReleaseContent(registry, request);
    return true;
  }

  #openConsumerReleaseContent(
    registry: RegistryState,
    request: Extract<WorkshopConsumerReleaseContentRequestV1, { kind: 'open' }>,
  ): void {
    if (
      this.#pendingConsumerReleaseContent.has(request.requestId)
      || this.#verifyingConsumerReleaseContent.has(request.requestId)
    ) {
      this.#emitConsumerReleaseContentError(
        request.requestId,
        'CLIENT_PROFILE_LIMIT_EXCEEDED',
      );
      return;
    }
    const key = consumerReleaseContentKey(request.packageId, request.version);
    const cached = this.#cachedConsumerReleaseContent.get(key);
    if (cached?.registry === registry) {
      this.#cachedConsumerReleaseContent.delete(key);
      this.#cachedConsumerReleaseContent.set(key, cached);
      this.#emitConsumerReleaseContent({
        channel: 'consumer-release-content',
        requestId: request.requestId,
        status: 'success',
        result: {
          kind: 'overview',
          projection: consumerReleaseContentCodec.encode(cached.overview),
        },
      });
      return;
    }
    if (this.#readOnly) {
      this.#emitConsumerReleaseContentError(request.requestId, 'SNAPSHOT_EXPIRED');
      return;
    }

    const workshopPackage = registry.index.wire.packages.find((candidate) => (
      candidate.packageId === request.packageId
    ));
    if (!workshopPackage || workshopPackage.availability !== 'available') {
      this.#emitConsumerReleaseContentError(request.requestId, 'RELEASE_NOT_FOUND');
      return;
    }
    const release = workshopPackage.releases.find((candidate) => (
      candidate.version === request.version
    ));
    if (!release) {
      this.#emitConsumerReleaseContentError(request.requestId, 'RELEASE_NOT_FOUND');
      return;
    }
    if (
      this.#pendingConsumerReleaseContent.size
        + this.#verifyingConsumerReleaseContent.size
        >= MAX_PENDING_CONSUMER_RELEASE_CONTENT
      || release.releaseDocument.byteLength
        > REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES
          - this.#consumerReleaseContentInFlightBytes()
    ) {
      this.#emitConsumerReleaseContentError(
        request.requestId,
        'CLIENT_PROFILE_LIMIT_EXCEEDED',
      );
      return;
    }

    const url = new URL(
      release.releaseDocument.pathname,
      registry.descriptor.contentBaseUrl,
    ).toString();
    if (url !== `${registry.descriptor.contentBaseUrl}${release.releaseDocument.pathname}`) {
      this.#emitConsumerReleaseContentError(request.requestId, 'INTERNAL');
      return;
    }
    const continuationId = `rd_${++this.#consumerReleaseContentSequence}`;
    this.#pendingConsumerReleaseContent.set(request.requestId, {
      requestId: request.requestId,
      continuationId,
      sessionEpoch: this.#sessionEpoch,
      registry,
      workshopPackage,
      version: release.version,
      byteLength: release.releaseDocument.byteLength,
    });
    this.#emitConsumerReleaseContent({
      channel: 'consumer-release-content',
      requestId: request.requestId,
      status: 'fetch',
      continuationId,
      resource: {
        url,
        byteLength: release.releaseDocument.byteLength,
      },
    });
  }

  #consumerReleaseContentInFlightBytes(): number {
    let total = 0;
    for (const pending of this.#pendingConsumerReleaseContent.values()) {
      total += pending.byteLength;
    }
    for (const verifying of this.#verifyingConsumerReleaseContent.values()) {
      total += verifying.byteLength;
    }
    return total;
  }

  async #completeConsumerReleaseContent(
    registry: RegistryState,
    request: Extract<WorkshopConsumerReleaseContentRequestV1, { kind: 'complete' }>,
  ): Promise<void> {
    const verifying = this.#verifyingConsumerReleaseContent.get(
      request.requestId,
    );
    if (verifying) {
      this.#verifyingConsumerReleaseContent.delete(request.requestId);
      this.#emitConsumerReleaseContentError(
        request.requestId,
        'RELEASE_DOCUMENT_INVALID',
      );
      return;
    }
    const pending = this.#pendingConsumerReleaseContent.get(request.requestId);
    if (pending) this.#pendingConsumerReleaseContent.delete(request.requestId);
    if (
      !pending
      || pending.registry !== registry
      || pending.sessionEpoch !== this.#sessionEpoch
      || pending.continuationId !== request.continuationId
      || request.bytes.byteLength !== pending.byteLength
    ) {
      this.#emitConsumerReleaseContentError(
        request.requestId,
        'RELEASE_DOCUMENT_INVALID',
      );
      return;
    }
    this.#verifyingConsumerReleaseContent.set(request.requestId, pending);

    try {
      const verified = await verifyReleaseDocumentBytesAgainstIndexReleaseV1(
        pending.workshopPackage,
        pending.version,
        request.bytes,
      );
      this.#expireIfNecessary(true);
      if (
        this.#disposed
        || this.#readOnly
        || this.#sessionEpoch !== pending.sessionEpoch
        || this.#registry !== registry
        || this.#verifyingConsumerReleaseContent.get(request.requestId) !== pending
      ) {
        return;
      }
      const overview = projectConsumerReleaseContent(
        registry.descriptor.contentBaseUrl,
        pending.workshopPackage,
        pending.version,
        verified.wire,
      );
      const cached = Object.freeze({
        registry,
        workshopPackage: pending.workshopPackage,
        version: pending.version,
        document: verified.wire,
        overview,
        byteLength: verified.identity.byteLength,
      });
      this.#cacheConsumerReleaseContent(cached);
      this.#verifyingConsumerReleaseContent.delete(request.requestId);
      this.#emitConsumerReleaseContent({
        channel: 'consumer-release-content',
        requestId: request.requestId,
        status: 'success',
        result: {
          kind: 'overview',
          projection: consumerReleaseContentCodec.encode(overview),
        },
      });
    } catch {
      if (
        this.#verifyingConsumerReleaseContent.get(request.requestId) !== pending
      ) return;
      this.#verifyingConsumerReleaseContent.delete(request.requestId);
      this.#emitConsumerReleaseContentError(
        request.requestId,
        'RELEASE_DOCUMENT_INVALID',
      );
    }
  }

  #queryConsumerReleaseContent(
    registry: RegistryState,
    request: Extract<WorkshopConsumerReleaseContentRequestV1, { kind: 'query' }>,
  ): void {
    const key = consumerReleaseContentKey(request.packageId, request.version);
    const cached = this.#cachedConsumerReleaseContent.get(key);
    if (!cached || cached.registry !== registry) {
      this.#emitConsumerReleaseContentError(request.requestId, 'CONTENT_NOT_LOADED');
      return;
    }
    try {
      let result: Extract<WorkshopConsumerReleaseContentResponseV1, {
        status: 'success';
      }>['result'];
      if (request.view.kind === 'entries') {
        result = {
          kind: 'entries',
          projection: consumerReleaseEntryPageCodec.encode(
            projectConsumerReleaseEntryPage(
              request.packageId,
              request.version,
              cached.document,
              request.view.offset,
            ),
          ),
        };
      } else if (request.view.kind === 'assets') {
        result = {
          kind: 'assets',
          projection: consumerReleaseAssetPageCodec.encode(
            projectConsumerReleaseAssetPage(
              registry.descriptor.contentBaseUrl,
              request.packageId,
              request.version,
              cached.document,
              request.view.offset,
            ),
          ),
        };
      } else if (request.view.kind === 'styles') {
        result = {
          kind: 'styles',
          projection: consumerReleaseStylePageCodec.encode(
            projectConsumerReleaseStylePage(
              request.packageId,
              request.version,
              cached.document,
              request.view.offset,
            ),
          ),
        };
      } else if (request.view.kind === 'readme') {
        result = {
          kind: 'readme',
          projection: consumerReleaseReadmePageCodec.encode(
            projectConsumerReleaseReadmePage(
              request.packageId,
              request.version,
              cached.document,
              request.view.offset,
            ),
          ),
        };
      } else if (request.view.kind === 'entry-detail') {
        result = {
          kind: 'entry-detail',
          projection: consumerReleaseEntryDetailPageCodec.encode(
            projectConsumerReleaseEntryDetailPage(
              request.packageId,
              request.version,
              cached.document,
              request.view.entryId,
              request.view.offset,
            ),
          ),
        };
      } else {
        result = {
          kind: 'style-detail',
          projection: consumerReleaseStyleDetailPageCodec.encode(
            projectConsumerReleaseStyleDetailPage(
              request.packageId,
              request.version,
              cached.document,
              request.view.path,
              request.view.offset,
            ),
          ),
        };
      }
      this.#cachedConsumerReleaseContent.delete(key);
      this.#cachedConsumerReleaseContent.set(key, cached);
      this.#emitConsumerReleaseContent({
        channel: 'consumer-release-content',
        requestId: request.requestId,
        status: 'success',
        result,
      });
    } catch {
      this.#emitConsumerReleaseContentError(request.requestId, 'QUERY_INVALID');
    }
  }

  #cacheConsumerReleaseContent(cached: CachedConsumerReleaseContent): void {
    if (cached.byteLength > REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES) {
      throw new RegistryClientProfileLimitExceededError(
        'previewReleaseDocumentBytes',
        cached.byteLength,
        REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES,
      );
    }
    const key = consumerReleaseContentKey(
      cached.workshopPackage.packageId,
      cached.version,
    );
    const replaced = this.#cachedConsumerReleaseContent.get(key);
    if (replaced) {
      this.#cachedConsumerReleaseDocumentBytes -= replaced.byteLength;
      this.#cachedConsumerReleaseContent.delete(key);
    }
    while (
      this.#cachedConsumerReleaseContent.size >= MAX_CACHED_CONSUMER_RELEASE_DOCUMENTS
      || this.#cachedConsumerReleaseDocumentBytes + cached.byteLength
        > REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES
    ) {
      const oldestKey = this.#cachedConsumerReleaseContent.keys().next().value;
      if (typeof oldestKey !== 'string') break;
      const oldest = this.#cachedConsumerReleaseContent.get(oldestKey);
      this.#cachedConsumerReleaseContent.delete(oldestKey);
      if (oldest) this.#cachedConsumerReleaseDocumentBytes -= oldest.byteLength;
    }
    this.#cachedConsumerReleaseContent.set(key, cached);
    this.#cachedConsumerReleaseDocumentBytes += cached.byteLength;
  }

  #emitConsumerReleaseContentError(
    requestId: string,
    code: Extract<WorkshopConsumerReleaseContentResponseV1, {
      status: 'error';
    }>['code'],
  ): void {
    this.#emitConsumerReleaseContent({
      channel: 'consumer-release-content',
      requestId,
      status: 'error',
      code,
    });
  }

  #captureActionCheckpoint(): WorkerActionCheckpoint {
    return {
      sessionEpoch: this.#sessionEpoch,
      readOnly: this.#readOnly,
      snapshot: this.#snapshot,
      hasImportedCard: this.#hasImportedCard,
      binding: this.#binding,
      recognition: this.#recognition,
      closure: this.#closure,
      actualState: this.#actualState,
      proposalState: this.#proposalState,
      packageContent: [...this.#packageContent],
      packageIntents: [...this.#packageIntents],
      locks: [...this.#locks],
      exclusions: [...this.#exclusions],
      undo: [...this.#undo],
      actualReleases: [...this.#actualReleases],
      proposedReleases: [...this.#proposedReleases],
      lastStableProjection: this.#lastStableProjection,
    };
  }

  #restoreActionCheckpoint(checkpoint: WorkerActionCheckpoint): void {
    this.#snapshot = checkpoint.snapshot;
    this.#hasImportedCard = checkpoint.hasImportedCard;
    this.#binding = checkpoint.binding;
    this.#recognition = checkpoint.recognition;
    this.#closure = checkpoint.closure;
    this.#actualState = checkpoint.actualState;
    this.#proposalState = checkpoint.proposalState;
    this.#packageContent.clear();
    checkpoint.packageContent.forEach(([key, state]) => {
      this.#packageContent.set(key, state);
    });
    this.#packageIntents.clear();
    checkpoint.packageIntents.forEach(([packageId, intent]) => {
      this.#packageIntents.set(packageId, intent);
    });
    this.#locks.clear();
    checkpoint.locks.forEach(([packageId, version]) => {
      this.#locks.set(packageId, version);
    });
    this.#exclusions.clear();
    checkpoint.exclusions.forEach((packageId) => {
      this.#exclusions.add(packageId);
    });
    this.#undo.length = 0;
    this.#undo.push(...checkpoint.undo);
    this.#actualReleases.clear();
    checkpoint.actualReleases.forEach(([packageId, version]) => {
      this.#actualReleases.set(packageId, version);
    });
    this.#proposedReleases.clear();
    checkpoint.proposedReleases.forEach(([packageId, version]) => {
      this.#proposedReleases.set(packageId, version);
    });
    if (
      this.#sessionEpoch === checkpoint.sessionEpoch
      && this.#readOnly === checkpoint.readOnly
    ) {
      this.#lastStableProjection = checkpoint.lastStableProjection;
    }
  }

  #acceptAction(request: WorkshopPreviewWorkerRequestV3): boolean {
    if (request.sessionRevision <= this.#latestRevision) return false;
    this.#latestRevision = request.sessionRevision;
    this.#latestActionId = null;
    if (this.#seenActionIds.has(request.actionId)) {
      this.#pendingHydration = null;
      return false;
    }
    this.#latestActionId = request.actionId;
    this.#seenActionIds.add(request.actionId);
    return true;
  }

  #prepareAction(request: WorkshopPreviewWorkerRequestV3): void {
    this.#expireIfNecessary(true);
    if (this.#readOnly) return;
    const completesHydration = request.kind === 'complete-release-documents'
      || request.kind === 'complete-actual-release-documents';
    if (
      !completesHydration
      || this.#pendingHydration?.requestId !== request.requestId
    ) {
      this.#pendingHydration = null;
    }
  }

  #isCurrent(request: WorkshopPreviewWorkerRequestV3): boolean {
    return !this.#disposed
      && request.sessionRevision === this.#latestRevision
      && request.actionId === this.#latestActionId;
  }

  async #execute(
    request: WorkshopPreviewWorkerRequestV3,
    actionEpoch: number,
  ): Promise<WorkerExecutionOutcome> {
    if (request.kind === 'bootstrap-registry') {
      await this.#bootstrapRegistry(request, actionEpoch);
      return { kind: 'state', transition: 'registry-ready' };
    }

    if (request.kind === 'expire') {
      this.#expireIfNecessary(true);
      return {
        kind: 'state',
        transition: this.#readOnly ? 'snapshot-expired' : null,
      };
    }

    this.#requireWritable();
    if (request.kind === 'import-card') {
      return {
        kind: 'state',
        transition: await this.#importCard(request, actionEpoch),
      };
    }
    if (request.kind === 'set-package-intent') {
      this.#setPackageIntent(request.packageId, request.intent);
      return { kind: 'state', transition: 'intent-updated' };
    }
    if (request.kind === 'undo') {
      this.#undoAction();
      return { kind: 'state', transition: 'undo-applied' };
    }
    if (request.kind === 'apply-direct-switch') {
      this.#applyDirectSwitch(request.actionId, request.action);
      return { kind: 'state', transition: 'intent-updated' };
    }
    if (request.kind === 'apply-package-content') {
      this.#applyPackageContent(
        request.packageId,
        request.version,
        request.operation,
      );
      return { kind: 'state', transition: 'intent-updated' };
    }
    if (request.kind === 'prepare-release-documents') {
      return this.#prepareReleaseDocuments(request, actionEpoch);
    }
    if (request.kind === 'prepare-actual-release-documents') {
      return this.#prepareActualReleaseDocuments(request, actionEpoch);
    }

    await this.#completeReleaseDocuments(request, actionEpoch);
    return { kind: 'state', transition: 'release-documents-hydrated' };
  }

  async #bootstrapRegistry(
    request: Extract<WorkshopPreviewWorkerRequestV3, {
      kind: 'bootstrap-registry';
    }>,
    actionEpoch: number,
  ): Promise<void> {
    if (this.#registry !== null) throw new RegistryAcceptanceError();
    this.#registryAttempted = true;
    let accepted;
    let index;
    try {
      accepted = await this.#acceptRegistrySnapshotBytes({
        descriptorBytes: request.descriptorBytes,
        indexBytes: request.indexBytes,
        observedAtEpochMilliseconds: this.#now(),
      });
      index = await verifyRegistryIndexBytesAgainstDescriptorV1(
        accepted.descriptor,
        request.indexBytes,
      );
    } catch (error) {
      if (error instanceof RegistrySnapshotFreshnessError) throw error;
      if (error instanceof RegistryAcceptanceError) throw error;
      throw new RegistryAcceptanceError();
    }
    this.#assertCommitFence(request, actionEpoch, null);
    this.#registry = Object.freeze({
      descriptor: accepted.descriptor,
      index,
      query: createPublicIndexQuery(index.wire),
    });
    this.#scheduleExpiry();
  }

  async #importCard(
    request: Extract<WorkshopPreviewWorkerRequestV3, { kind: 'import-card' }>,
    actionEpoch: number,
  ): Promise<'first-card-merged' | 'card-replaced'> {
    const registry = this.#registry;
    const isFirstCard = !this.#hasImportedCard;
    const snapshot = decodeLocalSnapshotBytes(request.cardBytes);
    const [binding, recognition] = registry
      ? await Promise.all([
        bindLocalSnapshotToCardManifest(snapshot, registry.index),
        Promise.resolve(recognizeInstalledPackageReleases(snapshot, registry.index)),
      ])
      : [null, null] as const;

    if (
      isFirstCard
      && registry
      && binding
      && recognition
      && this.#hooks.onFirstCardMerge
    ) {
      await this.#hooks.onFirstCardMerge(Object.freeze({
        index: registry.index,
        snapshot,
        binding,
        recognition,
        stagedPackageIntents: new Map(
          [...this.#packageIntents].map(([packageId, intent]) => (
            [packageId, copyIntent(intent)!] as const
          )),
        ),
      }));
    }

    this.#assertCommitFence(request, actionEpoch, registry);
    if (!isFirstCard) {
      this.#actualReleases.clear();
      this.#clearTransientPlan();
    }
    this.#snapshot = snapshot;
    this.#binding = binding;
    this.#recognition = recognition;
    this.#closure = null;
    this.#hasImportedCard = true;
    this.#rebuildActualAndProposed();
    this.#rebuildActualStateAndContent();
    return isFirstCard ? 'first-card-merged' : 'card-replaced';
  }

  #setPackageIntent(
    packageId: string,
    intentInput: Extract<WorkshopPreviewWorkerRequestV3, {
      kind: 'set-package-intent';
    }>['intent'],
  ): void {
    const registry = this.#requireRegistry();
    const pkg = registry.index.wire.packages.find(
      (candidate) => candidate.packageId === packageId,
    );
    if (!pkg) throw new PackageSelectionError();
    if (
      this.#binding?.status === 'unsupported-card'
      && (intentInput.operation === 'add-unlocked' || intentInput.operation === 'pin')
    ) {
      throw new PackageSelectionError();
    }

    if (intentInput.operation === 'add-unlocked') {
      if (
        pkg.availability !== 'available'
        || !pkg.releases.some(({ availability }) => availability === 'available')
      ) {
        throw new PackageSelectionError();
      }
    }
    if (intentInput.operation === 'pin') {
      if (
        pkg.availability !== 'available'
        || !pkg.releases.some((release) => (
          release.version === intentInput.version
          && release.availability === 'available'
        ))
      ) {
        throw new PackageSelectionError();
      }
    }

    this.#undo.push(Object.freeze({
      kind: 'intent',
      packageId,
      previousIntent: copyIntent(this.#packageIntents.get(packageId)),
      previousLock: this.#locks.get(packageId),
      previousExcluded: this.#exclusions.has(packageId),
    }));

    if (intentInput.operation === 'clear') {
      this.#packageIntents.delete(packageId);
      this.#locks.delete(packageId);
      this.#exclusions.delete(packageId);
    } else if (intentInput.operation === 'remove') {
      this.#packageIntents.set(packageId, Object.freeze({
        operation: 'remove',
        version: null,
      }));
      this.#locks.delete(packageId);
      this.#exclusions.add(packageId);
    } else if (intentInput.operation === 'pin') {
      this.#packageIntents.set(packageId, Object.freeze({
        operation: 'pin',
        version: intentInput.version,
      }));
      this.#locks.set(packageId, intentInput.version);
      this.#exclusions.delete(packageId);
    } else {
      this.#packageIntents.set(packageId, Object.freeze({
        operation: 'add-unlocked',
        version: null,
      }));
      this.#locks.delete(packageId);
      this.#exclusions.delete(packageId);
    }
    this.#closure = null;
    this.#rebuildProposed();
  }

  #undoAction(): void {
    const undo = this.#undo.pop();
    if (!undo) throw new UndoUnavailableError();
    if (undo.kind === 'direct-switch') {
      if (!this.#proposalState) throw new UndoUnavailableError();
      this.#proposalState = undoLocalPreviewProposalActionV1(
        this.#proposalState,
      );
      if (undo.previousPackageContent) {
        this.#packageContent.set(localPreviewPackageContentKey(
          undo.previousPackageContent.packageId,
          undo.previousPackageContent.version,
        ), undo.previousPackageContent);
      }
      return;
    }
    if (undo.kind === 'package-content') {
      this.#packageContent.set(undo.key, undo.previousPackageContent);
      return;
    }
    if (undo.previousIntent) {
      this.#packageIntents.set(undo.packageId, undo.previousIntent);
    } else {
      this.#packageIntents.delete(undo.packageId);
    }
    if (undo.previousLock) {
      this.#locks.set(undo.packageId, undo.previousLock);
    } else {
      this.#locks.delete(undo.packageId);
    }
    if (undo.previousExcluded) {
      this.#exclusions.add(undo.packageId);
    } else {
      this.#exclusions.delete(undo.packageId);
    }
    this.#closure = null;
    this.#rebuildProposed();
  }

  #applyDirectSwitch(
    actionId: string,
    action: LocalPreviewDirectSwitchActionV1,
  ): void {
    const proposal = this.#proposalState;
    if (!proposal) throw new CardAnalysisError();
    const nextProposal = applyLocalPreviewDirectSwitchActionV1(proposal, {
      actionId,
      action,
    });
    const owner = action.kind === 'set-node-enabled'
      || action.kind === 'reset-node-switch-defaults'
      ? action.target
      : action.owner;
    let previousPackageContent: LocalPreviewPackageContentStateV1 | null = null;
    if (owner.kind === 'package') {
      const pkg = nextProposal.packages.find(({ id }) => id === owner.id);
      if (!pkg || pkg.version === null) throw new PackageSelectionError();
      const key = localPreviewPackageContentKey(pkg.id, pkg.version);
      const content = this.#packageContent.get(key);
      if (!content) throw new PackageSelectionError();
      previousPackageContent = content;
      this.#packageContent.set(
        key,
        synchronizeLocalPreviewPackageContentSwitchesV1(
          content,
          pkg.entries.map(({ entryId, enabled }) => ({ entryId, enabled })),
        ),
      );
    }
    this.#proposalState = nextProposal;
    this.#undo.push(Object.freeze({
      kind: 'direct-switch',
      previousPackageContent,
    }));
  }

  #applyPackageContent(
    packageId: string,
    version: string,
    operation: LocalPreviewPackageContentOperationV1,
  ): void {
    const key = localPreviewPackageContentKey(packageId, version);
    const current = this.#packageContent.get(key);
    if (!current) throw new PackageSelectionError();
    const next = applyLocalPreviewPackageContentOperationV1(current, operation);
    this.#packageContent.set(key, next);
    this.#undo.push(Object.freeze({
      kind: 'package-content',
      key,
      previousPackageContent: current,
    }));
  }

  #prepareReleaseDocuments(
    request: Extract<WorkshopPreviewWorkerRequestV3, {
      kind: 'prepare-release-documents';
    }>,
    actionEpoch: number,
  ): Extract<WorkerExecutionOutcome, {
    kind: 'release-document-fetch-plan';
  }> {
    const expectedSelections = new Map<string, string>();
    for (const [packageId, proposedVersion] of this.#proposedReleases) {
      if (proposedVersion === null) throw new PackageSelectionError();
      expectedSelections.set(packageId, proposedVersion);
    }
    if (request.selections.length !== expectedSelections.size) {
      throw new PackageSelectionError();
    }
    for (const selection of request.selections) {
      if (
        expectedSelections.get(selection.packageId) !== selection.version
      ) {
        throw new PackageSelectionError();
      }
      expectedSelections.delete(selection.packageId);
    }
    return this.#prepareReleaseDocumentSelections(
      request,
      request.selections,
      actionEpoch,
      'proposal',
    );
  }

  #prepareActualReleaseDocuments(
    request: Extract<WorkshopPreviewWorkerRequestV3, {
      kind: 'prepare-actual-release-documents';
    }>,
    actionEpoch: number,
  ): Extract<WorkerExecutionOutcome, {
    kind: 'release-document-fetch-plan';
  }> {
    if (!this.#snapshot || !this.#binding || !this.#recognition) {
      throw new CardAnalysisError();
    }
    const selections = [...this.#actualReleases]
      .sort(([left], [right]) => compareBinaryText(left, right))
      .map(([packageId, version]) => Object.freeze({ packageId, version }));
    return this.#prepareReleaseDocumentSelections(
      request,
      selections,
      actionEpoch,
      'actual',
    );
  }

  #prepareReleaseDocumentSelections(
    request: WorkshopPreviewWorkerRequestV3,
    selections: readonly Readonly<{ packageId: string; version: string }>[],
    actionEpoch: number,
    lane: PendingReleaseDocumentHydration['lane'],
  ): Extract<WorkerExecutionOutcome, {
    kind: 'release-document-fetch-plan';
  }> {
    const registry = this.#requireRegistry();
    const resources: PendingReleaseDocumentResource[] = [];
    for (const selection of selections) {
      const pkg = registry.index.wire.packages.find(
        (candidate) => candidate.packageId === selection.packageId,
      );
      if (!pkg) throw new PackageSelectionError();
      if (pkg.availability === 'withdrawn') {
        if (!pkg.releases.some(({ version }) => version === selection.version)) {
          throw new PackageSelectionError();
        }
        continue;
      }
      const release = pkg?.releases.find(
        (candidate) => candidate.version === selection.version,
      );
      if (!release) throw new PackageSelectionError();
      resources.push(Object.freeze({
        packageId: selection.packageId,
        version: selection.version,
        url: new URL(
          release.releaseDocument.pathname,
          registry.descriptor.contentBaseUrl,
        ).toString(),
        byteLength: release.releaseDocument.byteLength,
      }));
    }
    this.#assertCommitFence(request, actionEpoch, registry);
    this.#pendingHydration = Object.freeze({
      lane,
      requestId: request.actionId,
      sessionEpoch: actionEpoch,
      registry,
      selections: Object.freeze(selections.map((selection) => (
        Object.freeze({ ...selection })
      ))),
      resources: Object.freeze(resources),
    });
    return Object.freeze({
      kind: 'release-document-fetch-plan',
      requestId: request.actionId,
      resources: Object.freeze(resources.map(({ url, byteLength }) => (
        Object.freeze({ url, byteLength })
      ))),
    });
  }

  async #completeReleaseDocuments(
    request: Extract<WorkshopPreviewWorkerRequestV3, {
      kind: 'complete-release-documents' | 'complete-actual-release-documents';
    }>,
    actionEpoch: number,
  ): Promise<void> {
    const pending = this.#pendingHydration;
    this.#pendingHydration = null;
    if (
      !pending
      || pending.requestId !== request.requestId
      || pending.sessionEpoch !== actionEpoch
      || pending.registry !== this.#registry
      || pending.resources.length !== request.documents.length
      || (request.kind === 'complete-actual-release-documents')
        !== (pending.lane === 'actual')
    ) {
      throw new PackageSelectionError();
    }
    const documents = request.documents.map((document, index) => {
      const resource = pending.resources[index];
      if (!resource || document.bytes.byteLength !== resource.byteLength) {
        throw new PackageSelectionError();
      }
      return Object.freeze({
        packageId: resource.packageId,
        version: resource.version,
        bytes: document.bytes,
      });
    });
    const closure = await hydrateExactReleaseDocumentClosureV1({
      index: pending.registry.index,
      selections: pending.selections,
      documents,
    });
    this.#assertCommitFence(request, actionEpoch, pending.registry);
    this.#closure = closure;
    if (pending.lane === 'actual') {
      this.#rebuildActualStateAndContent();
    }
  }

  #clearTransientPlan(): void {
    this.#pendingHydration = null;
    this.#closure = null;
    this.#actualState = null;
    this.#proposalState = null;
    this.#packageContent.clear();
    this.#packageIntents.clear();
    this.#locks.clear();
    this.#exclusions.clear();
    this.#undo.length = 0;
    this.#proposedReleases.clear();
  }

  #rebuildActualAndProposed(): void {
    this.#actualReleases.clear();
    const releasesByPackageId = new Map<string, InstalledPackageRecognitionV1[
      'releases'
    ]>();
    for (const release of this.#recognition?.releases ?? []) {
      const releases = releasesByPackageId.get(release.packageId) ?? [];
      releasesByPackageId.set(release.packageId, [...releases, release]);
    }
    for (const [packageId, releases] of releasesByPackageId) {
      const release = releases.length === 1 ? releases[0] : undefined;
      if (
        release
        && (
          release.status === 'available'
          || release.status === 'yanked'
          || release.status === 'withdrawn'
        )
      ) {
        this.#actualReleases.set(packageId, release.version);
      }
    }
    this.#rebuildProposed();
  }

  #rebuildActualStateAndContent(): void {
    if (!this.#snapshot || !this.#binding || !this.#recognition) {
      this.#actualState = null;
      this.#proposalState = null;
      this.#packageContent.clear();
      return;
    }
    const actual = createLocalPreviewActualStateV1({
      snapshot: this.#snapshot,
      binding: this.#binding,
      recognition: this.#recognition,
      closure: this.#closure,
    });
    this.#actualState = actual;
    this.#proposalState = createLocalPreviewProposalStateV1(actual);
    this.#packageContent.clear();
    for (const release of this.#closure?.releases ?? []) {
      const recognition = this.#recognition.releases.find((candidate) => (
        candidate.packageId === release.packageId
        && candidate.version === release.version
        && candidate.status === release.availability
      ));
      if (!recognition) continue;
      const content = createLocalPreviewPackageContentStateV1({
        snapshot: this.#snapshot,
        recognition,
        release,
      });
      this.#packageContent.set(localPreviewPackageContentKey(
        content.packageId,
        content.version,
      ), content);
    }
  }

  #rebuildProposed(): void {
    this.#proposedReleases.clear();
    for (const [packageId, version] of this.#actualReleases) {
      this.#proposedReleases.set(packageId, version);
    }
    for (const [packageId, intent] of this.#packageIntents) {
      if (intent.operation === 'remove') {
        this.#proposedReleases.delete(packageId);
      } else if (intent.operation === 'pin') {
        this.#proposedReleases.set(packageId, intent.version);
      } else if (!this.#proposedReleases.has(packageId)) {
        this.#proposedReleases.set(packageId, null);
      }
    }
  }

  #expireIfNecessary(emit: boolean): void {
    if (this.#snapshotHasExpired()) this.#commitSnapshotExpiry(emit);
  }

  #snapshotHasExpired(): boolean {
    return this.#registry !== null
      && this.#now() >= Date.parse(this.#registry.descriptor.expiresAt);
  }

  #commitSnapshotExpiry(emit: boolean): void {
    if (!this.#registry || this.#readOnly) return;
    const consumerRequestIds = new Set([
      ...this.#pendingConsumerReleaseContent.keys(),
      ...this.#verifyingConsumerReleaseContent.keys(),
    ]);
    this.#readOnly = true;
    this.#pendingHydration = null;
    this.#sessionEpoch += 1;
    this.#pendingConsumerReleaseContent.clear();
    this.#verifyingConsumerReleaseContent.clear();
    this.#clearExpiryTimer();
    for (const requestId of consumerRequestIds) {
      this.#emitConsumerReleaseContentError(requestId, 'SNAPSHOT_EXPIRED');
    }
    if (emit && this.#latestActionId !== null) {
      this.#emit({
        kind: 'snapshot-expired',
        sessionRevision: this.#latestRevision,
        actionId: this.#latestActionId,
        state: this.#createViewState('snapshot-expired', false),
      });
    }
  }

  #scheduleExpiry(): void {
    this.#clearExpiryTimer();
    if (!this.#registry || this.#readOnly || this.#disposed) return;
    const remaining = Date.parse(this.#registry.descriptor.expiresAt) - this.#now();
    if (remaining <= 0) {
      this.#expireIfNecessary(true);
      return;
    }
    this.#expiryTimer = this.#timer.set(() => {
      this.#expiryTimer = null;
      if (remaining > MAX_TIMER_DELAY) {
        this.#scheduleExpiry();
      } else {
        this.#expireIfNecessary(true);
        if (!this.#readOnly) this.#scheduleExpiry();
      }
    }, Math.min(remaining, MAX_TIMER_DELAY));
  }

  #clearExpiryTimer(): void {
    if (this.#expiryTimer === null) return;
    this.#timer.clear(this.#expiryTimer);
    this.#expiryTimer = null;
  }

  #assertCommitFence(
    request: WorkshopPreviewWorkerRequestV3,
    actionEpoch: number,
    registry: RegistryState | null,
  ): void {
    this.#expireIfNecessary(true);
    if (
      !this.#isCurrent(request)
      || actionEpoch !== this.#sessionEpoch
      || this.#registry !== registry
    ) {
      throw new StaleActionCommitError();
    }
  }

  #requireRegistry(): RegistryState {
    if (!this.#registry) throw new RegistryNotReadyError();
    return this.#registry;
  }

  #requireWritable(): void {
    this.#expireIfNecessary(true);
    if (this.#readOnly) throw new SnapshotReadOnlyError();
  }

  #createViewState(
    transition: WorkshopPreviewWorkerViewStateV2['transition'],
    checking: boolean,
  ): WorkshopPreviewWorkerViewStateV2 {
    const cardStatus = this.#binding?.status ?? null;
    const reason = this.#readOnly
      ? 'snapshot-expired' as const
      : this.#registry === null
        ? this.#registryAttempted || this.#snapshot !== null
          ? 'check-incomplete' as const
          : 'initializing' as const
        : this.#snapshot === null
          ? 'pending-card-context' as const
          : cardStatus === 'unsupported-card'
            ? 'unsupported-card' as const
            : 'solver-not-implemented' as const;

    const entryCounts = {
      exact: 0,
      modified: 0,
      ambiguous: 0,
      unmatched: 0,
    };
    for (const entry of this.#binding?.entries ?? []) entryCounts[entry.status] += 1;

    const card: WorkshopPreviewWorkerViewStateV2['card'] = this.#snapshot === null
      ? null
      : this.#binding === null
        ? {
          status: 'generic',
          coverage: this.#snapshot.coverage,
          coreVersion: null,
          managedEntries: entryCounts,
          diagnostics: [],
        }
      : {
        status: this.#binding.status,
        coverage: this.#binding.coverage,
        coreVersion: this.#binding.coreVersion,
        managedEntries: entryCounts,
        diagnostics: [
          ...this.#binding.diagnostics.map(({ code }) => code),
          ...this.#binding.entries.flatMap(({ diagnostics }) => (
            diagnostics.map(({ code }) => code)
          )),
        ],
      };

    const installedReleases = [...(this.#recognition?.releases ?? [])]
      .sort((left, right) => (
        compareBinaryText(left.packageId, right.packageId)
        || compareBinaryText(left.version, right.version)
      ))
      .map((release) => ({
        packageId: release.packageId,
        version: release.version,
        status: release.status,
        diagnostics: release.diagnostics.map(({ code }) => code),
      }));
    const packageIntents = [...this.#packageIntents]
      .sort(([left], [right]) => compareBinaryText(left, right))
      .map(([packageId, intent]) => ({ packageId, ...intent }));
    const closure = this.#closure === null
      ? null
      : {
        status: this.#closure.status,
        releases: this.#closure.usage.releases,
        releaseDocumentBytes: this.#closure.usage.releaseDocumentBytes,
        entries: this.#closure.usage.entries,
        withdrawn: this.#closure.withdrawn.length,
      } as const;

    const state = workshopPreviewWorkerViewStateSchemaV2.parse({
      analysis: {
        status: checking ? 'checking' : 'no-verdict',
        verdict: null,
        reason,
      },
      readOnly: this.#readOnly,
      card,
      installedReleases,
      packageIntents,
      locks: this.#locks.size,
      exclusions: this.#exclusions.size,
      undoDepth: this.#undo.length,
      closure,
      transition,
      projection: checking
        ? this.#lastStableProjection
        : this.#createProjection(),
    });
    if (!checking) this.#lastStableProjection = state.projection;
    return state;
  }

  #createProjection(): LocalPreviewProjectionV1 {
    return createLocalPreviewProjectionV1(this.#createProjectionInput());
  }

  #createProjectionInput() {
    const packageContent = new Map(
      [...this.#packageContent].map(([key, content]) => (
        [key, projectLocalPreviewPackageContentInventoryV1(content)] as const
      )),
    );
    return {
      registryIndex: this.#registry?.index ?? null,
      actual: this.#actualState,
      proposalState: this.#proposalState,
      closure: this.#closure,
      packageContent,
      packageIntents: this.#packageIntents,
      sessionRevision: Math.max(0, this.#latestRevision),
      checking: false,
      readOnly: this.#readOnly,
      missingActualReason: this.#snapshot !== null && this.#registry === null
        ? 'network-incomplete'
        : 'pending-card-context',
    } as const;
  }

  #createInteractionProjection(): LocalPreviewInteractionProjectionV1 {
    const input = this.#createProjectionInput();
    const projection = createLocalPreviewProjectionV1(input);
    return createLocalPreviewInteractionProjectionV1({
      state: createLocalPreviewEffectiveProposalStateV1(input),
      graph: projection.graph,
      packageContent: input.packageContent,
      readOnly: this.#readOnly,
    });
  }

  #classifyError(error: unknown): WorkshopPreviewWorkerErrorCodeV2 {
    if (error instanceof RegistryNotReadyError) return 'REGISTRY_NOT_READY';
    if (error instanceof RegistryAcceptanceError) return 'REGISTRY_INVALID';
    if (error instanceof RegistrySnapshotFreshnessError) return 'SNAPSHOT_EXPIRED';
    if (error instanceof SnapshotReadOnlyError) return 'READ_ONLY';
    if (isLocalSnapshotDecodeError(error)) return 'CARD_INVALID';
    if (error instanceof CardAnalysisError) return 'CARD_ANALYSIS_INCOMPLETE';
    if (error instanceof PackageSelectionError) return 'PACKAGE_SELECTION_INVALID';
    if (error instanceof UndoUnavailableError) return 'UNDO_UNAVAILABLE';
    if (error instanceof StaleActionCommitError) return 'INTERNAL';
    if (error instanceof ReleaseDocumentClosureHydrationError) {
      return 'RELEASE_DOCUMENT_CLOSURE_INVALID';
    }
    if (
      error instanceof RegistryClientProfileLimitExceededError
      || error instanceof LocalPreviewViewModelProfileError
    ) {
      return 'CLIENT_PROFILE_LIMIT_EXCEEDED';
    }
    return 'INTERNAL';
  }

  #emit(response: WorkshopPreviewWorkerResponseV3): void {
    if (this.#disposed) return;
    this.#postMessage(encodeWorkshopPreviewWorkerResponse(response));
  }

  #emitConsumerRegistry(response: WorkshopConsumerRegistryResponseV1): void {
    if (this.#disposed) return;
    this.#postMessage(encodeWorkshopConsumerRegistryResponse(response));
  }

  #emitConsumerReleaseContent(
    response: WorkshopConsumerReleaseContentResponseV1,
  ): void {
    if (this.#disposed) return;
    this.#postMessage(encodeWorkshopConsumerReleaseContentResponse(response));
  }

  #emitLocalPreviewDetail(
    response: WorkshopLocalPreviewDetailResponseV1,
  ): void {
    if (this.#disposed) return;
    this.#postMessage(encodeWorkshopLocalPreviewDetailResponse(response));
  }

  #emitLocalPreviewDetailError(
    request: WorkshopLocalPreviewDetailRequestV1,
    code: WorkshopLocalPreviewDetailErrorCodeV1,
  ): void {
    this.#emitLocalPreviewDetail({
      channel: 'local-preview-detail',
      requestId: request.requestId,
      sessionRevision: request.sessionRevision,
      status: 'error',
      code,
    });
  }
}

class RegistryNotReadyError extends Error {}
class RegistryAcceptanceError extends Error {}
class SnapshotReadOnlyError extends Error {}
class CardAnalysisError extends Error {}
class PackageSelectionError extends Error {}
class UndoUnavailableError extends Error {}
class StaleActionCommitError extends Error {}

export type WorkshopPreviewWorkerHost = Readonly<{
  addEventListener(
    type: 'message',
    listener: (event: MessageEvent<unknown>) => void,
  ): void;
  removeEventListener(
    type: 'message',
    listener: (event: MessageEvent<unknown>) => void,
  ): void;
  postMessage(message: unknown): void;
}>;

export function attachWorkshopPreviewWorker(
  host: WorkshopPreviewWorkerHost,
  options: Omit<WorkshopPreviewWorkerRuntimeOptions, 'postMessage'>,
): () => void {
  const runtime = new WorkshopPreviewWorkerRuntime({
    ...options,
    postMessage: (message) => host.postMessage(message),
  });
  const onMessage = (event: MessageEvent<unknown>): void => {
    void runtime.handleMessage(event.data);
  };
  host.addEventListener('message', onMessage);
  return () => {
    host.removeEventListener('message', onMessage);
    runtime.dispose();
  };
}
