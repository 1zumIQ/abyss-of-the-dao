import {
  applyLocalPreviewPackageContentOperationV1,
  applyLocalPreviewDirectSwitchActionV1,
  bindLocalSnapshotToCardManifest,
  commitPreparedLocalPreviewProposalActionV1,
  createLocalPreviewActualStateV1,
  createLocalPreviewPackageContentStateV1,
  createLocalPreviewProposalStateV1,
  createLocalPreviewResolverV1,
  createLocalSnapshotFromWorkshopTavern,
  decodeLocalSnapshotBytes,
  hydrateExactReleaseDocumentClosureV1,
  hydrateLocalPreviewActualStateV1,
  isLocalSnapshotCoverageComplete,
  isLocalSnapshotDecodeError,
  LocalPreviewPackageContentInvariantError,
  LocalPreviewProposalInvariantError,
  prepareLocalPreviewProposalActionV1,
  projectLocalPreviewPackageContentEntryDetailV1,
  projectLocalPreviewPackageContentInventoryV1,
  recognizeInstalledPackageReleases,
  ReleaseDocumentClosureHydrationError,
  selectLocalPreviewActualStateV1,
  synchronizeLocalPreviewPackageContentSwitchesV1,
  undoLocalPreviewProposalActionV1,
  type HydratedReleaseDocumentClosureV1,
  type InstalledPackageRecognitionV1,
  type LocalCardManifestBindingV1,
  type LocalPreviewActualStateV1,
  type LocalPreviewDirectSwitchActionV1,
  type LocalPreviewPackageContentOperationV1,
  type LocalPreviewPackageContentStateV1,
  type LocalPreviewProposalActionV1,
  type LocalPreviewReleaseDefaultsResultV1,
  type LocalPreviewProposalStateV1,
  type LocalPreviewResolvedPackageSelectionV1,
  type LocalPreviewSolverKernelV1,
  type LocalSnapshotV1,
  type PreparedLocalPreviewProposalActionV1,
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
  type RegistryAvailablePackageV3,
  type ReleaseDocument,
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
  workshopPreviewWorkerViewStateSchemaV4,
  type WorkshopPreviewWorkerErrorCodeV2,
  type WorkshopPreviewWorkerRequestV4,
  type WorkshopPreviewWorkerResponseV4,
  type WorkshopPreviewWorkerViewStateV4,
} from './protocol';
import { createWorkshopTavernApplyPlanDraft } from './tavern-apply-plan';
import {
  workshopTavernApplyWorkerRequestCodec,
  workshopTavernApplyWorkerResponseCodec,
  type WorkshopTavernApplyWorkerRequestV1,
  type WorkshopTavernApplyWorkerResponseV1,
} from './tavern-apply-protocol';

type PackageIntent = Readonly<{
  operation: 'add-unlocked' | 'pin' | 'remove';
  version: string | null;
}>;

type ProposalIntentUndo = Readonly<{
  packageId: string;
  previousIntent: PackageIntent | undefined;
  previousLock: string | undefined;
  previousExcluded: boolean;
}>;

type ProposalUndo = Readonly<{
  kind: 'proposal';
  previousClosure: HydratedReleaseDocumentClosureV1 | null;
  previousPackageContent: readonly (
    readonly [string, LocalPreviewPackageContentStateV1]
  )[];
  intent: ProposalIntentUndo | null;
}>;

type DirectIntentUndo = ProposalIntentUndo & Readonly<{
  kind: 'direct-intent';
}>;

type PackageContentUndo = Readonly<{
  kind: 'package-content';
  key: string;
  previousPackageContent: LocalPreviewPackageContentStateV1;
}>;

type WorkerUndo = ProposalUndo | DirectIntentUndo | PackageContentUndo;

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

