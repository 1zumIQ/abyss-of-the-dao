'use client';

import type { WorkshopTavernSnapshotV1 } from '@daoyuan/catalog/embed/protocol';
import { z } from 'zod';

import { LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1 } from '@/modules/local-preview/domain';
import {
  consumerReleaseAssetPageCodec,
  consumerReleaseContentCodec,
  consumerReleaseEntryDetailPageCodec,
  consumerReleaseEntryPageCodec,
  consumerReleaseReadmePageCodec,
  consumerReleaseStyleDetailPageCodec,
  consumerReleaseStylePageCodec,
  type ConsumerReleaseAssetPageV1,
  type ConsumerReleaseContentV1,
  type ConsumerReleaseEntryDetailPageV1,
  type ConsumerReleaseEntryPageV1,
  type ConsumerReleaseReadmePageV1,
  type ConsumerReleaseStyleDetailPageV1,
  type ConsumerReleaseStylePageV1,
} from '@/modules/registry/domain';

import {
  decodeWorkshopConsumerReleaseContentResponse,
  decodeWorkshopConsumerRegistryResponse,
  decodeWorkshopLocalPreviewDetailResponse,
  encodeWorkshopConsumerReleaseContentRequest,
  encodeWorkshopConsumerRegistryRequest,
  encodeWorkshopLocalPreviewDetailRequest,
  workshopTavernApplyWorkerRequestCodec,
  workshopTavernApplyWorkerResponseCodec,
  createEmptyWorkshopPreviewWorkerProjectionV2,
  decodeWorkshopPreviewWorkerResponse,
  encodeWorkshopPreviewWorkerRequest,
  type WorkshopConsumerReleaseContentErrorCodeV1,
  type WorkshopConsumerReleaseContentRequestV1,
  type WorkshopConsumerReleaseContentResponseV1,
  type WorkshopConsumerReleaseContentViewV1,
  type WorkshopConsumerRegistryErrorCodeV1,
  type WorkshopConsumerRegistryQueryResultV1,
  type WorkshopConsumerRegistryQueryV1,
  type WorkshopLocalPreviewDetailErrorCodeV1,
  type WorkshopLocalPreviewDetailRequestV1,
  type WorkshopLocalPreviewDetailResponseV1,
  type WorkshopTavernApplyPlanWorkerResponseV1,
  type WorkshopTavernApplyWorkerResponseV1,
  workshopPreviewWorkerViewStateSchemaV4,
  type WorkshopPreviewWorkerErrorCodeV2,
  type WorkshopPreviewWorkerRequestV4,
  type WorkshopPreviewWorkerResponseV4,
  type WorkshopPreviewWorkerViewStateV4,
} from '@/modules/local-preview/worker';

export const workshopPreviewRegistrySnapshotSourceSchemaV1 = z.enum([
  'current',
  'last-known-good',
]);

export type WorkshopPreviewRegistrySnapshotSourceV1 = z.infer<
  typeof workshopPreviewRegistrySnapshotSourceSchemaV1
>;

const workshopPreviewRegistryBytesSchemaV1 = z.strictObject({
  source: workshopPreviewRegistrySnapshotSourceSchemaV1,
  descriptorBytes: z.custom<Uint8Array>(
    (value) => value instanceof Uint8Array,
  ),
  indexBytes: z.custom<Uint8Array>(
    (value) => value instanceof Uint8Array,
  ),
});

export type WorkshopPreviewRegistryBytesV1 = Readonly<z.infer<
  typeof workshopPreviewRegistryBytesSchemaV1
>>;

/** Public Registry transport only. Implementations must never accept local state. */
export type WorkshopPreviewRegistryBytesPort = Readonly<{
  loadForWorker(): Promise<WorkshopPreviewRegistryBytesV1>;
}>;

type ReleaseDocumentFetchPlan = Extract<WorkshopPreviewWorkerResponseV4, {
  kind: 'release-document-fetch-plan';
}>;

export type WorkshopPreviewReleaseDocumentFetchResourceV1 =
  ReleaseDocumentFetchPlan['resources'][number];

/**
 * Public CDN I/O invoked only from a Worker-issued, one-use authenticated
 * plan. Implementations must omit credentials, reject redirects, and honor
 * the supplied signal and byte lengths.
 */
export type WorkshopPreviewRegistryResourceBytesPort = Readonly<{
  fetchReleaseDocuments(
    resources: readonly WorkshopPreviewReleaseDocumentFetchResourceV1[],
    options: Readonly<{ signal: AbortSignal }>,
  ): Promise<readonly Uint8Array[]>;
}>;

export type WorkshopPreviewWorkerLike = Readonly<{
  addEventListener(
    type: 'message' | 'messageerror',
    listener: (event: MessageEvent<unknown>) => void,
  ): void;
  addEventListener(type: 'error', listener: (event: Event) => void): void;
  removeEventListener(
    type: 'message' | 'messageerror',
    listener: (event: MessageEvent<unknown>) => void,
  ): void;
  removeEventListener(type: 'error', listener: (event: Event) => void): void;
  postMessage(message: unknown, transfer?: readonly Transferable[]): void;
  terminate(): void;
}>;

export type WorkshopPreviewLifecycleTarget = Readonly<{
  addEventListener(type: 'pagehide', listener: (event: PageTransitionEvent) => void): void;
  removeEventListener(type: 'pagehide', listener: (event: PageTransitionEvent) => void): void;
}>;

export type WorkshopPreviewSessionOptions = Readonly<{
  workerFactory: () => WorkshopPreviewWorkerLike;
  registryBytes: WorkshopPreviewRegistryBytesPort;
  registryResources: WorkshopPreviewRegistryResourceBytesPort;
  lifecycleTarget?: WorkshopPreviewLifecycleTarget | null;
  createActionId?: () => string;
}>;

export type WorkshopPreviewCardFile = Readonly<{
  size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}>;

export type WorkshopConsumerReleaseContentRequestOptions = Readonly<{
  signal?: AbortSignal;
}>;

export class WorkshopPreviewActionSupersededError extends Error {
  readonly code = 'WORKSHOP_PREVIEW_ACTION_SUPERSEDED' as const;

  constructor() {
    super('Workshop preview action was superseded');
    this.name = 'WorkshopPreviewActionSupersededError';
  }
}

export class WorkshopPreviewSessionTerminatedError extends Error {
  readonly code = 'WORKSHOP_PREVIEW_SESSION_TERMINATED' as const;

  constructor() {
    super('Workshop preview session has ended');
    this.name = 'WorkshopPreviewSessionTerminatedError';
  }
}

export class WorkshopPreviewWorkerActionError extends Error {
  readonly code = 'WORKSHOP_PREVIEW_WORKER_ACTION_FAILED' as const;

  constructor(readonly workerCode: WorkshopPreviewWorkerErrorCodeV2) {
    super('Workshop preview check could not be completed');
    this.name = 'WorkshopPreviewWorkerActionError';
  }
}

export class WorkshopPreviewWorkerProtocolError extends Error {
  readonly code = 'WORKSHOP_PREVIEW_WORKER_PROTOCOL_INVALID' as const;

  constructor() {
    super('Workshop preview Worker returned an invalid message');
    this.name = 'WorkshopPreviewWorkerProtocolError';
  }
}

export class WorkshopTavernApplyPlanError extends Error {
  readonly code = 'WORKSHOP_TAVERN_APPLY_PLAN_FAILED' as const;

  constructor(readonly workerCode: Extract<
    WorkshopTavernApplyWorkerResponseV1,
    { type: 'error' }
  >['code']) {
    super('Workshop Tavern apply plan could not be created');
    this.name = 'WorkshopTavernApplyPlanError';
  }
}

export class WorkshopConsumerRegistryQueryError extends Error {
  readonly code = 'WORKSHOP_CONSUMER_REGISTRY_QUERY_FAILED' as const;

  constructor(readonly workerCode: WorkshopConsumerRegistryErrorCodeV1) {
    super('Workshop consumer Registry query could not be completed');
    this.name = 'WorkshopConsumerRegistryQueryError';
  }
}

