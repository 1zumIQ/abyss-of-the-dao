import {
  bindLocalSnapshotToCardManifest,
  createLocalPreviewActualStateV1,
  decodeLocalSnapshotBytes,
  hydrateExactReleaseDocumentClosureV1,
  isLocalSnapshotDecodeError,
  recognizeInstalledPackageReleases,
  ReleaseDocumentClosureHydrationError,
  type HydratedReleaseDocumentClosureV1,
  type InstalledPackageRecognitionV1,
  type LocalCardManifestBindingV1,
  type LocalSnapshotV1,
  type VerifiedPinnedRegistryIndexV1,
} from '@/modules/local-preview/domain';
import {
  createPublicIndexQuery,
  consumerDirectoryPageCodec,
  consumerExactReleasePageCodec,
  consumerPackagePageCodec,
  consumerPublisherPageCodec,
  RegistryClientProfileLimitExceededError,
  RegistrySnapshotFreshnessError,
  WorkshopRegistryError,
  verifyRegistryIndexBytesAgainstDescriptorV1,
  type PublicIndexQuery,
  type RegistrySnapshotDescriptorWireV1,
} from '@/modules/registry/domain';
import {
  createEmptyLocalPreviewProjectionV1,
  createLocalPreviewProjectionV1,
  LocalPreviewViewModelProfileError,
  type LocalPreviewProjectionV1,
} from '@/modules/local-preview/ui/view-model';

import {
  decodeWorkshopConsumerRegistryRequest,
  encodeWorkshopConsumerRegistryResponse,
  type WorkshopConsumerRegistryQueryResultV1,
  type WorkshopConsumerRegistryRequestV1,
  type WorkshopConsumerRegistryResponseV1,
} from './consumer-registry-protocol';
import {
  decodeWorkshopPreviewWorkerRequest,
  encodeWorkshopPreviewWorkerResponse,
  workshopPreviewWorkerViewStateSchemaV2,
  type WorkshopPreviewWorkerErrorCodeV2,
  type WorkshopPreviewWorkerRequestV2,
  type WorkshopPreviewWorkerResponseV2,
  type WorkshopPreviewWorkerViewStateV2,
} from './protocol';

type PackageIntent = Readonly<{
  operation: 'add-unlocked' | 'pin' | 'remove';
  version: string | null;
}>;

type IntentUndo = Readonly<{
  packageId: string;
  previousIntent: PackageIntent | undefined;
  previousLock: string | undefined;
  previousExcluded: boolean;
}>;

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
  requestId: string;
  sessionEpoch: number;
  registry: RegistryState;
  selections: readonly Readonly<{ packageId: string; version: string }>[];
  resources: readonly PendingReleaseDocumentResource[];
}>;