type PendingProposalCommit = Readonly<{
  prepared: PreparedLocalPreviewProposalActionV1;
  mutation: Readonly<{
    kind: 'intent';
    packageId: string;
    intent: Extract<WorkshopPreviewWorkerRequestV4, {
      kind: 'set-package-intent';
    }>['intent'];
  }> | Readonly<{ kind: 'proposal' }>;
  undo: ProposalUndo;
}>;

type PendingReleaseDocumentHydrationBase = Readonly<{
  requestId: string;
  sessionEpoch: number;
  registry: RegistryState;
  selections: readonly Readonly<{ packageId: string; version: string }>[];
  resources: readonly PendingReleaseDocumentResource[];
}>;

type PendingReleaseDocumentHydration =
  | (PendingReleaseDocumentHydrationBase & Readonly<{ lane: 'actual' }>)
  | (PendingReleaseDocumentHydrationBase & Readonly<{
      lane: 'proposal';
      proposal: PendingProposalCommit | null;
    }>);

type PendingConsumerReleaseContent = {
  readonly requestId: string;
  readonly continuationId: string;
  readonly sessionEpoch: number;
  readonly registry: RegistryState;
  readonly workshopPackage: RegistryAvailablePackageV3;
  readonly version: string;
  readonly byteLength: number;
};