export class WorkshopConsumerReleaseContentError extends Error {
  readonly code = 'WORKSHOP_CONSUMER_RELEASE_CONTENT_FAILED' as const;

  constructor(readonly workerCode: WorkshopConsumerReleaseContentErrorCodeV1) {
    super('Workshop release content could not be loaded');
    this.name = 'WorkshopConsumerReleaseContentError';
  }
}

export class WorkshopConsumerReleaseContentCancelledError extends Error {
  readonly code = 'WORKSHOP_CONSUMER_RELEASE_CONTENT_CANCELLED' as const;

  constructor() {
    super('Workshop release content request was cancelled');
    this.name = 'WorkshopConsumerReleaseContentCancelledError';
  }
}

export class WorkshopLocalPreviewDetailError extends Error {
  readonly code = 'WORKSHOP_LOCAL_PREVIEW_DETAIL_FAILED' as const;

  constructor(readonly workerCode: WorkshopLocalPreviewDetailErrorCodeV1) {
    super('Workshop local preview detail could not be loaded');
    this.name = 'WorkshopLocalPreviewDetailError';
  }
}

export class WorkshopLocalPreviewDetailCancelledError extends Error {
  readonly code = 'WORKSHOP_LOCAL_PREVIEW_DETAIL_CANCELLED' as const;

  constructor() {
    super('Workshop local preview detail request was cancelled');
    this.name = 'WorkshopLocalPreviewDetailCancelledError';
  }
}

type PendingStateAction = Readonly<{
  expected: 'state';
  sessionRevision: number;
  actionId: string;
  resolve(state: WorkshopPreviewWorkerViewStateV4): void;
  reject(error: Error): void;
}>;

type PendingFetchPlanAction = Readonly<{
  expected: 'release-document-fetch-plan';
  sessionRevision: number;
  actionId: string;
  resolve(plan: ReleaseDocumentFetchPlan): void;
  reject(error: Error): void;
}>;

type PendingResolutionAction = Readonly<{
  expected: 'state-or-release-document-fetch-plan';
  sessionRevision: number;
  actionId: string;
  resolve(state: WorkshopPreviewWorkerViewStateV4 | ReleaseDocumentFetchPlan): void;
  reject(error: Error): void;
}>;

type PendingAction =
  | PendingStateAction
  | PendingFetchPlanAction
  | PendingResolutionAction;

type PendingConsumerRegistryQuery = Readonly<{
  query: WorkshopConsumerRegistryQueryV1;
  resolve(result: WorkshopConsumerRegistryQueryResultV1): void;
  reject(error: Error): void;
}>;

export type WorkshopConsumerReleaseContentViewResultV1 =
  | Readonly<{ kind: 'entries'; projection: ConsumerReleaseEntryPageV1 }>
  | Readonly<{ kind: 'assets'; projection: ConsumerReleaseAssetPageV1 }>
  | Readonly<{ kind: 'readme'; projection: ConsumerReleaseReadmePageV1 }>
  | Readonly<{ kind: 'styles'; projection: ConsumerReleaseStylePageV1 }>
  | Readonly<{
    kind: 'entry-detail';
    projection: ConsumerReleaseEntryDetailPageV1;
  }>
  | Readonly<{
    kind: 'style-detail';
    projection: ConsumerReleaseStyleDetailPageV1;
  }>;

type PendingConsumerReleaseContent = {
  readonly packageId: string;
  readonly version: string;
  readonly expected: 'overview' | WorkshopConsumerReleaseContentViewV1['kind'];
  readonly view: WorkshopConsumerReleaseContentViewV1 | null;
  readonly controller: AbortController;
  readonly detachExternalAbort: () => void;
  readonly resolve: (
    result: ConsumerReleaseContentV1 | WorkshopConsumerReleaseContentViewResultV1,
  ) => void;
  readonly reject: (error: Error) => void;
  fetchStarted: boolean;
};

type WorkshopLocalPreviewDetailSuccessV1 = Extract<
  WorkshopLocalPreviewDetailResponseV1,
  { status: 'success' }
>['result'];

export type WorkshopLocalPreviewNodeDetailV1 = Extract<
  WorkshopLocalPreviewDetailSuccessV1,
  { kind: 'node' }
>['node'];

export type WorkshopLocalPreviewEntryContentDetailV1 = Extract<
  WorkshopLocalPreviewDetailSuccessV1,
  { kind: 'package-entry-content' }
>['detail'];

type LocalPreviewDetailExpectation =
  | Readonly<{
    kind: 'node';
    nodeKind: 'component' | 'package';
    ownerId: string;
  }>
  | Readonly<{
    kind: 'package-entry-content';
    packageId: string;
    version: string;
    entryId: string;
  }>;

type PendingLocalPreviewDetail = Readonly<{
  expected: LocalPreviewDetailExpectation;
  sessionRevision: number;
  detachExternalAbort(): void;
  resolve(result: WorkshopLocalPreviewDetailSuccessV1): void;
  reject(error: Error): void;
}>;

type PendingTavernApplyPlan = Readonly<{
  sessionRevision: number;
  resolve(result: WorkshopTavernApplyPlanWorkerResponseV1): void;
  reject(error: Error): void;
}>;

type WorkshopConsumerReleaseContentRequestPayload =
  | Omit<Extract<WorkshopConsumerReleaseContentRequestV1, {
    kind: 'open';
  }>, 'channel' | 'requestId'>
  | Omit<Extract<WorkshopConsumerReleaseContentRequestV1, {
    kind: 'query';
  }>, 'channel' | 'requestId'>;

function consumerRegistryResultMatchesQuery(
  query: WorkshopConsumerRegistryQueryV1,
  result: WorkshopConsumerRegistryQueryResultV1,
): boolean {
  if (result.kind !== 'not-found') return result.kind === query.kind;
  if (query.kind === 'publisher') return result.resource === 'publisher';
  if (query.kind === 'latest-package') return result.resource === 'package';
  if (query.kind === 'exact-release') {
    return result.resource === 'package' || result.resource === 'release';
  }
  return false;
}

function consumerReleaseContentResultMatchesView(
  view: WorkshopConsumerReleaseContentViewV1,
  result: WorkshopConsumerReleaseContentViewResultV1,
): boolean {
  if (view.kind === 'entries' && result.kind === 'entries') {
    return result.projection.offset === view.offset;
  }
  if (view.kind === 'assets' && result.kind === 'assets') {
    return result.projection.offset === view.offset;
  }
  if (view.kind === 'styles' && result.kind === 'styles') {
    return result.projection.offset === view.offset;
  }
  if (view.kind === 'readme' && result.kind === 'readme') {
    return result.projection.page === null
      ? view.offset === 0
      : result.projection.page.offset === view.offset;
  }
  if (view.kind === 'entry-detail' && result.kind === 'entry-detail') {
    return result.projection.entryId === view.entryId
      && result.projection.page.offset === view.offset;
  }
  if (view.kind === 'style-detail' && result.kind === 'style-detail') {
    return result.projection.path === view.path
      && result.projection.page.offset === view.offset;
  }
  return false;
}

function localPreviewDetailMatchesExpectation(
  expected: LocalPreviewDetailExpectation,
  result: WorkshopLocalPreviewDetailSuccessV1,
): boolean {
  if (expected.kind === 'node' && result.kind === 'node') {
    return result.node.kind === expected.nodeKind
      && result.node.ownerId === expected.ownerId;
  }
  if (
    expected.kind === 'package-entry-content'
    && result.kind === 'package-entry-content'
  ) {
    return result.detail.packageId === expected.packageId
      && result.detail.version === expected.version
      && result.detail.entry.entryId === expected.entryId;
  }
  return false;
}

type WorkshopPreviewWorkerRequestPayload =
  WorkshopPreviewWorkerRequestV4 extends infer Request
    ? Request extends WorkshopPreviewWorkerRequestV4
      ? Omit<Request, 'sessionRevision' | 'actionId'>
      : never
    : never;