type WorkerActionCheckpoint = Readonly<{
  sessionEpoch: number;
  readOnly: boolean;
  snapshot: LocalSnapshotV1 | null;
  hasImportedCard: boolean;
  binding: LocalCardManifestBindingV1 | null;
  recognition: InstalledPackageRecognitionV1 | null;
  closure: HydratedReleaseDocumentClosureV1 | null;
  packageIntents: readonly (readonly [string, PackageIntent])[];
  locks: readonly (readonly [string, string])[];
  exclusions: readonly string[];
  undo: readonly IntentUndo[];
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
  #pendingHydration: PendingReleaseDocumentHydration | null = null;
  #readOnly = false;
  #lastStableProjection: LocalPreviewProjectionV1 =
    createEmptyLocalPreviewProjectionV1();

  readonly #packageIntents = new Map<string, PackageIntent>();
  readonly #locks = new Map<string, string>();
  readonly #exclusions = new Set<string>();
  readonly #undo = new Array<IntentUndo>();
  readonly #actualReleases = new Map<string, string>();
  readonly #proposedReleases = new Map<string, string | null>();
  readonly #seenActionIds = new Set<string>();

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
    this.#pendingHydration = null;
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
    let consumerRequest: WorkshopConsumerRegistryRequestV1 | null = null;
    try {
      consumerRequest = decodeWorkshopConsumerRegistryRequest(input);
    } catch {
      // The preview action protocol is an intentionally separate lineage.
    }
    if (consumerRequest !== null) {
      return this.#handleConsumerRegistryRequest(consumerRequest);
    }

    let request: WorkshopPreviewWorkerRequestV2;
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

  #captureActionCheckpoint(): WorkerActionCheckpoint {
    return {
      sessionEpoch: this.#sessionEpoch,
      readOnly: this.#readOnly,
      snapshot: this.#snapshot,
      hasImportedCard: this.#hasImportedCard,
      binding: this.#binding,
      recognition: this.#recognition,
      closure: this.#closure,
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

  #acceptAction(request: WorkshopPreviewWorkerRequestV2): boolean {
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

  #prepareAction(request: WorkshopPreviewWorkerRequestV2): void {
    this.#expireIfNecessary(true);
    if (this.#readOnly) return;
    if (
      request.kind !== 'complete-release-documents'
      || this.#pendingHydration?.requestId !== request.requestId
    ) {
      this.#pendingHydration = null;
    }
  }

  #isCurrent(request: WorkshopPreviewWorkerRequestV2): boolean {
    return !this.#disposed
      && request.sessionRevision === this.#latestRevision
      && request.actionId === this.#latestActionId;
  }

  async #execute(
    request: WorkshopPreviewWorkerRequestV2,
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
      this.#undoIntent();
      return { kind: 'state', transition: 'undo-applied' };
    }
    if (request.kind === 'prepare-release-documents') {
      return this.#prepareReleaseDocuments(request, actionEpoch);
    }

    await this.#completeReleaseDocuments(request, actionEpoch);
    return { kind: 'state', transition: 'release-documents-hydrated' };
  }

  async #bootstrapRegistry(
    request: Extract<WorkshopPreviewWorkerRequestV2, {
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
    request: Extract<WorkshopPreviewWorkerRequestV2, { kind: 'import-card' }>,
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
    return isFirstCard ? 'first-card-merged' : 'card-replaced';
  }

  #setPackageIntent(
    packageId: string,
    intentInput: Extract<WorkshopPreviewWorkerRequestV2, {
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

  #undoIntent(): void {
    const undo = this.#undo.pop();
    if (!undo) throw new UndoUnavailableError();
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

  #prepareReleaseDocuments(
    request: Extract<WorkshopPreviewWorkerRequestV2, {
      kind: 'prepare-release-documents';
    }>,
    actionEpoch: number,
  ): Extract<WorkerExecutionOutcome, {
    kind: 'release-document-fetch-plan';
  }> {
    const registry = this.#requireRegistry();
    const expectedSelections = new Map<string, string>();
    for (const [packageId, proposedVersion] of this.#proposedReleases) {
      if (proposedVersion === null) throw new PackageSelectionError();
      expectedSelections.set(packageId, proposedVersion);
    }
    if (request.selections.length !== expectedSelections.size) {
      throw new PackageSelectionError();
    }
    const resources: PendingReleaseDocumentResource[] = [];
    for (const selection of request.selections) {
      if (
        expectedSelections.get(selection.packageId) !== selection.version
      ) {
        throw new PackageSelectionError();
      }
      expectedSelections.delete(selection.packageId);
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
      requestId: request.actionId,
      sessionEpoch: actionEpoch,
      registry,
      selections: Object.freeze(request.selections.map((selection) => (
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
    request: Extract<WorkshopPreviewWorkerRequestV2, {
      kind: 'complete-release-documents';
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
  }

  #clearTransientPlan(): void {
    this.#pendingHydration = null;
    this.#packageIntents.clear();
    this.#locks.clear();
    this.#exclusions.clear();
    this.#undo.length = 0;
    this.#proposedReleases.clear();
  }

  #rebuildActualAndProposed(): void {
    this.#actualReleases.clear();
    for (const release of this.#recognition?.releases ?? []) {
      if (
        release.status === 'available'
        || release.status === 'yanked'
        || release.status === 'withdrawn'
      ) {
        if (!this.#actualReleases.has(release.packageId)) {
          this.#actualReleases.set(release.packageId, release.version);
        }
      }
    }
    this.#rebuildProposed();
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
    this.#readOnly = true;
    this.#pendingHydration = null;
    this.#sessionEpoch += 1;
    this.#clearExpiryTimer();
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
    request: WorkshopPreviewWorkerRequestV2,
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
    const actual = this.#snapshot && this.#binding && this.#recognition
      ? createLocalPreviewActualStateV1({
          snapshot: this.#snapshot,
          binding: this.#binding,
          recognition: this.#recognition,
          closure: this.#closure,
        })
      : null;
    return createLocalPreviewProjectionV1({
      registryIndex: this.#registry?.index ?? null,
      actual,
      closure: this.#closure,
      packageIntents: this.#packageIntents,
      sessionRevision: Math.max(0, this.#latestRevision),
      checking: false,
      readOnly: this.#readOnly,
      missingActualReason: this.#snapshot !== null && this.#registry === null
        ? 'network-incomplete'
        : 'pending-card-context',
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

  #emit(response: WorkshopPreviewWorkerResponseV2): void {
    if (this.#disposed) return;
    this.#postMessage(encodeWorkshopPreviewWorkerResponse(response));
  }

  #emitConsumerRegistry(response: WorkshopConsumerRegistryResponseV1): void {
    if (this.#disposed) return;
    this.#postMessage(encodeWorkshopConsumerRegistryResponse(response));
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