type CachedConsumerReleaseContent = Readonly<{
  registry: RegistryState;
  workshopPackage: RegistryAvailablePackageV3;
  version: string;
  document: ReleaseDocument;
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
    transition: WorkshopPreviewWorkerViewStateV4['transition'];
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

/** Test-only observation seam for import commit-fence coverage. */
export type WorkshopPreviewWorkerAnalysisHooksV1 = Readonly<{
  onFirstCardMerge?(
    context: WorkshopPreviewFirstCardMergeContextV1,
  ): void | Promise<void>;
}>;

export type WorkshopPreviewWorkerRuntimeOptions = Readonly<{
  postMessage(message: unknown, transfer?: readonly Transferable[]): void;
  acceptRegistrySnapshotBytes: WorkshopPreviewWorkerRegistryAcceptancePort;
  resolverKernel: LocalPreviewSolverKernelV1;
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
  readonly #resolverKernel: LocalPreviewSolverKernelV1;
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
    this.#resolverKernel = options.resolverKernel;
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
    let tavernApplyRequest: WorkshopTavernApplyWorkerRequestV1 | null = null;
    try {
      tavernApplyRequest =
        workshopTavernApplyWorkerRequestCodec.decode(input).data;
    } catch {
      // Tavern application planning has an independent protocol lineage.
    }
    if (tavernApplyRequest !== null) {
      return this.#handleTavernApplyRequest(tavernApplyRequest);
    }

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

    let request: WorkshopPreviewWorkerRequestV4;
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

  #handleTavernApplyRequest(
    request: WorkshopTavernApplyWorkerRequestV1,
  ): boolean {
    if (this.#disposed) return false;
    this.#expireIfNecessary(true);
    const registry = this.#registry;
    const snapshot = this.#snapshot;
    const binding = this.#binding;
    const recognition = this.#recognition;
    const proposal = this.#proposalState;
    const closure = this.#closure;
    if (
      this.#readOnly
      || request.sessionRevision !== this.#latestRevision
      || registry === null
      || snapshot === null
      || binding === null
      || recognition === null
      || proposal === null
      || closure === null
    ) {
      this.#emitTavernApply({
        source: request.source,
        type: 'error',
        requestId: request.requestId,
        sessionRevision: request.sessionRevision,
        code: request.sessionRevision === this.#latestRevision
          ? 'not-ready'
          : 'snapshot-invalid',
      });
      return true;
    }

    try {
      const verdict = this.#createProjection().graph.verdict;
      if (verdict.status !== 'verdict' || verdict.verdict !== 'valid') {
        this.#emitTavernApply({
          source: request.source,
          type: 'error',
          requestId: request.requestId,
          sessionRevision: request.sessionRevision,
          code: 'not-valid',
        });
        return true;
      }
      const response = createWorkshopTavernApplyPlanDraft({
        requestId: request.requestId,
        snapshotId: request.snapshotId,
        sessionRevision: request.sessionRevision,
        descriptor: registry.descriptor,
        index: registry.index.current,
        snapshot,
        binding,
        recognition,
        proposal,
        closure,
      });
      this.#emitTavernApply(
        response,
        response.releaseDocuments.map(({ bytes }) => bytes.buffer)
          .filter((buffer): buffer is ArrayBuffer => (
            buffer instanceof ArrayBuffer
          )),
      );
    } catch {
      this.#emitTavernApply({
        source: request.source,
        type: 'error',
        requestId: request.requestId,
        sessionRevision: request.sessionRevision,
        code: 'plan-invalid',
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

    const workshopPackage = registry.index.current.packages.find((candidate) => (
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

  #acceptAction(request: WorkshopPreviewWorkerRequestV4): boolean {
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

  #prepareAction(request: WorkshopPreviewWorkerRequestV4): void {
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

  #isCurrent(request: WorkshopPreviewWorkerRequestV4): boolean {
    return !this.#disposed
      && request.sessionRevision === this.#latestRevision
      && request.actionId === this.#latestActionId;
  }

  async #execute(
    request: WorkshopPreviewWorkerRequestV4,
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
    if (request.kind === 'import-tavern-snapshot') {
      return {
        kind: 'state',
        transition: await this.#importSnapshot(
          request,
          actionEpoch,
          createLocalSnapshotFromWorkshopTavern(request.snapshot),
        ),
      };
    }
    if (request.kind === 'set-package-intent') {
      return this.#executePackageIntent(request, actionEpoch);
    }
    if (request.kind === 'undo') {
      this.#undoAction();
      return { kind: 'state', transition: 'undo-applied' };
    }
    if (request.kind === 'apply-direct-switch') {
      if (this.#binding?.status === 'unsupported-card') {
        this.#applyUnsupportedCardSwitch(request, request.action);
        return { kind: 'state', transition: 'intent-updated' };
      }
      return this.#executeProposalAction(
        request,
        request.action,
        Object.freeze({ kind: 'proposal' }),
        actionEpoch,
      );
    }
    if (request.kind === 'repair') {
      return this.#executeProposalAction(
        request,
        Object.freeze({ kind: 'repair' }),
        Object.freeze({ kind: 'proposal' }),
        actionEpoch,
      );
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
    request: Extract<WorkshopPreviewWorkerRequestV4, {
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
      query: createPublicIndexQuery(
        index.current,
        accepted.descriptor.contentBaseUrl,
      ),
    });
    this.#scheduleExpiry();
  }

  async #importCard(
    request: Extract<WorkshopPreviewWorkerRequestV4, { kind: 'import-card' }>,
    actionEpoch: number,
  ): Promise<'first-card-merged' | 'card-replaced'> {
    const snapshot = decodeLocalSnapshotBytes(request.cardBytes);
    return this.#importSnapshot(request, actionEpoch, snapshot);
  }

  async #importSnapshot(
    request: WorkshopPreviewWorkerRequestV4,
    actionEpoch: number,
    snapshot: LocalSnapshotV1,
  ): Promise<'first-card-merged' | 'card-replaced'> {
    const registry = this.#registry;
    const isFirstCard = !this.#hasImportedCard;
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

  async #executePackageIntent(
    request: Extract<WorkshopPreviewWorkerRequestV4, {
      kind: 'set-package-intent';
    }>,
    actionEpoch: number,
  ): Promise<WorkerExecutionOutcome> {
    const registry = this.#requireRegistry();
    const pkg = registry.index.current.packages.find(
      (candidate) => candidate.packageId === request.packageId,
    );
    if (!pkg) throw new PackageSelectionError();
    const packageType = request.packageId.startsWith('dlc:') ? 'dlc' : 'mod';
    if (this.#binding?.status === 'unsupported-card') {
      if (
        request.intent.operation === 'add-unlocked'
        || request.intent.operation === 'pin'
      ) {
        throw new PackageSelectionError();
      }
      this.#applyUnsupportedPackageIntent(request.packageId, request.intent);
      return { kind: 'state', transition: 'intent-updated' };
    }
    if (
      request.intent.operation === 'add-unlocked'
      && (
        pkg.availability !== 'available'
        || !pkg.releases.some(({ availability }) => availability === 'available')
      )
    ) {
      throw new PackageSelectionError();
    }
    const pinVersion = request.intent.operation === 'pin'
      ? request.intent.version
      : null;
    const pinnedRelease = pinVersion !== null && pkg.availability === 'available'
      ? pkg.releases.find((release) => (
          release.version === pinVersion
          && release.availability === 'available'
        ))
      : null;
    if (request.intent.operation === 'pin') {
      if (pkg.availability !== 'available' || !pinnedRelease) {
        throw new PackageSelectionError();
      }
    }

    const proposal = this.#proposalState ?? createLocalPreviewProposalStateV1(
      this.#actualState,
    );
    const previousIntent = this.#packageIntents.get(request.packageId);
    let action: LocalPreviewProposalActionV1;
    if (request.intent.operation === 'add-unlocked') {
      action = proposal.packages.some(({ id }) => id === request.packageId)
        ? { kind: 'unlock-package', packageId: request.packageId }
        : {
            kind: 'add-package',
            packageId: request.packageId,
            packageType,
          };
    } else if (request.intent.operation === 'pin' && pinnedRelease) {
      action = {
        kind: 'pin-package',
        selection: {
          packageId: request.packageId,
          packageType,
          version: pinnedRelease.version,
          artifactSha256: pinnedRelease.artifact.sha256,
        },
      };
    } else if (request.intent.operation === 'remove') {
      action = { kind: 'remove-package', packageId: request.packageId };
    } else if (previousIntent?.operation === 'remove') {
      action = {
        kind: 'add-package',
        packageId: request.packageId,
        packageType,
      };
    } else if (previousIntent?.operation === 'pin') {
      action = { kind: 'unlock-package', packageId: request.packageId };
    } else if (previousIntent?.operation === 'add-unlocked') {
      action = { kind: 'remove-package', packageId: request.packageId };
    } else {
      throw new PackageSelectionError();
    }

    return this.#executeProposalAction(
      request,
      action,
      Object.freeze({
        kind: 'intent',
        packageId: request.packageId,
        intent: request.intent,
      }),
      actionEpoch,
    );
  }

  #applyUnsupportedPackageIntent(
    packageId: string,
    intent: Extract<WorkshopPreviewWorkerRequestV4, {
      kind: 'set-package-intent';
    }>['intent'],
  ): void {
    const previousIntent = this.#packageIntents.get(packageId);
    if (intent.operation === 'remove') {
      if (!this.#actualReleases.has(packageId)) throw new PackageSelectionError();
    } else if (intent.operation !== 'clear' || previousIntent === undefined) {
      throw new PackageSelectionError();
    }
    this.#undo.push(Object.freeze({
      kind: 'direct-intent',
      packageId,
      previousIntent: copyIntent(previousIntent),
      previousLock: this.#locks.get(packageId),
      previousExcluded: this.#exclusions.has(packageId),
    }));
    this.#commitIntentMutation(packageId, intent);
    this.#rebuildProposed();
  }

  async #executeProposalAction(
    request: WorkshopPreviewWorkerRequestV4,
    action: LocalPreviewProposalActionV1,
    mutation: PendingProposalCommit['mutation'],
    actionEpoch: number,
  ): Promise<WorkerExecutionOutcome> {
    const registry = this.#requireRegistry();
    const proposal = this.#proposalState ?? createLocalPreviewProposalStateV1(
      this.#actualState,
    );
    const prepared = await prepareLocalPreviewProposalActionV1(proposal, {
      actionId: request.actionId,
      action,
      resolver: createLocalPreviewResolverV1({
        registryIndex: registry.index,
        kernel: this.#resolverKernel,
        isCancelled: () => (
          !this.#isCurrent(request)
          || actionEpoch !== this.#sessionEpoch
          || this.#readOnly
        ),
      }),
    });
    this.#assertCommitFence(request, actionEpoch, registry);
    const intent = mutation.kind === 'intent'
      ? Object.freeze({
          packageId: mutation.packageId,
          previousIntent: copyIntent(this.#packageIntents.get(mutation.packageId)),
          previousLock: this.#locks.get(mutation.packageId),
          previousExcluded: this.#exclusions.has(mutation.packageId),
        })
      : null;
    const pending = Object.freeze({
      prepared,
      mutation,
      undo: Object.freeze({
        kind: 'proposal' as const,
        previousClosure: this.#closure,
        previousPackageContent: Object.freeze([...this.#packageContent]),
        intent,
      }),
    });

    if (prepared.result.status !== 'resolved') {
      this.#commitProposalAction(pending, null);
      return { kind: 'state', transition: 'intent-updated' };
    }
    const selections = prepared.result.packages.map(({ packageId, version }) => (
      Object.freeze({ packageId, version })
    ));
    return this.#prepareReleaseDocumentSelections(
      request,
      selections,
      actionEpoch,
      'proposal',
      pending,
    );
  }

  #commitIntentMutation(
    packageId: string,
    intentInput: Extract<WorkshopPreviewWorkerRequestV4, {
      kind: 'set-package-intent';
    }>['intent'],
  ): void {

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
  }

  #releaseDefaultsForClosure(
    selections: readonly LocalPreviewResolvedPackageSelectionV1[],
    closure: HydratedReleaseDocumentClosureV1,
  ): LocalPreviewReleaseDefaultsResultV1 {
    if (closure.status !== 'complete') {
      return {
        status: 'incomplete',
        releases: [],
        reason: 'resolution-incomplete',
      };
    }
    const documents = new Map(closure.releases.map((release) => (
      [localPreviewPackageContentKey(release.packageId, release.version), release] as const
    )));
    const releases = selections.map((selection) => {
      const release = documents.get(localPreviewPackageContentKey(
        selection.packageId,
        selection.version,
      ));
      if (!release) throw new PackageSelectionError();
      return {
        packageId: selection.packageId,
        packageType: selection.packageType,
        version: selection.version,
        artifactSha256: selection.artifactSha256,
        entries: Object.entries(release.document.entries).map(
          ([entryId, entry]) => ({
            entryId,
            kind: entry.type,
            defaultEnabled: entry.defaultEnabled,
          }),
        ),
      };
    });
    return { status: 'complete', releases };
  }

  #commitProposalAction(
    pending: PendingProposalCommit,
    closure: HydratedReleaseDocumentClosureV1 | null,
  ): void {
    const releaseDefaults = pending.prepared.result.status === 'resolved'
      ? closure === null
        ? null
        : this.#releaseDefaultsForClosure(
            pending.prepared.result.packages,
            closure,
          )
      : null;
    this.#proposalState = commitPreparedLocalPreviewProposalActionV1(
      pending.prepared,
      releaseDefaults,
    );
    this.#closure = closure;
    if (pending.mutation.kind === 'intent') {
      this.#commitIntentMutation(
        pending.mutation.packageId,
        pending.mutation.intent,
      );
    }
    this.#synchronizePackageContentFromProposal();
    this.#undo.push(pending.undo);
    this.#rebuildProposedFromProposalState();
  }

  #synchronizePackageContentFromProposal(): void {
    for (const pkg of this.#proposalState?.packages ?? []) {
      if (pkg.version === null) continue;
      const key = localPreviewPackageContentKey(pkg.id, pkg.version);
      const content = this.#packageContent.get(key);
      if (!content) continue;
      this.#packageContent.set(
        key,
        synchronizeLocalPreviewPackageContentSwitchesV1(
          content,
          pkg.entries.map(({ entryId, enabled }) => ({ entryId, enabled })),
        ),
      );
    }
  }

  #applyUnsupportedCardSwitch(
    request: WorkshopPreviewWorkerRequestV4,
    action: LocalPreviewDirectSwitchActionV1,
  ): void {
    const proposal = this.#proposalState ?? createLocalPreviewProposalStateV1(
      this.#actualState,
    );
    const previousClosure = this.#closure;
    const previousPackageContent = Object.freeze([...this.#packageContent]);
    this.#proposalState = applyLocalPreviewDirectSwitchActionV1(proposal, {
      actionId: request.actionId,
      action,
    });
    this.#synchronizePackageContentFromProposal();
    this.#undo.push(Object.freeze({
      kind: 'proposal',
      previousClosure,
      previousPackageContent,
      intent: null,
    }));
    this.#rebuildProposedFromProposalState();
  }

  #undoAction(): void {
    const undo = this.#undo.pop();
    if (!undo) throw new UndoUnavailableError();
    if (undo.kind === 'package-content') {
      this.#packageContent.set(undo.key, undo.previousPackageContent);
      return;
    }
    if (undo.kind === 'direct-intent') {
      this.#restoreIntentUndo(undo);
      this.#rebuildProposed();
      return;
    }
    if (!this.#proposalState) throw new UndoUnavailableError();
    this.#proposalState = undoLocalPreviewProposalActionV1(this.#proposalState);
    this.#closure = undo.previousClosure;
    this.#packageContent.clear();
    for (const [key, content] of undo.previousPackageContent) {
      this.#packageContent.set(key, content);
    }
    if (undo.intent) this.#restoreIntentUndo(undo.intent);
    this.#rebuildProposedFromProposalState();
  }

  #restoreIntentUndo(undo: ProposalIntentUndo): void {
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
    request: Extract<WorkshopPreviewWorkerRequestV4, {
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
    request: Extract<WorkshopPreviewWorkerRequestV4, {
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
    request: WorkshopPreviewWorkerRequestV4,
    selections: readonly Readonly<{ packageId: string; version: string }>[],
    actionEpoch: number,
    lane: PendingReleaseDocumentHydration['lane'],
    proposal: PendingProposalCommit | null = null,
  ): Extract<WorkerExecutionOutcome, {
    kind: 'release-document-fetch-plan';
  }> {
    const registry = this.#requireRegistry();
    const resources: PendingReleaseDocumentResource[] = [];
    for (const selection of selections) {
      const pkg = registry.index.current.packages.find(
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
    const hydration = {
      requestId: request.actionId,
      sessionEpoch: actionEpoch,
      registry,
      selections: Object.freeze(selections.map((selection) => (
        Object.freeze({ ...selection })
      ))),
      resources: Object.freeze(resources),
    } as const;
    this.#pendingHydration = lane === 'proposal'
      ? Object.freeze({ ...hydration, lane, proposal })
      : Object.freeze({ ...hydration, lane });
    return Object.freeze({
      kind: 'release-document-fetch-plan',
      requestId: request.actionId,
      resources: Object.freeze(resources.map(({ url, byteLength }) => (
        Object.freeze({ url, byteLength })
      ))),
    });
  }

  async #completeReleaseDocuments(
    request: Extract<WorkshopPreviewWorkerRequestV4, {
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
    if (pending.lane === 'actual') {
      this.#closure = closure;
      this.#rebuildActualStateAndContent();
    } else if (pending.proposal) {
      this.#commitProposalAction(pending.proposal, closure);
    } else {
      this.#closure = closure;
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
    const provisionalActual = this.#actualState;
    const currentProposal = this.#proposalState
      ?? createLocalPreviewProposalStateV1();
    this.#actualState = actual;
    this.#proposalState = provisionalActual === null
      ? selectLocalPreviewActualStateV1(currentProposal, actual)
      : hydrateLocalPreviewActualStateV1(currentProposal, actual);
    if (provisionalActual === null) {
      // Pre-card undo frames cannot restore a selected card safely.
      this.#undo.length = 0;
    }
    this.#rebuildProposedFromProposalState();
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

  #rebuildProposedFromProposalState(): void {
    this.#proposedReleases.clear();
    for (const pkg of this.#proposalState?.packages ?? []) {
      this.#proposedReleases.set(pkg.id, pkg.version);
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
    request: WorkshopPreviewWorkerRequestV4,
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
    transition: WorkshopPreviewWorkerViewStateV4['transition'],
    checking: boolean,
  ): WorkshopPreviewWorkerViewStateV4 {
    const entryCounts = {
      exact: 0,
      modified: 0,
      unverified: 0,
      ambiguous: 0,
      unmatched: 0,
    };
    for (const entry of this.#binding?.entries ?? []) entryCounts[entry.status] += 1;

    const card: WorkshopPreviewWorkerViewStateV4['card'] = this.#snapshot === null
      ? null
      : this.#binding === null
        ? {
          status: 'generic',
          coverage: isLocalSnapshotCoverageComplete(this.#snapshot.coverage)
            ? 'complete'
            : 'partial',
          coreVersion: null,
          managedEntries: entryCounts,
          diagnostics: [],
        }
      : {
        status: this.#binding.status,
        coverage: isLocalSnapshotCoverageComplete(this.#binding.coverage)
          ? 'complete'
          : 'partial',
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

    const projection = checking
      ? this.#lastStableProjection
      : this.#createProjection();
    const projectionVerdict = projection.graph.verdict;
    const analysis = this.#readOnly
      ? {
          status: 'no-verdict' as const,
          verdict: null,
          reason: 'snapshot-expired' as const,
        }
      : checking
        ? { status: 'checking' as const, verdict: null, reason: 'checking' as const }
      : this.#registry === null
        ? {
            status: 'no-verdict' as const,
            verdict: null,
            reason: this.#registryAttempted || this.#snapshot !== null
              ? 'check-incomplete' as const
              : 'initializing' as const,
          }
        : projectionVerdict;
    const state = workshopPreviewWorkerViewStateSchemaV4.parse({
      analysis,
      readOnly: this.#readOnly,
      card,
      installedReleases,
      packageIntents,
      locks: this.#locks.size,
      exclusions: this.#exclusions.size,
      undoDepth: this.#undo.length,
      closure,
      transition,
      projection,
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
    if (error instanceof LocalPreviewProposalInvariantError) {
      return error.code === 'RESOLUTION_RESULT_INVALID'
        || error.code === 'ACTION_ID_REUSED'
        ? 'INTERNAL'
        : 'PACKAGE_SELECTION_INVALID';
    }
    if (error instanceof LocalPreviewPackageContentInvariantError) {
      return error.code === 'ENTRY_UNKNOWN' || error.code === 'ENTRY_UNAVAILABLE'
        ? 'PACKAGE_SELECTION_INVALID'
        : 'INTERNAL';
    }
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

  #emit(response: WorkshopPreviewWorkerResponseV4): void {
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

  #emitTavernApply(
    response: WorkshopTavernApplyWorkerResponseV1,
    transfer: readonly Transferable[] = [],
  ): void {
    if (this.#disposed) return;
    this.#postMessage(
      workshopTavernApplyWorkerResponseCodec.encode(response),
      transfer,
    );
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
  postMessage(message: unknown, transfer?: readonly Transferable[]): void;
}>;

export function attachWorkshopPreviewWorker(
  host: WorkshopPreviewWorkerHost,
  options: Omit<WorkshopPreviewWorkerRuntimeOptions, 'postMessage'>,
): () => void {
  const runtime = new WorkshopPreviewWorkerRuntime({
    ...options,
    postMessage: (message, transfer) => host.postMessage(message, transfer),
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