function freezeTree<Value>(value: Value): Value {
  const pending: object[] = [];
  const visited = new WeakSet<object>();
  if (typeof value === 'object' && value !== null) pending.push(value);
  while (pending.length > 0) {
    const current = pending.pop();
    if (!current || visited.has(current)) continue;
    visited.add(current);
    for (const child of Object.values(current as Record<PropertyKey, unknown>)) {
      if (typeof child === 'object' && child !== null) pending.push(child);
    }
    Object.freeze(current);
  }
  return value;
}

function createEmptyState(): WorkshopPreviewWorkerViewStateV4 {
  return freezeTree(workshopPreviewWorkerViewStateSchemaV4.parse({
    analysis: {
      status: 'no-verdict',
      verdict: null,
      reason: 'initializing',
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
    projection: createEmptyWorkshopPreviewWorkerProjectionV2(),
  }));
}

function createEndedState(): WorkshopPreviewWorkerViewStateV4 {
  return freezeTree(workshopPreviewWorkerViewStateSchemaV4.parse({
    analysis: {
      status: 'no-verdict',
      verdict: null,
      reason: 'ended-reload-required',
    },
    readOnly: true,
    card: null,
    installedReleases: [],
    packageIntents: [],
    locks: 0,
    exclusions: 0,
    undoDepth: 0,
    closure: null,
    transition: null,
    projection: createEmptyWorkshopPreviewWorkerProjectionV2('snapshot-expired'),
  }));
}

function checkingState(
  current: WorkshopPreviewWorkerViewStateV4,
): WorkshopPreviewWorkerViewStateV4 {
  return freezeTree(workshopPreviewWorkerViewStateSchemaV4.parse({
    ...current,
    analysis: {
      ...current.analysis,
      status: 'checking',
      verdict: null,
      reason: 'checking',
    },
    transition: null,
  }));
}

function incompleteState(
  current: WorkshopPreviewWorkerViewStateV4,
  workerCode: WorkshopPreviewWorkerErrorCodeV2,
): WorkshopPreviewWorkerViewStateV4 {
  const expired = workerCode === 'SNAPSHOT_EXPIRED' || workerCode === 'READ_ONLY';
  return freezeTree(workshopPreviewWorkerViewStateSchemaV4.parse({
    ...current,
    analysis: {
      status: 'no-verdict',
      verdict: null,
      reason: expired ? 'snapshot-expired' : 'check-incomplete',
    },
    readOnly: expired || current.readOnly,
    transition: expired ? 'snapshot-expired' : null,
  }));
}

function transferableBuffers(
  request: WorkshopPreviewWorkerRequestV4,
): readonly Transferable[] {
  const bytes: Uint8Array[] = [];
  if (request.kind === 'bootstrap-registry') {
    bytes.push(request.descriptorBytes, request.indexBytes);
  } else if (request.kind === 'import-card') {
    bytes.push(request.cardBytes);
  } else if (
    request.kind === 'complete-release-documents'
    || request.kind === 'complete-actual-release-documents'
  ) {
    bytes.push(...request.documents.map((document) => document.bytes));
  }
  return bytes
    .map(({ buffer }) => buffer)
    .filter((buffer): buffer is ArrayBuffer => buffer instanceof ArrayBuffer);
}

function defaultActionId(): string {
  return globalThis.crypto.randomUUID();
}

function defaultLifecycleTarget(): WorkshopPreviewLifecycleTarget | null {
  return typeof window === 'undefined' ? null : window;
}

function isUint8ArrayList(value: unknown): value is readonly Uint8Array[] {
  return Array.isArray(value)
    && value.every((item: unknown) => item instanceof Uint8Array);
}

/**
 * One tab-memory owner for all Workshop consumer routes. It deliberately has
 * no storage, fetch, logging, analytics, or server-session dependency.
 */
export class WorkshopPreviewSession {
  readonly #workerFactory: WorkshopPreviewSessionOptions['workerFactory'];
  readonly #registryBytes: WorkshopPreviewRegistryBytesPort;
  readonly #registryResources: WorkshopPreviewRegistryResourceBytesPort;
  readonly #lifecycleTarget: WorkshopPreviewLifecycleTarget | null;
  readonly #createActionId: () => string;
  readonly #listeners = new Set<() => void>();
  readonly #pendingConsumerRegistryQueries = new Map<
    string,
    PendingConsumerRegistryQuery
  >();
  readonly #pendingConsumerReleaseContent = new Map<
    string,
    PendingConsumerReleaseContent
  >();
  readonly #pendingLocalPreviewDetails = new Map<
    string,
    PendingLocalPreviewDetail
  >();
  readonly #pendingTavernApplyPlans = new Map<
    string,
    PendingTavernApplyPlan
  >();

  #worker: WorkshopPreviewWorkerLike | null = null;
  #state = createEmptyState();
  #registrySnapshotSource: WorkshopPreviewRegistrySnapshotSourceV1 | null = null;
  #pending: PendingAction | null = null;
  #sessionRevision = 0;
  #latestActionId: string | null = null;
  #startPromise: Promise<WorkshopPreviewWorkerViewStateV4> | null = null;
  #resourceAbortController: AbortController | null = null;
  #connectionLeases = 0;
  #connectionGeneration = 0;
  #lifecycleRegistered = false;
  #cardImportGeneration = 0;
  #terminated = false;

  readonly #onWorkerMessage = (event: MessageEvent<unknown>): void => {
    this.#handleWorkerMessage(event.data);
  };

  readonly #onPageHide = (_event: PageTransitionEvent): void => {
    this.dispose();
  };

  readonly #onWorkerError = (_event: Event): void => {
    this.#endFromWorkerFailure(new WorkshopPreviewWorkerProtocolError());
  };

  readonly #onWorkerMessageError = (_event: MessageEvent<unknown>): void => {
    this.#endFromWorkerFailure(new WorkshopPreviewWorkerProtocolError());
  };

  constructor(options: WorkshopPreviewSessionOptions) {
    this.#workerFactory = options.workerFactory;
    this.#registryBytes = options.registryBytes;
    this.#registryResources = options.registryResources;
    this.#lifecycleTarget = options.lifecycleTarget === undefined
      ? defaultLifecycleTarget()
      : options.lifecycleTarget;
    this.#createActionId = options.createActionId ?? defaultActionId;
  }

  getSnapshot = (): WorkshopPreviewWorkerViewStateV4 => this.#state;

  getRegistrySnapshotSource = ():
    WorkshopPreviewRegistrySnapshotSourceV1 | null => (
      this.#registrySnapshotSource
    );

  getRevision = (): number => this.#sessionRevision;

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  connect(): () => void {
    if (this.#terminated) throw new WorkshopPreviewSessionTerminatedError();
    this.#connectionLeases += 1;
    this.#connectionGeneration += 1;
    this.#ensureLifecycleRegistered();
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      if (this.#terminated) return;
      this.#connectionLeases -= 1;
      if (this.#connectionLeases !== 0) return;
      const cleanupGeneration = ++this.#connectionGeneration;
      globalThis.queueMicrotask(() => {
        if (
          !this.#terminated
          && this.#connectionLeases === 0
          && this.#connectionGeneration === cleanupGeneration
        ) {
          this.dispose();
        }
      });
    };
  }

  start(): Promise<WorkshopPreviewWorkerViewStateV4> {
    if (this.#terminated) {
      return Promise.reject(new WorkshopPreviewSessionTerminatedError());
    }
    this.#ensureLifecycleRegistered();
    if (this.#startPromise) return this.#startPromise;
    this.#startPromise = this.#startInternal();
    return this.#startPromise;
  }

  async importCardFile(
    file: WorkshopPreviewCardFile,
  ): Promise<WorkshopPreviewWorkerViewStateV4> {
    const importGeneration = this.#supersedePendingCardImports();
    if (
      !Number.isSafeInteger(file.size)
      || file.size < 0
      || file.size > LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1.utf8Bytes
    ) {
      throw new WorkshopPreviewWorkerActionError('CARD_INVALID');
    }
    this.#ensureLifecycleRegistered();
    const bytes = new Uint8Array(await file.arrayBuffer());
    this.#assertCardImportCurrent(importGeneration);
    if (bytes.byteLength !== file.size) {
      throw new WorkshopPreviewWorkerActionError('CARD_INVALID');
    }
    await this.#prepareImport();
    this.#assertCardImportCurrent(importGeneration);
    const state = await this.#dispatch({ kind: 'import-card', cardBytes: bytes });
    if (this.#registrySnapshotSource === null) return state;
    const hydrated = await this.#hydrateActualReleaseDocuments();
    this.#assertCardImportCurrent(importGeneration);
    return hydrated.packageIntents.length > 0
      && hydrated.card?.status !== 'unsupported-card'
      ? this.#resolveProposal({ kind: 'repair' })
      : hydrated;
  }

  async importCardBytes(
    cardBytes: Uint8Array,
  ): Promise<WorkshopPreviewWorkerViewStateV4> {
    const importGeneration = this.#supersedePendingCardImports();
    if (
      !(cardBytes instanceof Uint8Array)
      || cardBytes.byteLength > LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1.utf8Bytes
    ) {
      throw new WorkshopPreviewWorkerActionError('CARD_INVALID');
    }
    const ownedBytes = Uint8Array.from(cardBytes);
    await this.#prepareImport();
    this.#assertCardImportCurrent(importGeneration);
    const state = await this.#dispatch({
      kind: 'import-card',
      cardBytes: ownedBytes,
    });
    if (this.#registrySnapshotSource === null) return state;
    const hydrated = await this.#hydrateActualReleaseDocuments();
    this.#assertCardImportCurrent(importGeneration);
    return hydrated.packageIntents.length > 0
      && hydrated.card?.status !== 'unsupported-card'
      ? this.#resolveProposal({ kind: 'repair' })
      : hydrated;
  }

  async importTavernSnapshot(
    snapshot: WorkshopTavernSnapshotV1,
  ): Promise<WorkshopPreviewWorkerViewStateV4> {
    const importGeneration = this.#supersedePendingCardImports();
    await this.#prepareImport();
    this.#assertCardImportCurrent(importGeneration);
    const state = await this.#dispatch({
      kind: 'import-tavern-snapshot',
      snapshot,
    });
    if (this.#registrySnapshotSource === null) return state;
    const hydrated = await this.#hydrateActualReleaseDocuments();
    this.#assertCardImportCurrent(importGeneration);
    return hydrated.packageIntents.length > 0
      && hydrated.card?.status !== 'unsupported-card'
      ? this.#resolveProposal({ kind: 'repair' })
      : hydrated;
  }

  async setPackageIntent(
    packageId: string,
    intent:
      | Readonly<{ operation: 'add-unlocked' }>
      | Readonly<{ operation: 'pin'; version: string }>
      | Readonly<{ operation: 'remove' | 'clear' }>,
  ): Promise<WorkshopPreviewWorkerViewStateV4> {
    this.#supersedePendingCardImports();
    await this.start();
    return this.#resolveProposal({
      kind: 'set-package-intent',
      packageId,
      intent,
    });
  }

  async undo(): Promise<WorkshopPreviewWorkerViewStateV4> {
    this.#supersedePendingCardImports();
    await this.start();
    return this.#dispatch({ kind: 'undo' });
  }

  async hydrateReleaseDocuments(
    selections: readonly Readonly<{ packageId: string; version: string }>[],
  ): Promise<WorkshopPreviewWorkerViewStateV4> {
    this.#supersedePendingCardImports();
    await this.start();
    return this.#hydrateReleaseDocumentLane(
      { kind: 'prepare-release-documents', selections: [...selections] },
      'proposal',
    );
  }

  async applyDirectSwitch(
    action: Extract<WorkshopPreviewWorkerRequestV4, {
      kind: 'apply-direct-switch';
    }>['action'],
  ): Promise<WorkshopPreviewWorkerViewStateV4> {
    this.#supersedePendingCardImports();
    await this.start();
    return this.#resolveProposal({ kind: 'apply-direct-switch', action });
  }

  async repair(): Promise<WorkshopPreviewWorkerViewStateV4> {
    this.#supersedePendingCardImports();
    await this.start();
    return this.#resolveProposal({ kind: 'repair' });
  }

  async applyPackageContent(
    packageId: string,
    version: string,
    operation: Extract<WorkshopPreviewWorkerRequestV4, {
      kind: 'apply-package-content';
    }>['operation'],
  ): Promise<WorkshopPreviewWorkerViewStateV4> {
    this.#supersedePendingCardImports();
    await this.start();
    return this.#dispatch({
      kind: 'apply-package-content',
      packageId,
      version,
      operation,
    });
  }

  async createTavernApplyPlan(
    snapshotId: string,
  ): Promise<WorkshopTavernApplyPlanWorkerResponseV1> {
    await this.start();
    if (this.#terminated || this.#worker === null) {
      throw new WorkshopPreviewSessionTerminatedError();
    }
    if (this.#state.readOnly) {
      throw new WorkshopPreviewWorkerActionError('READ_ONLY');
    }
    if (this.#pendingTavernApplyPlans.size >= 4) {
      throw new WorkshopPreviewWorkerProtocolError();
    }
    const requestId = this.#createAuxiliaryRequestId();
    const sessionRevision = this.#sessionRevision;
    const completion = new Promise<WorkshopTavernApplyPlanWorkerResponseV1>(
      (resolve, reject) => {
        this.#pendingTavernApplyPlans.set(requestId, {
          sessionRevision,
          resolve,
          reject,
        });
      },
    );
    try {
      this.#worker.postMessage(workshopTavernApplyWorkerRequestCodec.encode({
        source: 'daoyuan-workshop-tavern-apply-worker',
        type: 'create-apply-plan',
        requestId,
        snapshotId,
        sessionRevision,
      }));
    } catch {
      const pending = this.#pendingTavernApplyPlans.get(requestId);
      this.#pendingTavernApplyPlans.delete(requestId);
      pending?.reject(new WorkshopPreviewWorkerProtocolError());
    }
    return completion;
  }

  async loadLocalPreviewNodeDetail(
    input: Readonly<{
      nodeKind: 'component' | 'package';
      ownerId: string;
    }>,
    options: WorkshopConsumerReleaseContentRequestOptions = {},
  ): Promise<WorkshopLocalPreviewNodeDetailV1> {
    await this.#prepareImport();
    const result = await this.#dispatchLocalPreviewDetail({
      kind: 'node',
      ...input,
    }, options);
    if (result.kind !== 'node') throw new WorkshopPreviewWorkerProtocolError();
    return result.node;
  }

  async loadLocalPreviewEntryContentDetail(
    input: Readonly<{
      packageId: string;
      version: string;
      entryId: string;
    }>,
    options: WorkshopConsumerReleaseContentRequestOptions = {},
  ): Promise<WorkshopLocalPreviewEntryContentDetailV1> {
    await this.#prepareImport();
    const result = await this.#dispatchLocalPreviewDetail({
      kind: 'package-entry-content',
      ...input,
    }, options);
    if (result.kind !== 'package-entry-content') {
      throw new WorkshopPreviewWorkerProtocolError();
    }
    return result.detail;
  }

  async #hydrateActualReleaseDocuments(): Promise<
    WorkshopPreviewWorkerViewStateV4
  > {
    return this.#hydrateReleaseDocumentLane(
      { kind: 'prepare-actual-release-documents' },
      'actual',
    );
  }

  async #resolveProposal(
    payload: Extract<WorkshopPreviewWorkerRequestPayload, {
      kind: 'set-package-intent' | 'apply-direct-switch' | 'repair';
    }>,
  ): Promise<WorkshopPreviewWorkerViewStateV4> {
    const outcome = await this.#dispatchForResolution(payload);
    if ('kind' in outcome) {
      return this.#hydrateReleaseDocumentPlan(outcome, 'proposal');
    }
    return outcome;
  }

  async #hydrateReleaseDocumentLane(
    prepare: Extract<WorkshopPreviewWorkerRequestPayload, {
      kind: 'prepare-release-documents' | 'prepare-actual-release-documents';
    }>,
    lane: 'actual' | 'proposal',
  ): Promise<WorkshopPreviewWorkerViewStateV4> {
    const plan = await this.#dispatchForFetchPlan(prepare);
    return this.#hydrateReleaseDocumentPlan(plan, lane);
  }

  async #hydrateReleaseDocumentPlan(
    plan: ReleaseDocumentFetchPlan,
    lane: 'actual' | 'proposal',
  ): Promise<WorkshopPreviewWorkerViewStateV4> {
    this.#assertCurrentFetchPlan(plan);
    const controller = new AbortController();
    this.#resourceAbortController?.abort();
    this.#resourceAbortController = controller;
    let fetched: readonly Uint8Array[];
    try {
      fetched = await this.#registryResources.fetchReleaseDocuments(
        plan.resources,
        { signal: controller.signal },
      );
    } catch {
      this.#assertCurrentResourceFetch(controller, plan);
      controller.abort();
      this.#resourceAbortController = null;
      this.#setState(incompleteState(
        this.#state,
        'RELEASE_DOCUMENT_CLOSURE_INVALID',
      ));
      throw new WorkshopPreviewWorkerActionError(
        'RELEASE_DOCUMENT_CLOSURE_INVALID',
      );
    }
    this.#assertCurrentResourceFetch(controller, plan);
    this.#resourceAbortController = null;
    const fetchedValue: unknown = fetched;
    if (
      !isUint8ArrayList(fetchedValue)
      || fetchedValue.length !== plan.resources.length
      || fetchedValue.some((bytes, index) => (
        bytes.byteLength !== plan.resources[index]?.byteLength
      ))
    ) {
      this.#setState(incompleteState(
        this.#state,
        'RELEASE_DOCUMENT_CLOSURE_INVALID',
      ));
      throw new WorkshopPreviewWorkerActionError(
        'RELEASE_DOCUMENT_CLOSURE_INVALID',
      );
    }
    const documents = fetchedValue.map((bytes) => ({
      bytes: Uint8Array.from(bytes),
    }));
    return lane === 'actual'
      ? this.#dispatch({
        kind: 'complete-actual-release-documents',
        requestId: plan.requestId,
        documents,
      })
      : this.#dispatch({
        kind: 'complete-release-documents',
        requestId: plan.requestId,
        documents,
      });
  }

  async queryConsumerRegistry(
    query: WorkshopConsumerRegistryQueryV1,
  ): Promise<WorkshopConsumerRegistryQueryResultV1> {
    await this.start();
    if (this.#terminated || this.#worker === null) {
      throw new WorkshopPreviewSessionTerminatedError();
    }
    let requestId = this.#createActionId();
    let attempts = 1;
    while (this.#pendingConsumerRegistryQueries.has(requestId)) {
      if (attempts >= 8) {
        throw new WorkshopPreviewWorkerProtocolError();
      }
      requestId = this.#createActionId();
      attempts += 1;
    }
    const request = encodeWorkshopConsumerRegistryRequest({
      channel: 'consumer-registry',
      requestId,
      query,
    });
    const completion = new Promise<WorkshopConsumerRegistryQueryResultV1>(
      (resolve, reject) => {
        this.#pendingConsumerRegistryQueries.set(requestId, {
          query,
          resolve,
          reject,
        });
      },
    );
    this.#worker.postMessage(request);
    return completion;
  }

  async openConsumerReleaseContent(
    packageId: string,
    version: string,
    options: WorkshopConsumerReleaseContentRequestOptions = {},
  ): Promise<ConsumerReleaseContentV1> {
    await this.start();
    return this.#dispatchConsumerReleaseContent(
      {
        kind: 'open',
        packageId,
        version,
      },
      'overview',
      options,
    ) as Promise<ConsumerReleaseContentV1>;
  }

  async queryConsumerReleaseContent(
    packageId: string,
    version: string,
    view: WorkshopConsumerReleaseContentViewV1,
    options: WorkshopConsumerReleaseContentRequestOptions = {},
  ): Promise<WorkshopConsumerReleaseContentViewResultV1> {
    await this.start();
    return this.#dispatchConsumerReleaseContent(
      {
        kind: 'query',
        packageId,
        version,
        view,
      },
      view.kind,
      options,
    ) as Promise<WorkshopConsumerReleaseContentViewResultV1>;
  }

  #dispatchLocalPreviewDetail(
    expected: LocalPreviewDetailExpectation,
    options: WorkshopConsumerReleaseContentRequestOptions,
  ): Promise<WorkshopLocalPreviewDetailSuccessV1> {
    if (this.#terminated || this.#worker === null) {
      return Promise.reject(new WorkshopPreviewSessionTerminatedError());
    }
    if (options.signal?.aborted) {
      return Promise.reject(new WorkshopLocalPreviewDetailCancelledError());
    }
    if (this.#pendingLocalPreviewDetails.size >= 16) {
      return Promise.reject(new WorkshopLocalPreviewDetailError(
        'CLIENT_PROFILE_LIMIT_EXCEEDED',
      ));
    }
    const requestId = this.#createAuxiliaryRequestId();
    const sessionRevision = this.#sessionRevision;
    const request = encodeWorkshopLocalPreviewDetailRequest({
      channel: 'local-preview-detail',
      requestId,
      sessionRevision,
      ...expected,
    } as WorkshopLocalPreviewDetailRequestV1);
    const onExternalAbort = (): void => {
      this.#cancelLocalPreviewDetail(requestId);
    };
    const detachExternalAbort = (): void => {
      options.signal?.removeEventListener('abort', onExternalAbort);
    };
    const completion = new Promise<WorkshopLocalPreviewDetailSuccessV1>(
      (resolve, reject) => {
        this.#pendingLocalPreviewDetails.set(requestId, {
          expected,
          sessionRevision,
          detachExternalAbort,
          resolve,
          reject,
        });
      },
    );
    options.signal?.addEventListener('abort', onExternalAbort, { once: true });
    if (options.signal?.aborted) {
      this.#cancelLocalPreviewDetail(requestId);
      return completion;
    }
    try {
      this.#worker.postMessage(request);
    } catch {
      const pending = this.#pendingLocalPreviewDetails.get(requestId);
      if (pending) {
        this.#finishLocalPreviewDetail(
          requestId,
          pending,
          new WorkshopPreviewWorkerProtocolError(),
        );
      }
    }
    return completion;
  }

  dispose(): void {
    if (this.#terminated) return;
    this.#terminated = true;
    this.#connectionLeases = 0;
    this.#connectionGeneration += 1;
    this.#cardImportGeneration += 1;
    this.#removeLifecycleRegistration();
    this.#resourceAbortController?.abort();
    this.#resourceAbortController = null;
    this.#pending?.reject(new WorkshopPreviewSessionTerminatedError());
    this.#pending = null;
    for (const pending of this.#pendingConsumerRegistryQueries.values()) {
      pending.reject(new WorkshopPreviewSessionTerminatedError());
    }
    this.#pendingConsumerRegistryQueries.clear();
    for (const pending of this.#pendingConsumerReleaseContent.values()) {
      pending.controller.abort();
      pending.detachExternalAbort();
      pending.reject(new WorkshopPreviewSessionTerminatedError());
    }
    this.#pendingConsumerReleaseContent.clear();
    this.#rejectAllLocalPreviewDetails(
      new WorkshopPreviewSessionTerminatedError(),
    );
    this.#rejectAllTavernApplyPlans(
      new WorkshopPreviewSessionTerminatedError(),
    );
    if (this.#worker) {
      this.#worker.removeEventListener('message', this.#onWorkerMessage);
      this.#worker.removeEventListener('error', this.#onWorkerError);
      this.#worker.removeEventListener('messageerror', this.#onWorkerMessageError);
      this.#worker.terminate();
      this.#worker = null;
    }
    this.#registrySnapshotSource = null;
    this.#latestActionId = null;
    this.#state = createEndedState();
    this.#notify();
  }

  #dispatchConsumerReleaseContent(
    payload: WorkshopConsumerReleaseContentRequestPayload,
    expected: PendingConsumerReleaseContent['expected'],
    options: WorkshopConsumerReleaseContentRequestOptions,
  ): Promise<
    ConsumerReleaseContentV1 | WorkshopConsumerReleaseContentViewResultV1
  > {
    if (this.#terminated || this.#worker === null) {
      return Promise.reject(new WorkshopPreviewSessionTerminatedError());
    }
    if (options.signal?.aborted) {
      return Promise.reject(new WorkshopConsumerReleaseContentCancelledError());
    }
    if (this.#pendingConsumerReleaseContent.size >= 16) {
      return Promise.reject(new WorkshopConsumerReleaseContentError(
        'CLIENT_PROFILE_LIMIT_EXCEEDED',
      ));
    }
    const requestId = this.#createAuxiliaryRequestId();
    const request = encodeWorkshopConsumerReleaseContentRequest({
      channel: 'consumer-release-content',
      requestId,
      ...payload,
    } as WorkshopConsumerReleaseContentRequestV1);
    const controller = new AbortController();
    const onExternalAbort = (): void => {
      this.#cancelConsumerReleaseContent(requestId);
    };
    const detachExternalAbort = (): void => {
      options.signal?.removeEventListener('abort', onExternalAbort);
    };
    const completion = new Promise<
      ConsumerReleaseContentV1 | WorkshopConsumerReleaseContentViewResultV1
    >((resolve, reject) => {
      this.#pendingConsumerReleaseContent.set(requestId, {
        packageId: payload.packageId,
        version: payload.version,
        expected,
        view: payload.kind === 'query' ? payload.view : null,
        controller,
        detachExternalAbort,
        resolve,
        reject,
        fetchStarted: false,
      });
    });
    options.signal?.addEventListener('abort', onExternalAbort, { once: true });
    if (options.signal?.aborted) {
      this.#cancelConsumerReleaseContent(requestId);
      return completion;
    }
    try {
      this.#worker.postMessage(request);
    } catch {
      const pending = this.#pendingConsumerReleaseContent.get(requestId);
      if (pending) {
        this.#finishConsumerReleaseContent(
          requestId,
          pending,
          new WorkshopPreviewWorkerProtocolError(),
        );
      }
    }
    return completion;
  }

  #createAuxiliaryRequestId(): string {
    let requestId = this.#createActionId();
    let attempts = 1;
    while (
      this.#pendingConsumerRegistryQueries.has(requestId)
      || this.#pendingConsumerReleaseContent.has(requestId)
      || this.#pendingLocalPreviewDetails.has(requestId)
      || this.#pendingTavernApplyPlans.has(requestId)
    ) {
      if (attempts >= 8) throw new WorkshopPreviewWorkerProtocolError();
      requestId = this.#createActionId();
      attempts += 1;
    }
    return requestId;
  }

  #cancelConsumerReleaseContent(requestId: string): void {
    const pending = this.#pendingConsumerReleaseContent.get(requestId);
    if (!pending) return;
    this.#pendingConsumerReleaseContent.delete(requestId);
    pending.controller.abort();
    pending.detachExternalAbort();
    pending.reject(new WorkshopConsumerReleaseContentCancelledError());
    if (this.#worker && !this.#terminated) {
      this.#worker.postMessage(encodeWorkshopConsumerReleaseContentRequest({
        channel: 'consumer-release-content',
        requestId,
        kind: 'cancel',
      }));
    }
  }

  #cancelLocalPreviewDetail(requestId: string): void {
    const pending = this.#pendingLocalPreviewDetails.get(requestId);
    if (!pending) return;
    this.#finishLocalPreviewDetail(
      requestId,
      pending,
      new WorkshopLocalPreviewDetailCancelledError(),
    );
  }

  async #startInternal(): Promise<WorkshopPreviewWorkerViewStateV4> {
    const worker = this.#ensureWorker();
    let loaded: WorkshopPreviewRegistryBytesV1;
    try {
      loaded = workshopPreviewRegistryBytesSchemaV1.parse(
        await this.#registryBytes.loadForWorker(),
      );
    } catch {
      throw new WorkshopPreviewWorkerActionError('REGISTRY_INVALID');
    }
    if (this.#terminated || worker !== this.#worker) {
      throw new WorkshopPreviewSessionTerminatedError();
    }
    const state = await this.#dispatch({
      kind: 'bootstrap-registry',
      descriptorBytes: Uint8Array.from(loaded.descriptorBytes),
      indexBytes: Uint8Array.from(loaded.indexBytes),
    });
    if (this.#terminated || worker !== this.#worker) {
      throw new WorkshopPreviewSessionTerminatedError();
    }
    this.#registrySnapshotSource = loaded.source;
    this.#notify();
    return state;
  }

  #ensureWorker(): WorkshopPreviewWorkerLike {
    if (this.#terminated) throw new WorkshopPreviewSessionTerminatedError();
    if (this.#worker) return this.#worker;
    const worker = this.#workerFactory();
    worker.addEventListener('message', this.#onWorkerMessage);
    worker.addEventListener('error', this.#onWorkerError);
    worker.addEventListener('messageerror', this.#onWorkerMessageError);
    this.#worker = worker;
    return worker;
  }

  #dispatch(
    payload: WorkshopPreviewWorkerRequestPayload,
  ): Promise<WorkshopPreviewWorkerViewStateV4> {
    return this.#dispatchInternal(payload, 'state');
  }

  #dispatchForFetchPlan(
    payload: Extract<WorkshopPreviewWorkerRequestPayload, {
      kind: 'prepare-release-documents' | 'prepare-actual-release-documents';
    }>,
  ): Promise<ReleaseDocumentFetchPlan> {
    return this.#dispatchInternal(payload, 'release-document-fetch-plan');
  }

  #dispatchForResolution(
    payload: Extract<WorkshopPreviewWorkerRequestPayload, {
      kind: 'set-package-intent' | 'apply-direct-switch' | 'repair';
    }>,
  ): Promise<WorkshopPreviewWorkerViewStateV4 | ReleaseDocumentFetchPlan> {
    return this.#dispatchInternal(
      payload,
      'state-or-release-document-fetch-plan',
    );
  }

  #dispatchInternal(
    payload: WorkshopPreviewWorkerRequestPayload,
    expected: 'state',
  ): Promise<WorkshopPreviewWorkerViewStateV4>;
  #dispatchInternal(
    payload: WorkshopPreviewWorkerRequestPayload,
    expected: 'release-document-fetch-plan',
  ): Promise<ReleaseDocumentFetchPlan>;
  #dispatchInternal(
    payload: WorkshopPreviewWorkerRequestPayload,
    expected: 'state-or-release-document-fetch-plan',
  ): Promise<WorkshopPreviewWorkerViewStateV4 | ReleaseDocumentFetchPlan>;
  #dispatchInternal(
    payload: WorkshopPreviewWorkerRequestPayload,
    expected: PendingAction['expected'],
  ): Promise<WorkshopPreviewWorkerViewStateV4 | ReleaseDocumentFetchPlan> {
    const worker = this.#ensureWorker();
    this.#rejectAllLocalPreviewDetails(new WorkshopPreviewActionSupersededError());
    this.#rejectAllTavernApplyPlans(new WorkshopPreviewActionSupersededError());
    this.#resourceAbortController?.abort();
    this.#resourceAbortController = null;
    this.#pending?.reject(new WorkshopPreviewActionSupersededError());
    this.#pending = null;
    const sessionRevision = ++this.#sessionRevision;
    const actionId = this.#createActionId();
    this.#latestActionId = actionId;
    const request = encodeWorkshopPreviewWorkerRequest({
      ...payload,
      sessionRevision,
      actionId,
    } as WorkshopPreviewWorkerRequestV4);
    this.#setState(checkingState(this.#state));

    const completion = new Promise<
      WorkshopPreviewWorkerViewStateV4 | ReleaseDocumentFetchPlan
    >(
      (resolve, reject) => {
        this.#pending = expected === 'state'
          ? {
            expected,
            sessionRevision,
            actionId,
            resolve: resolve as PendingStateAction['resolve'],
            reject,
          }
          : expected === 'release-document-fetch-plan'
            ? {
                expected,
                sessionRevision,
                actionId,
                resolve: resolve as PendingFetchPlanAction['resolve'],
                reject,
              }
            : {
              expected,
              sessionRevision,
              actionId,
              resolve: resolve as PendingResolutionAction['resolve'],
              reject,
            };
      },
    );
    worker.postMessage(request, transferableBuffers(request.data));
    return completion;
  }

  #handleWorkerMessage(input: unknown): void {
    if (this.#terminated) return;
    try {
      const tavernResponse =
        workshopTavernApplyWorkerResponseCodec.decode(input).data;
      const pending = this.#pendingTavernApplyPlans.get(
        tavernResponse.requestId,
      );
      if (!pending) return;
      this.#pendingTavernApplyPlans.delete(tavernResponse.requestId);
      if (
        tavernResponse.sessionRevision !== pending.sessionRevision
        || tavernResponse.sessionRevision !== this.#sessionRevision
      ) {
        pending.reject(new WorkshopPreviewActionSupersededError());
      } else if (tavernResponse.type === 'error') {
        pending.reject(new WorkshopTavernApplyPlanError(tavernResponse.code));
      } else {
        pending.resolve(tavernResponse);
      }
      return;
    } catch {
      // Tavern application planning has an independent protocol lineage.
    }

    try {
      const contentResponse = decodeWorkshopConsumerReleaseContentResponse(input);
      const pending = this.#pendingConsumerReleaseContent.get(
        contentResponse.requestId,
      );
      if (!pending) return;
      this.#handleConsumerReleaseContentResponse(contentResponse, pending);
      return;
    } catch {
      // Consumer catalog and preview actions use separate protocol lineages.
    }

    try {
      const detailResponse = decodeWorkshopLocalPreviewDetailResponse(input);
      const pending = this.#pendingLocalPreviewDetails.get(
        detailResponse.requestId,
      );
      if (!pending) return;
      if (detailResponse.sessionRevision !== pending.sessionRevision) {
        const error = new WorkshopPreviewWorkerProtocolError();
        this.#finishLocalPreviewDetail(detailResponse.requestId, pending, error);
        this.#endFromWorkerFailure(error);
        return;
      }
      if (detailResponse.status === 'stale') {
        this.#finishLocalPreviewDetail(
          detailResponse.requestId,
          pending,
          new WorkshopPreviewActionSupersededError(),
        );
        return;
      }
      if (detailResponse.status === 'error') {
        this.#finishLocalPreviewDetail(
          detailResponse.requestId,
          pending,
          new WorkshopLocalPreviewDetailError(detailResponse.code),
        );
        return;
      }
      if (!localPreviewDetailMatchesExpectation(
        pending.expected,
        detailResponse.result,
      )) {
        const error = new WorkshopPreviewWorkerProtocolError();
        this.#finishLocalPreviewDetail(detailResponse.requestId, pending, error);
        this.#endFromWorkerFailure(error);
        return;
      }
      this.#pendingLocalPreviewDetails.delete(detailResponse.requestId);
      pending.detachExternalAbort();
      pending.resolve(freezeTree(detailResponse.result));
      return;
    } catch {
      // Registry and preview actions use separate protocol lineages.
    }

    try {
      const consumerResponse = decodeWorkshopConsumerRegistryResponse(input);
      const pending = this.#pendingConsumerRegistryQueries.get(
        consumerResponse.requestId,
      );
      if (!pending) return;
      this.#pendingConsumerRegistryQueries.delete(consumerResponse.requestId);
      if (consumerResponse.status === 'error') {
        pending.reject(new WorkshopConsumerRegistryQueryError(
          consumerResponse.code,
        ));
      } else {
        if (!consumerRegistryResultMatchesQuery(
          pending.query,
          consumerResponse.result,
        )) {
          const error = new WorkshopPreviewWorkerProtocolError();
          pending.reject(error);
          this.#endFromWorkerFailure(error);
          return;
        }
        pending.resolve(freezeTree(consumerResponse.result));
      }
      return;
    } catch {
      // Preview actions use a separate protocol lineage on the same Worker.
    }

    let response;
    try {
      response = decodeWorkshopPreviewWorkerResponse(input);
    } catch {
      const error = new WorkshopPreviewWorkerProtocolError();
      this.#pending?.reject(error);
      this.#pending = null;
      this.#endFromWorkerFailure(error);
      return;
    }

    if (response.kind === 'snapshot-expired') {
      if (
        response.sessionRevision !== this.#sessionRevision
        || response.actionId !== this.#latestActionId
      ) {
        return;
      }
      this.#resourceAbortController?.abort();
      this.#resourceAbortController = null;
      this.#setState(freezeTree(response.state));
      this.#pending?.reject(new WorkshopPreviewWorkerActionError('READ_ONLY'));
      this.#pending = null;
      return;
    }

    const pending = this.#pending;
    if (
      !pending
      || response.sessionRevision !== pending.sessionRevision
      || response.actionId !== pending.actionId
    ) {
      return;
    }

    if (response.kind === 'progress') {
      this.#setState(freezeTree(response.state));
      return;
    }
    if (response.kind === 'release-document-fetch-plan') {
      if (
        pending.expected !== 'release-document-fetch-plan'
        && pending.expected !== 'state-or-release-document-fetch-plan'
      ) {
        this.#endFromWorkerFailure(new WorkshopPreviewWorkerProtocolError());
        return;
      }
      this.#pending = null;
      pending.resolve(response);
      return;
    }
    this.#pending = null;
    if (response.kind === 'stale') {
      pending.reject(new WorkshopPreviewActionSupersededError());
      return;
    }
    if (response.kind === 'error') {
      this.#setState(incompleteState(this.#state, response.code));
      pending.reject(new WorkshopPreviewWorkerActionError(response.code));
      return;
    }

    if (
      pending.expected !== 'state'
      && pending.expected !== 'state-or-release-document-fetch-plan'
    ) {
      const error = new WorkshopPreviewWorkerProtocolError();
      pending.reject(error);
      this.#endFromWorkerFailure(error);
      return;
    }
    const state = freezeTree(response.state);
    this.#setState(state);
    pending.resolve(state);
  }

  #handleConsumerReleaseContentResponse(
    response: WorkshopConsumerReleaseContentResponseV1,
    pending: PendingConsumerReleaseContent,
  ): void {
    if (response.status === 'fetch') {
      if (pending.expected !== 'overview' || pending.fetchStarted) {
        this.#endFromWorkerFailure(new WorkshopPreviewWorkerProtocolError());
        return;
      }
      pending.fetchStarted = true;
      void this.#continueConsumerReleaseContentFetch(
        response.requestId,
        response.continuationId,
        response.resource,
        pending,
      );
      return;
    }
    if (response.status === 'error') {
      const error = new WorkshopConsumerReleaseContentError(response.code);
      if (response.code === 'SNAPSHOT_EXPIRED') {
        this.#rejectAllConsumerReleaseContent(error);
        return;
      }
      this.#finishConsumerReleaseContent(
        response.requestId,
        pending,
        error,
      );
      return;
    }

    let decoded:
      | ConsumerReleaseContentV1
      | WorkshopConsumerReleaseContentViewResultV1;
    try {
      if (pending.expected === 'overview' && response.result.kind === 'overview') {
        decoded = consumerReleaseContentCodec.decode(
          response.result.projection,
        ).data;
      } else if (pending.expected === 'entries' && response.result.kind === 'entries') {
        decoded = {
          kind: 'entries',
          projection: consumerReleaseEntryPageCodec.decode(
            response.result.projection,
          ).data,
        };
      } else if (pending.expected === 'assets' && response.result.kind === 'assets') {
        decoded = {
          kind: 'assets',
          projection: consumerReleaseAssetPageCodec.decode(
            response.result.projection,
          ).data,
        };
      } else if (pending.expected === 'readme' && response.result.kind === 'readme') {
        decoded = {
          kind: 'readme',
          projection: consumerReleaseReadmePageCodec.decode(
            response.result.projection,
          ).data,
        };
      } else if (pending.expected === 'styles' && response.result.kind === 'styles') {
        decoded = {
          kind: 'styles',
          projection: consumerReleaseStylePageCodec.decode(
            response.result.projection,
          ).data,
        };
      } else if (
        pending.expected === 'entry-detail'
        && response.result.kind === 'entry-detail'
      ) {
        decoded = {
          kind: 'entry-detail',
          projection: consumerReleaseEntryDetailPageCodec.decode(
            response.result.projection,
          ).data,
        };
      } else if (
        pending.expected === 'style-detail'
        && response.result.kind === 'style-detail'
      ) {
        decoded = {
          kind: 'style-detail',
          projection: consumerReleaseStyleDetailPageCodec.decode(
            response.result.projection,
          ).data,
        };
      } else {
        throw new WorkshopPreviewWorkerProtocolError();
      }
      const projection = 'projection' in decoded ? decoded.projection : decoded;
      if (
        projection.packageId !== pending.packageId
        || projection.version !== pending.version
        || (pending.view !== null && (
          !('projection' in decoded)
          || !consumerReleaseContentResultMatchesView(pending.view, decoded)
        ))
      ) {
        throw new WorkshopPreviewWorkerProtocolError();
      }
    } catch {
      const error = new WorkshopPreviewWorkerProtocolError();
      this.#finishConsumerReleaseContent(response.requestId, pending, error);
      this.#endFromWorkerFailure(error);
      return;
    }

    this.#pendingConsumerReleaseContent.delete(response.requestId);
    pending.detachExternalAbort();
    pending.resolve(freezeTree(decoded));
  }

  async #continueConsumerReleaseContentFetch(
    requestId: string,
    continuationId: string,
    resource: WorkshopPreviewReleaseDocumentFetchResourceV1,
    pending: PendingConsumerReleaseContent,
  ): Promise<void> {
    try {
      const documents = await this.#registryResources.fetchReleaseDocuments(
        [resource],
        { signal: pending.controller.signal },
      );
      if (
        this.#pendingConsumerReleaseContent.get(requestId) !== pending
        || pending.controller.signal.aborted
      ) return;
      const document = documents[0];
      if (
        documents.length !== 1
        || !(document instanceof Uint8Array)
        || document.byteLength !== resource.byteLength
      ) {
        throw new WorkshopConsumerReleaseContentError('RELEASE_DOCUMENT_INVALID');
      }
      const request = encodeWorkshopConsumerReleaseContentRequest({
        channel: 'consumer-release-content',
        requestId,
        kind: 'complete',
        continuationId,
        bytes: Uint8Array.from(document),
      });
      if (request.data.kind !== 'complete') {
        throw new WorkshopPreviewWorkerProtocolError();
      }
      if (!this.#worker || this.#terminated) {
        throw new WorkshopPreviewSessionTerminatedError();
      }
      this.#worker.postMessage(request, [request.data.bytes.buffer]);
    } catch (error) {
      if (this.#pendingConsumerReleaseContent.get(requestId) !== pending) return;
      this.#finishConsumerReleaseContent(
        requestId,
        pending,
        error instanceof WorkshopPreviewSessionTerminatedError
          ? error
          : new WorkshopConsumerReleaseContentError('RELEASE_DOCUMENT_INVALID'),
      );
      if (this.#worker && !this.#terminated) {
        try {
          this.#worker.postMessage(encodeWorkshopConsumerReleaseContentRequest({
            channel: 'consumer-release-content',
            requestId,
            kind: 'cancel',
          }));
        } catch {
          // The request is already settled; Worker error handlers own teardown.
        }
      }
    }
  }

  #finishConsumerReleaseContent(
    requestId: string,
    pending: PendingConsumerReleaseContent,
    error: Error,
  ): void {
    if (this.#pendingConsumerReleaseContent.get(requestId) !== pending) return;
    this.#pendingConsumerReleaseContent.delete(requestId);
    pending.controller.abort();
    pending.detachExternalAbort();
    pending.reject(error);
  }

  #rejectAllConsumerReleaseContent(error: Error): void {
    const pendingRequests = [...this.#pendingConsumerReleaseContent.values()];
    this.#pendingConsumerReleaseContent.clear();
    for (const pending of pendingRequests) {
      pending.controller.abort();
      pending.detachExternalAbort();
      pending.reject(error);
    }
  }

  #finishLocalPreviewDetail(
    requestId: string,
    pending: PendingLocalPreviewDetail,
    error: Error,
  ): void {
    if (this.#pendingLocalPreviewDetails.get(requestId) !== pending) return;
    this.#pendingLocalPreviewDetails.delete(requestId);
    pending.detachExternalAbort();
    pending.reject(error);
  }

  #rejectAllLocalPreviewDetails(error: Error): void {
    const pendingRequests = [...this.#pendingLocalPreviewDetails.values()];
    this.#pendingLocalPreviewDetails.clear();
    for (const pending of pendingRequests) {
      pending.detachExternalAbort();
      pending.reject(error);
    }
  }

  #canContinueWithGenericPreview(error: unknown): boolean {
    return error instanceof WorkshopPreviewWorkerActionError
      && (
        error.workerCode === 'REGISTRY_INVALID'
        || error.workerCode === 'SNAPSHOT_EXPIRED'
      );
  }

  async #prepareImport(): Promise<void> {
    try {
      await this.start();
    } catch (error) {
      if (!this.#canContinueWithGenericPreview(error)) throw error;
    }
  }

  #assertCardImportCurrent(importGeneration: number): void {
    if (this.#terminated) throw new WorkshopPreviewSessionTerminatedError();
    if (this.#cardImportGeneration !== importGeneration) {
      throw new WorkshopPreviewActionSupersededError();
    }
  }

  #supersedePendingCardImports(): number {
    this.#cardImportGeneration += 1;
    return this.#cardImportGeneration;
  }

  #assertCurrentResourceFetch(
    controller: AbortController,
    plan: ReleaseDocumentFetchPlan,
  ): void {
    if (this.#terminated || this.#worker === null) {
      throw new WorkshopPreviewSessionTerminatedError();
    }
    if (this.#state.readOnly) {
      throw new WorkshopPreviewWorkerActionError('READ_ONLY');
    }
    if (
      controller.signal.aborted
      || this.#resourceAbortController !== controller
      || this.#sessionRevision !== plan.sessionRevision
    ) {
      throw new WorkshopPreviewActionSupersededError();
    }
  }

  #assertCurrentFetchPlan(plan: ReleaseDocumentFetchPlan): void {
    if (this.#terminated || this.#worker === null) {
      throw new WorkshopPreviewSessionTerminatedError();
    }
    if (this.#state.readOnly) {
      throw new WorkshopPreviewWorkerActionError('READ_ONLY');
    }
    if (this.#sessionRevision !== plan.sessionRevision) {
      throw new WorkshopPreviewActionSupersededError();
    }
  }

  #ensureLifecycleRegistered(): void {
    if (this.#lifecycleRegistered || this.#lifecycleTarget === null) return;
    this.#lifecycleTarget.addEventListener('pagehide', this.#onPageHide);
    this.#lifecycleRegistered = true;
  }

  #removeLifecycleRegistration(): void {
    if (!this.#lifecycleRegistered || this.#lifecycleTarget === null) return;
    this.#lifecycleTarget.removeEventListener('pagehide', this.#onPageHide);
    this.#lifecycleRegistered = false;
  }

  #endFromWorkerFailure(error: Error): void {
    if (this.#terminated) return;
    this.#pending?.reject(error);
    this.#pending = null;
    this.dispose();
  }

  #rejectAllTavernApplyPlans(error: Error): void {
    for (const pending of this.#pendingTavernApplyPlans.values()) {
      pending.reject(error);
    }
    this.#pendingTavernApplyPlans.clear();
  }

  #setState(state: WorkshopPreviewWorkerViewStateV4): void {
    this.#state = state;
    this.#notify();
  }

  #notify(): void {
    for (const listener of this.#listeners) listener();
  }
}
