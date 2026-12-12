'use client';

import { v4 as uuidV4 } from 'uuid';
import { z } from 'zod';
import type {
  WorkshopTavernRegistrySnapshotTransferV1,
} from '@daoyuan/domain/tavern';

import { deepFreezeLocalPreviewValue } from '@daoyuan/previewer/domain/actual-state';
import { assertLocalJsonInputBytes, readLocalJsonFileBytes } from '@daoyuan/previewer/domain/bounded-json';
import { isLocalSnapshotDecodeError } from '@daoyuan/previewer/domain/errors';
import type {
  LocalPreviewClosureBudgetNameV1,
} from '@daoyuan/previewer/domain/release-document-closure';
import { reportWorkshopClientFailure } from '@daoyuan/workshop-observability/browser-reporter';
import { RegistrySnapshotFreshnessError } from '@daoyuan/domain/registry/snapshot';
import {
  WorkshopRegistrySnapshotUnavailableError,
  type WorkshopRegistrySnapshotFailureReason,
} from '@daoyuan/domain/registry/consumer-failure';
import type {
  TimeoutCanceller,
  TimeoutScheduler,
} from '@daoyuan/workshop-client/browser/timers';
import { createLifetime, type Lifetime, type TimerSlot } from '@daoyuan/effect-kit/lifetime';
import { liveRunner, type EffectRunner } from '@daoyuan/effect-kit/run';
import { systemTimers } from '@daoyuan/effect-kit/timer-port';
import { runnerOnTimers } from '@daoyuan/effect-kit/timer-runner';

import {
  createEmptyWorkshopPreviewWorkerProjection,
  decodeWorkshopPreviewWorkerResponse,
  encodeWorkshopPreviewWorkerRequest,
  mapWorkshopPreviewWorkerErrorCodeToFailure,
  mapLocalSnapshotDecodeErrorToWorkerFailure,
  workshopPreviewWorkerViewStateSchema,
  type WorkshopPreviewWorkerErrorCode,
  type WorkshopPreviewWorkerFailure,
  type WorkshopPreviewWorkerRequest,
  type WorkshopPreviewWorkerResponse,
  type WorkshopPreviewWorkerViewState,
  readWorkshopWorkerErrorEvent,
  restoreWorkshopWorkerException,
  type WorkshopWorkerException,
} from '@daoyuan/previewer/worker/protocol';
import {
  decodeWorkshopLocalPreviewDetailResponse,
  encodeWorkshopLocalPreviewDetailRequest,
  isWorkshopLocalPreviewDetailMessage,
  type WorkshopLocalPreviewDetailRequest,
  type WorkshopLocalPreviewDetailResponse,
} from '@daoyuan/previewer/worker/detail-protocol';
import {
  decodeWorkshopTavernApplyWorkerResponse,
  encodeWorkshopTavernApplyWorkerRequest,
  isWorkshopTavernApplyWorkerMessage,
  type WorkshopTavernApplyPlanWorkerResponse,
} from '@daoyuan/previewer/worker/tavern-apply-protocol';
import {
  WorkshopLocalPreviewDetailCancelledError,
  WorkshopLocalPreviewDetailError,
  WorkshopPreviewActionSupersededError,
  WorkshopPreviewBootstrapError,
  WorkshopPreviewSessionTerminatedError,
  WorkshopPreviewWorkerActionError,
  WorkshopPreviewImportError,
  WorkshopPreviewWorkerProtocolError,
  WorkshopPreviewWorkerRuntimeError,
  WorkshopTavernApplyPlanError,
  type WorkshopPreviewActionWorkload,
} from './errors';

const workshopPreviewRegistrySnapshotSourceSchemaV1 = z.enum([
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

type WorkshopPreviewRegistryBytesV1 = Readonly<z.infer<
  typeof workshopPreviewRegistryBytesSchemaV1
>>;

export type WorkshopTavernApplyPlanDraftV1 = Readonly<{
  workerResponse: WorkshopTavernApplyPlanWorkerResponse;
  registrySnapshot: WorkshopTavernRegistrySnapshotTransferV1;
}>;

/** Public Registry transport only. Implementations must never accept local state. */
export type WorkshopPreviewRegistryBytesPort = Readonly<{
  loadForWorker(): Promise<WorkshopPreviewRegistryBytesV1>;
}>;

type ReleaseDocumentFetchPlan = Extract<WorkshopPreviewWorkerResponse, {
  kind: 'release-document-fetch-plan';
}>;

export type WorkshopPreviewReleaseDocumentFetchResourceV1 =
  ReleaseDocumentFetchPlan['resources'][number];

/**
 * A closure read that the port refused before fetching. A budget violation
 * carries the dimension and the numbers it measured, so the failure can name
 * what is too large instead of inviting another attempt.
 */
export class WorkshopPreviewReleaseDocumentReadError extends Error {
  constructor(
    readonly profileViolation?: Readonly<{
      budget: LocalPreviewClosureBudgetNameV1;
      actual: number;
      limit: number;
    }>,
    options?: ErrorOptions,
    readonly workload?: Readonly<{
      documentCount: number;
      totalBytes: number;
      completedDocumentCount: number;
      completedBytes: number;
      concurrency: number;
    }>,
  ) {
    super('Workshop preview ReleaseDocument could not be read safely', options);
    this.name = 'WorkshopPreviewReleaseDocumentReadError';
  }
}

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

type WorkshopPreviewSessionOptions = Readonly<{
  workerFactory: () => WorkshopPreviewWorkerLike;
  registryBytes: WorkshopPreviewRegistryBytesPort;
  registryResources: WorkshopPreviewRegistryResourceBytesPort;
  lifecycleTarget?: WorkshopPreviewLifecycleTarget | null;
  createActionId?: () => string;
  /** Runs the session's deadlines; tests pass a runner with a virtual clock. */
  runner?: EffectRunner;
  /**
   * @deprecated Pass a `runner` instead. Without a `runner` it still
   * schedules the session's deadlines, cancelled with `cancelTimeout` or the
   * platform's own.
   */
  scheduleTimeout?: TimeoutScheduler;
  /** @deprecated See `scheduleTimeout`; alone, it cancels platform timers. */
  cancelTimeout?: TimeoutCanceller;
}>;

/**
 * A caller that still passes the deprecated timers keeps them as the runner's
 * clock; either one alone is paired with the platform's other half, as before.
 */
function legacyTimerRunner(options: WorkshopPreviewSessionOptions): EffectRunner | undefined {
  const { scheduleTimeout, cancelTimeout } = options;
  if (!scheduleTimeout && !cancelTimeout) return undefined;
  return runnerOnTimers({
    now: () => performance.now(),
    setTimeout: (callback, delayMs) => (scheduleTimeout ?? systemTimers.setTimeout)(callback, delayMs),
    clearTimeout: (handle) => {
      if (cancelTimeout) cancelTimeout(handle as ReturnType<typeof setTimeout>);
      else systemTimers.clearTimeout(handle);
    },
  });
}

const RELEASE_DOCUMENT_BATCH_DEADLINE_MS = 90_000;

class WorkshopPreviewReleaseDocumentDeadlineError extends Error {
  constructor(options?: ErrorOptions) {
    super('Workshop preview ReleaseDocument batch exceeded its deadline', options);
    this.name = 'WorkshopPreviewReleaseDocumentDeadlineError';
  }
}

function registryFailureReasonFromError(
  error: unknown,
): WorkshopRegistrySnapshotFailureReason {
  if (error instanceof WorkshopRegistrySnapshotUnavailableError) {
    return error.reason;
  }
  if (error instanceof RegistrySnapshotFreshnessError) {
    return error.code === 'REGISTRY_SNAPSHOT_EXPIRED'
      ? 'DESCRIPTOR_EXPIRED'
      : 'DESCRIPTOR_NOT_YET_VALID';
  }
  return 'UNKNOWN';
}

function registryFailureReasonFromWorkerFailure(
  failure: WorkshopPreviewWorkerFailure | null,
): WorkshopRegistrySnapshotFailureReason | null {
  if (failure?.category === 'registry') return 'UNKNOWN';
  if (failure?.code === 'SNAPSHOT_EXPIRED') return 'DESCRIPTOR_EXPIRED';
  return null;
}

export type WorkshopPreviewCardFile = Readonly<{
  size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}>;

type WorkshopLocalPreviewDetailRequestOptions = Readonly<{
  signal?: AbortSignal;
}>;

type PendingStateAction = Readonly<{
  expected: 'state';
  sessionRevision: number;
  actionId: string;
  resolve(state: WorkshopPreviewWorkerViewState): void;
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
  resolve(state: WorkshopPreviewWorkerViewState | ReleaseDocumentFetchPlan): void;
  reject(error: Error): void;
}>;

type PendingAction = (
  | PendingStateAction
  | PendingFetchPlanAction
  | PendingResolutionAction
) & Readonly<{ workload: WorkshopPreviewActionWorkload }>;

type WorkshopLocalPreviewDetailSuccessV1 = Extract<
  WorkshopLocalPreviewDetailResponse,
  { status: 'success' }
>['result'];

type WorkshopLocalPreviewNodeDetailV1 = Extract<
  WorkshopLocalPreviewDetailSuccessV1,
  { kind: 'node' }
>['node'];

type WorkshopLocalPreviewEntryContentDetailV1 = Extract<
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
  resolve(result: WorkshopTavernApplyPlanWorkerResponse): void;
  reject(error: Error): void;
}>;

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
  WorkshopPreviewWorkerRequest extends infer Request
    ? Request extends WorkshopPreviewWorkerRequest
      ? Omit<Request, 'sessionRevision' | 'actionId'>
      : never
    : never;

function freezeTree<Value>(value: Value): Value {
  return deepFreezeLocalPreviewValue(value) as Value;
}

function createEmptyState(): WorkshopPreviewWorkerViewState {
  return freezeTree(workshopPreviewWorkerViewStateSchema.parse({
    analysis: {
      status: 'no-verdict',
      verdict: null,
      reason: 'initializing',
    },
    readOnly: false,
    card: null,
    baseline: 0,
    undoDepth: 0,
    packageIntentDirection: null,
    projection: createEmptyWorkshopPreviewWorkerProjection(),
  }));
}

function createEndedState(): WorkshopPreviewWorkerViewState {
  return freezeTree(workshopPreviewWorkerViewStateSchema.parse({
    analysis: {
      status: 'no-verdict',
      verdict: null,
      reason: 'ended-reload-required',
    },
    readOnly: true,
    card: null,
    baseline: 0,
    undoDepth: 0,
    packageIntentDirection: null,
    projection: createEmptyWorkshopPreviewWorkerProjection('snapshot-expired'),
  }));
}

// checkingState and incompleteState reuse `current` without reparsing because it is session
// state this process already validated and froze. Never apply them to Worker, Registry, Tavern
// or persisted input, which must pass its schema and freezeTree first.
function checkingState(
  current: WorkshopPreviewWorkerViewState,
): WorkshopPreviewWorkerViewState {
  return Object.freeze({
    ...current,
    analysis: Object.freeze({
      ...current.analysis,
      status: 'checking',
      verdict: null,
      reason: 'checking',
    }),
    packageIntentDirection: null,
  } satisfies WorkshopPreviewWorkerViewState);
}

function shouldReconcileAfterImport(
  state: WorkshopPreviewWorkerViewState,
): boolean {
  if (state.card?.status === 'unsupported-card') return false;
  return (
    state.projection.capabilities.repair
    && state.projection.graph.verdict.status === 'verdict'
  )
    || state.projection.packages.some(({ intent }) => intent !== null)
    || state.projection.graph.verdict.diagnosticCodes.includes(
      'CARD_COMPONENT_SELECTION_RESET',
    );
}

function cardReadFailure(
  error: unknown,
  operation: 'read card file' | 'read card bytes',
): unknown {
  if (!isLocalSnapshotDecodeError(error)) return error;
  const failure = new WorkshopPreviewWorkerActionError(
    mapLocalSnapshotDecodeErrorToWorkerFailure(error),
    { cause: error },
  );
  failure.failureId = reportWorkshopClientFailure(failure, {
    subsystem: 'session',
    operation: operation === 'read card file' ? 'read_card_file' : 'read_card_bytes',
  });
  return failure;
}

/** The Worker's exception chain, rebuilt in this realm as the error's cause. */
function workerExceptionCause(
  exception: WorkshopWorkerException | undefined,
): ErrorOptions {
  return exception === undefined ? {} : { cause: restoreWorkshopWorkerException(exception) };
}

function incompleteState(
  current: WorkshopPreviewWorkerViewState,
  failure: WorkshopPreviewWorkerFailure,
): WorkshopPreviewWorkerViewState {
  const expired = failure.category === 'lifecycle';
  return Object.freeze({
    ...current,
    analysis: Object.freeze({
      status: 'no-verdict',
      verdict: null,
      reason: expired ? 'snapshot-expired' : 'check-incomplete',
    }),
    readOnly: expired || current.readOnly,
    packageIntentDirection: null,
  } satisfies WorkshopPreviewWorkerViewState);
}

function workerFailureFromErrorCode(
  code: WorkshopPreviewWorkerErrorCode,
): WorkshopPreviewWorkerFailure {
  return mapWorkshopPreviewWorkerErrorCodeToFailure(code);
}

function workerRequestBytes(
  request: WorkshopPreviewWorkerRequest,
): readonly Uint8Array[] {
  const bytes: Uint8Array[] = [];
  if (request.kind === 'bootstrap-registry') {
    bytes.push(request.descriptorBytes, request.indexBytes);
  } else if (request.kind === 'import-card') {
    bytes.push(request.cardBytes);
  } else if (request.kind === 'import-tavern-snapshot') {
    bytes.push(request.snapshotBytes);
  } else if (
    request.kind === 'complete-release-documents'
    || request.kind === 'complete-actual-release-documents'
  ) {
    bytes.push(...request.documents.map((document) => document.bytes));
  }
  return bytes;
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
  /** Closed by `dispose`, which interrupts every wait the session started. */
  readonly #lifetime: Lifetime;
  /** The deadline of the current ReleaseDocument batch, armed for its owner below. */
  readonly #resourceDeadline: TimerSlot;
  #resourceDeadlineOwner: AbortController | null = null;
  readonly #listeners = new Set<() => void>();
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
  #registrySnapshot: WorkshopTavernRegistrySnapshotTransferV1 | null = null;
  #pending: PendingAction | null = null;
  #sessionRevision = 0;
  #latestActionId: string | null = null;
  #startPromise: Promise<WorkshopPreviewWorkerViewState> | null = null;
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

  readonly #onWorkerError = (event: Event): void => {
    const { stage, cause } = readWorkshopWorkerErrorEvent(event);
    this.#endFromWorkerFailure(new WorkshopPreviewWorkerRuntimeError(
      stage,
      cause === undefined ? undefined : { cause },
      this.#pending?.workload,
    ));
  };

  readonly #onWorkerMessageError = (_event: MessageEvent<unknown>): void => {
    this.#endFromWorkerFailure(new WorkshopPreviewWorkerRuntimeError(
      'worker-communication',
      undefined,
      this.#pending?.workload,
    ));
  };

  constructor(options: WorkshopPreviewSessionOptions) {
    this.#workerFactory = options.workerFactory;
    this.#registryBytes = options.registryBytes;
    this.#registryResources = options.registryResources;
    this.#lifecycleTarget = options.lifecycleTarget === undefined
      ? defaultLifecycleTarget()
      : options.lifecycleTarget;
    this.#createActionId = options.createActionId ?? uuidV4;
    this.#lifetime = createLifetime(options.runner ?? legacyTimerRunner(options) ?? liveRunner);
    this.#resourceDeadline = this.#lifetime.slot();
  }

  getSnapshot = (): WorkshopPreviewWorkerViewState => this.#state;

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

  start(): Promise<WorkshopPreviewWorkerViewState> {
    if (this.#terminated) {
      return Promise.reject(new WorkshopPreviewSessionTerminatedError());
    }
    this.#ensureLifecycleRegistered();
    if (this.#startPromise) return this.#startPromise;
    const startPromise = this.#startInternal();
    this.#startPromise = startPromise;
    void startPromise.catch(() => {
      if (this.#startPromise === startPromise) {
        this.#startPromise = null;
      }
    });
    return startPromise;
  }

  async importCardFile(
    file: WorkshopPreviewCardFile,
  ): Promise<WorkshopPreviewWorkerViewState> {
    const importGeneration = this.#supersedePendingCardImports();
    this.#ensureLifecycleRegistered();
    let bytes: Uint8Array;
    try {
      bytes = await readLocalJsonFileBytes(file);
    } catch (error) {
      this.#assertCardImportCurrent(importGeneration);
      throw cardReadFailure(error, 'read card file');
    }
    this.#assertCardImportCurrent(importGeneration);
    return this.#importCard(importGeneration, bytes);
  }

  async importCardBytes(
    cardBytes: Uint8Array,
  ): Promise<WorkshopPreviewWorkerViewState> {
    const importGeneration = this.#supersedePendingCardImports();
    try {
      assertLocalJsonInputBytes(cardBytes);
    } catch (error) {
      throw cardReadFailure(error, 'read card bytes');
    }
    return this.#importCard(importGeneration, Uint8Array.from(cardBytes));
  }

  async importTavernSnapshot(
    snapshot: Readonly<{ snapshotId: string; snapshotBytes: Uint8Array }>,
  ): Promise<WorkshopPreviewWorkerViewState> {
    const importGeneration = this.#supersedePendingCardImports();
    let stage: WorkshopPreviewImportError['stage'] = 'snapshot-import';
    try {
      await this.#prepareImport();
      this.#assertCardImportCurrent(importGeneration);
      const state = await this.#dispatch({
        kind: 'import-tavern-snapshot',
        snapshotId: snapshot.snapshotId,
        snapshotBytes: snapshot.snapshotBytes,
      });
      return await this.#reconcileImport(importGeneration, state, (next) => {
        stage = next;
      });
    } catch (cause) {
      throw new WorkshopPreviewImportError(stage, cause);
    }
  }

  async #importCard(
    importGeneration: number,
    cardBytes: Uint8Array,
  ): Promise<WorkshopPreviewWorkerViewState> {
    await this.#prepareImport();
    this.#assertCardImportCurrent(importGeneration);
    const state = await this.#dispatch({ kind: 'import-card', cardBytes });
    return this.#reconcileImport(importGeneration, state);
  }

  /**
   * After a Registry-backed import, hydrates the captured releases and runs
   * the automatic check when the imported state needs one.
   */
  async #reconcileImport(
    importGeneration: number,
    imported: WorkshopPreviewWorkerViewState,
    enterStage: (
      stage: 'release-document-load' | 'automatic-check',
    ) => void = () => {},
  ): Promise<WorkshopPreviewWorkerViewState> {
    if (this.#registrySnapshotSource === null) return imported;
    enterStage('release-document-load');
    const hydrated = await this.#hydrateActualReleaseDocuments();
    this.#assertCardImportCurrent(importGeneration);
    if (!shouldReconcileAfterImport(hydrated)) return hydrated;
    enterStage('automatic-check');
    return this.#resolveProposal({ kind: 'repair' });
  }

  async setPackageIntent(
    packageId: string,
    intent:
      | Readonly<{ operation: 'add-unlocked' }>
      | Readonly<{ operation: 'pin'; version: string }>
      | Readonly<{ operation: 'remove' | 'clear' }>,
  ): Promise<WorkshopPreviewWorkerViewState> {
    this.#supersedePendingCardImports();
    await this.start();
    return this.#resolveProposal({
      kind: 'set-package-intent',
      packageId,
      intent,
    });
  }

  async setPackageIntents(
    intents: Extract<WorkshopPreviewWorkerRequestPayload, {
      kind: 'set-package-intents';
    }>['intents'],
  ): Promise<WorkshopPreviewWorkerViewState> {
    this.#supersedePendingCardImports();
    await this.start();
    return this.#resolveProposal({ kind: 'set-package-intents', intents });
  }

  async selectComponent(
    componentId: string,
  ): Promise<WorkshopPreviewWorkerViewState> {
    this.#supersedePendingCardImports();
    await this.start();
    return this.#resolveProposal({ kind: 'select-component', componentId });
  }

  async undo(): Promise<WorkshopPreviewWorkerViewState> {
    this.#supersedePendingCardImports();
    await this.start();
    return this.#dispatch({ kind: 'undo' });
  }

  async resetChanges(): Promise<WorkshopPreviewWorkerViewState> {
    this.#supersedePendingCardImports();
    await this.start();
    return this.#dispatch({ kind: 'reset-changes' });
  }

  async applyDirectSwitch(
    action: Extract<WorkshopPreviewWorkerRequest, {
      kind: 'apply-direct-switch';
    }>['action'],
  ): Promise<WorkshopPreviewWorkerViewState> {
    this.#supersedePendingCardImports();
    await this.start();
    return this.#resolveProposal({ kind: 'apply-direct-switch', action });
  }

  async repair(): Promise<WorkshopPreviewWorkerViewState> {
    this.#supersedePendingCardImports();
    await this.start();
    return this.#resolveProposal({ kind: 'repair' });
  }

  async applyPackageContent(
    packageId: string,
    version: string,
    operation: Extract<WorkshopPreviewWorkerRequest, {
      kind: 'apply-package-content';
    }>['operation'],
  ): Promise<WorkshopPreviewWorkerViewState> {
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
  ): Promise<WorkshopTavernApplyPlanDraftV1> {
    await this.start();
    if (this.#terminated || this.#worker === null) {
      throw new WorkshopPreviewSessionTerminatedError();
    }
    if (this.#state.readOnly) {
      throw new WorkshopPreviewWorkerActionError(
        workerFailureFromErrorCode('READ_ONLY'),
      );
    }
    if (this.#pendingTavernApplyPlans.size >= 4) {
      throw new WorkshopPreviewWorkerProtocolError();
    }
    const requestId = this.#createAuxiliaryRequestId();
    const sessionRevision = this.#sessionRevision;
    const completion = new Promise<WorkshopTavernApplyPlanWorkerResponse>(
      (resolve, reject) => {
        this.#pendingTavernApplyPlans.set(requestId, {
          sessionRevision,
          resolve,
          reject,
        });
      },
    );
    try {
      this.#worker.postMessage(encodeWorkshopTavernApplyWorkerRequest({
        source: 'daoyuan-workshop-tavern-apply-worker',
        type: 'create-apply-plan',
        requestId,
        snapshotId,
        sessionRevision,
      }));
    } catch (error) {
      const pending = this.#pendingTavernApplyPlans.get(requestId);
      this.#pendingTavernApplyPlans.delete(requestId);
      pending?.reject(new WorkshopPreviewWorkerProtocolError({ cause: error }));
    }
    const workerResponse = await completion;
    const registrySnapshot = this.#registrySnapshot;
    if (this.#terminated) throw new WorkshopPreviewSessionTerminatedError();
    if (registrySnapshot === null) throw new WorkshopPreviewWorkerProtocolError();
    return Object.freeze({
      workerResponse,
      registrySnapshot: Object.freeze({
        descriptorBytes: Uint8Array.from(registrySnapshot.descriptorBytes),
        indexBytes: Uint8Array.from(registrySnapshot.indexBytes),
      }),
    });
  }

  async loadLocalPreviewNodeDetail(
    input: Readonly<{
      nodeKind: 'component' | 'package';
      ownerId: string;
    }>,
    options: WorkshopLocalPreviewDetailRequestOptions = {},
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
    options: WorkshopLocalPreviewDetailRequestOptions = {},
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
    WorkshopPreviewWorkerViewState
  > {
    return this.#hydrateReleaseDocumentLane(
      { kind: 'prepare-actual-release-documents' },
      'actual',
    );
  }

  async #resolveProposal(
    payload: Extract<WorkshopPreviewWorkerRequestPayload, {
      kind:
        | 'set-package-intent'
        | 'set-package-intents'
        | 'select-component'
        | 'apply-direct-switch'
        | 'repair';
    }>,
  ): Promise<WorkshopPreviewWorkerViewState> {
    const outcome = await this.#dispatchForResolution(payload);
    if ('kind' in outcome) {
      return this.#hydrateReleaseDocumentPlan(outcome, 'proposal');
    }
    return outcome;
  }

  async #hydrateReleaseDocumentLane(
    prepare: Extract<WorkshopPreviewWorkerRequestPayload, {
      kind: 'prepare-actual-release-documents';
    }>,
    lane: 'actual' | 'proposal',
  ): Promise<WorkshopPreviewWorkerViewState> {
    const plan = await this.#dispatchForFetchPlan(prepare);
    return this.#hydrateReleaseDocumentPlan(plan, lane);
  }

  async #hydrateReleaseDocumentPlan(
    plan: ReleaseDocumentFetchPlan,
    lane: 'actual' | 'proposal',
  ): Promise<WorkshopPreviewWorkerViewState> {
    this.#assertCurrentFetchPlan(plan);
    const controller = new AbortController();
    this.#resourceAbortController?.abort();
    this.#resourceAbortController = controller;
    // Arming replaces the deadline of a batch this one superseded.
    this.#resourceDeadlineOwner = controller;
    this.#resourceDeadline.arm(RELEASE_DOCUMENT_BATCH_DEADLINE_MS, () => {
      controller.abort(new WorkshopPreviewReleaseDocumentDeadlineError());
    });
    let fetched: readonly Uint8Array[];
    try {
      try {
        fetched = await this.#registryResources.fetchReleaseDocuments(
          plan.resources,
          { signal: controller.signal },
        );
      } catch (cause) {
        if (
          controller.signal.reason
          instanceof WorkshopPreviewReleaseDocumentDeadlineError
        ) {
          this.#assertCurrentResourceFetchOwner(controller, plan);
        } else {
          this.#assertCurrentResourceFetch(controller, plan);
          controller.abort();
        }
        this.#resourceAbortController = null;
        // A limit the port measured is a client profile stop rather than an
        // unreadable document, so it takes the class a measured limit always
        // takes: the dimension and its numbers then reach the one failure copy
        // that names what is too large instead of asking for a retry that
        // cannot succeed.
        const profileViolation = cause instanceof WorkshopPreviewReleaseDocumentReadError
          ? cause.profileViolation
          : undefined;
        const failure = workerFailureFromErrorCode(
          profileViolation === undefined
            ? 'RELEASE_DOCUMENT_CLOSURE_INVALID'
            : 'CLIENT_PROFILE_LIMIT_EXCEEDED',
        );
        this.#setState(incompleteState(this.#state, failure));
        throw new WorkshopPreviewWorkerActionError(
          {
            ...failure,
            diagnostic: {
              stage: 'release-document-load',
              code: 'RELEASE_DOCUMENT_LOAD_FAILED',
              ...(profileViolation === undefined ? {} : { profileViolation }),
            },
          },
          { cause },
        );
      }
    } finally {
      if (this.#resourceDeadlineOwner === controller) {
        this.#resourceDeadline.clear();
        this.#resourceDeadlineOwner = null;
      }
    }
    if (
      controller.signal.reason
      instanceof WorkshopPreviewReleaseDocumentDeadlineError
    ) {
      this.#assertCurrentResourceFetchOwner(controller, plan);
      this.#resourceAbortController = null;
      this.#setState(incompleteState(
        this.#state,
        workerFailureFromErrorCode('RELEASE_DOCUMENT_CLOSURE_INVALID'),
      ));
      throw new WorkshopPreviewWorkerActionError({
        ...workerFailureFromErrorCode('RELEASE_DOCUMENT_CLOSURE_INVALID'),
        diagnostic: { stage: 'release-document-load', code: 'RELEASE_DOCUMENT_LOAD_FAILED' },
      });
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
        workerFailureFromErrorCode('RELEASE_DOCUMENT_CLOSURE_INVALID'),
      ));
      throw new WorkshopPreviewWorkerActionError({
        ...workerFailureFromErrorCode('RELEASE_DOCUMENT_CLOSURE_INVALID'),
        diagnostic: { stage: 'release-document-load', code: 'RELEASE_DOCUMENT_LOAD_FAILED' },
      });
    }
    const documents = fetchedValue.map((bytes) => ({ bytes }));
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

  #dispatchLocalPreviewDetail(
    expected: LocalPreviewDetailExpectation,
    options: WorkshopLocalPreviewDetailRequestOptions,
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
    } as WorkshopLocalPreviewDetailRequest);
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
    } catch (error) {
      const pending = this.#pendingLocalPreviewDetails.get(requestId);
      if (pending) {
        this.#finishLocalPreviewDetail(
          requestId,
          pending,
          new WorkshopPreviewWorkerProtocolError({ cause: error }),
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
    this.#lifetime.close();
    this.#pending?.reject(new WorkshopPreviewSessionTerminatedError());
    this.#pending = null;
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
    this.#registrySnapshot = null;
    this.#latestActionId = null;
    this.#state = createEndedState();
    this.#notify();
  }

  #createAuxiliaryRequestId(): string {
    let requestId = this.#createActionId();
    let attempts = 1;
    while (
      this.#pendingLocalPreviewDetails.has(requestId)
      || this.#pendingTavernApplyPlans.has(requestId)
    ) {
      if (attempts >= 8) throw new WorkshopPreviewWorkerProtocolError();
      requestId = this.#createActionId();
      attempts += 1;
    }
    return requestId;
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

  async #startInternal(): Promise<WorkshopPreviewWorkerViewState> {
    this.#ensureWorker();
    let loaded: WorkshopPreviewRegistryBytesV1;
    try {
      loaded = workshopPreviewRegistryBytesSchemaV1.parse(
        await this.#registryBytes.loadForWorker(),
      );
    } catch (error) {
      if (
        this.#terminated
        || (error instanceof WorkshopRegistrySnapshotUnavailableError
          && error.reason === 'SNAPSHOT_ABORTED')
      ) {
        throw new WorkshopPreviewSessionTerminatedError({ cause: error });
      }
      throw new WorkshopPreviewBootstrapError(
        'registry-load',
        {
          cause: error,
          workerFailure: error instanceof RegistrySnapshotFreshnessError
            && error.code === 'REGISTRY_SNAPSHOT_EXPIRED'
            ? workerFailureFromErrorCode('SNAPSHOT_EXPIRED')
            : workerFailureFromErrorCode('REGISTRY_INVALID'),
          registryFailureReason: registryFailureReasonFromError(error),
          ...(error instanceof WorkshopRegistrySnapshotUnavailableError ? {
            failureId: error.failureId,
            reportedByServer: error.reportedByServer,
          } : {}),
        },
      );
    }
    if (this.#terminated) {
      throw new WorkshopPreviewSessionTerminatedError();
    }
    const registrySnapshot = Object.freeze({
      descriptorBytes: Uint8Array.from(loaded.descriptorBytes),
      indexBytes: Uint8Array.from(loaded.indexBytes),
    });
    let state: WorkshopPreviewWorkerViewState;
    try {
      state = await this.#dispatch({
        kind: 'bootstrap-registry',
        descriptorBytes: Uint8Array.from(registrySnapshot.descriptorBytes),
        indexBytes: Uint8Array.from(registrySnapshot.indexBytes),
      });
    } catch (error) {
      if (
        error instanceof WorkshopPreviewActionSupersededError
        || error instanceof WorkshopPreviewSessionTerminatedError
      ) {
        throw error;
      }
      if (error instanceof WorkshopPreviewWorkerRuntimeError) {
        throw new WorkshopPreviewBootstrapError(error.stage, { cause: error });
      }
      if (error instanceof WorkshopPreviewWorkerProtocolError) {
        throw new WorkshopPreviewBootstrapError('worker-communication', {
          cause: error,
        });
      }
      const workerFailure = error instanceof WorkshopPreviewWorkerActionError
        ? error.failure
        : null;
      throw new WorkshopPreviewBootstrapError('worker-bootstrap', {
        cause: error,
        workerFailure,
        registryFailureReason: registryFailureReasonFromWorkerFailure(
          workerFailure,
        ),
      });
    }
    if (this.#terminated) {
      throw new WorkshopPreviewSessionTerminatedError();
    }
    this.#registrySnapshot = registrySnapshot;
    this.#registrySnapshotSource = loaded.source;
    this.#notify();
    return state;
  }

  #ensureWorker(): WorkshopPreviewWorkerLike {
    if (this.#terminated) throw new WorkshopPreviewSessionTerminatedError();
    if (this.#worker) return this.#worker;
    let worker: WorkshopPreviewWorkerLike;
    try {
      worker = this.#workerFactory();
    } catch (error) {
      throw new WorkshopPreviewBootstrapError('worker-construction', {
        cause: error,
      });
    }
    worker.addEventListener('message', this.#onWorkerMessage);
    worker.addEventListener('error', this.#onWorkerError);
    worker.addEventListener('messageerror', this.#onWorkerMessageError);
    this.#worker = worker;
    return worker;
  }

  #dispatch(
    payload: WorkshopPreviewWorkerRequestPayload,
  ): Promise<WorkshopPreviewWorkerViewState> {
    return this.#dispatchInternal(payload, 'state');
  }

  #dispatchForFetchPlan(
    payload: Extract<WorkshopPreviewWorkerRequestPayload, {
      kind: 'prepare-actual-release-documents';
    }>,
  ): Promise<ReleaseDocumentFetchPlan> {
    return this.#dispatchInternal(payload, 'release-document-fetch-plan');
  }

  #dispatchForResolution(
    payload: Extract<WorkshopPreviewWorkerRequestPayload, {
      kind:
        | 'set-package-intent'
        | 'set-package-intents'
        | 'select-component'
        | 'apply-direct-switch'
        | 'repair';
    }>,
  ): Promise<WorkshopPreviewWorkerViewState | ReleaseDocumentFetchPlan> {
    return this.#dispatchInternal(
      payload,
      'state-or-release-document-fetch-plan',
    );
  }

  #dispatchInternal(
    payload: WorkshopPreviewWorkerRequestPayload,
    expected: 'state',
  ): Promise<WorkshopPreviewWorkerViewState>;
  #dispatchInternal(
    payload: WorkshopPreviewWorkerRequestPayload,
    expected: 'release-document-fetch-plan',
  ): Promise<ReleaseDocumentFetchPlan>;
  #dispatchInternal(
    payload: WorkshopPreviewWorkerRequestPayload,
    expected: 'state-or-release-document-fetch-plan',
  ): Promise<WorkshopPreviewWorkerViewState | ReleaseDocumentFetchPlan>;
  #dispatchInternal(
    payload: WorkshopPreviewWorkerRequestPayload,
    expected: PendingAction['expected'],
  ): Promise<WorkshopPreviewWorkerViewState | ReleaseDocumentFetchPlan> {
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
    } as WorkshopPreviewWorkerRequest);
    const bytes = workerRequestBytes(request);
    const pendingContext = {
      sessionRevision,
      actionId,
      workload: {
        requestKind: payload.kind,
        ...(bytes.length > 0
          ? { inputBytes: bytes.reduce((total, input) => total + input.byteLength, 0) }
          : {}),
        ...(payload.kind === 'complete-release-documents'
          || payload.kind === 'complete-actual-release-documents'
          ? { documentCount: payload.documents.length } : {}),
      },
    };
    this.#setState(checkingState(this.#state));

    const completion = new Promise<
      WorkshopPreviewWorkerViewState | ReleaseDocumentFetchPlan
    >(
      (resolve, reject) => {
        this.#pending = expected === 'state'
          ? {
            expected,
            ...pendingContext,
            resolve: resolve as PendingStateAction['resolve'],
            reject,
          }
          : expected === 'release-document-fetch-plan'
            ? {
                expected,
                ...pendingContext,
                resolve: resolve as PendingFetchPlanAction['resolve'],
                reject,
              }
            : {
              expected,
              ...pendingContext,
              resolve: resolve as PendingResolutionAction['resolve'],
              reject,
            };
      },
    );
    worker.postMessage(request, bytes.map(({ buffer }) => buffer)
      .filter((buffer): buffer is ArrayBuffer => buffer instanceof ArrayBuffer));
    return completion;
  }

  #handleWorkerMessage(input: unknown): void {
    if (this.#terminated) return;
    // Tavern application planning and preview details have their own protocol
    // lineages, named by a discriminant each response carries.
    if (isWorkshopTavernApplyWorkerMessage(input)) {
      let tavernResponse;
      try {
        tavernResponse = decodeWorkshopTavernApplyWorkerResponse(input);
      } catch (error) {
        this.#failWorkerProtocol('Tavern apply', error);
        return;
      }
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
        pending.reject(new WorkshopTavernApplyPlanError(
          tavernResponse.code,
          tavernResponse.reason,
          {
            ...workerExceptionCause(tavernResponse.exception),
            failureId: tavernResponse.failureId,
            subject: tavernResponse.subject,
            evidence: tavernResponse.evidence,
            evidenceOmission: tavernResponse.evidenceOmission,
          },
        ));
      } else {
        pending.resolve(tavernResponse);
      }
      return;
    }

    if (isWorkshopLocalPreviewDetailMessage(input)) {
      let detailResponse;
      try {
        detailResponse = decodeWorkshopLocalPreviewDetailResponse(input);
      } catch (error) {
        this.#failWorkerProtocol('selected-detail', error);
        return;
      }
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
        const error = new WorkshopLocalPreviewDetailError(detailResponse.code, {
          ...workerExceptionCause(detailResponse.exception),
          failureId: detailResponse.failureId,
        });
        if (detailResponse.code === 'INTERNAL') {
          // The Worker already recorded this failure; one ID names both records.
          error.failureId = reportWorkshopClientFailure(error, {
            subsystem: 'session',
            operation: 'preview_detail',
            ...(error.failureId === null ? {} : { failureId: error.failureId }),
          });
        }
        this.#finishLocalPreviewDetail(detailResponse.requestId, pending, error);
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
    }

    let response;
    try {
      response = decodeWorkshopPreviewWorkerResponse(input);
    } catch (decodeError) {
      this.#failWorkerProtocol('Preview', decodeError);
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
      this.#pending?.reject(new WorkshopPreviewWorkerActionError(
        workerFailureFromErrorCode('READ_ONLY'),
      ));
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
      this.#setState(incompleteState(this.#state, response.failure));
      const projection = this.#state.projection;
      pending.reject(new WorkshopPreviewWorkerActionError(response.failure, workerExceptionCause(
        response.failure.exception,
      ), {
        ...pending.workload,
        projectionAtFailure: {
          kind: projection.kind,
          graphNodeCount: projection.graph.nodes.length,
          graphEdgeCount: projection.graph.edges.length,
          packageCount: projection.packages.length,
          ...(projection.closure === null ? {} : { closure: projection.closure }),
        },
      }));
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

  #failWorkerProtocol(lineage: string, decodeError: unknown): void {
    const error = new WorkshopPreviewWorkerProtocolError({
      cause: new AggregateError(
        [decodeError],
        `${lineage} response decoding failed`,
      ),
    });
    this.#pending?.reject(error);
    this.#pending = null;
    this.#endFromWorkerFailure(error);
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
    const failure = error instanceof WorkshopPreviewWorkerActionError
      ? error.failure
      : error instanceof WorkshopPreviewBootstrapError
        ? error.workerFailure
        : null;
    return failure?.code === 'REGISTRY_INVALID'
      || failure?.code === 'SNAPSHOT_EXPIRED';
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
    this.#assertCurrentResourceFetchOwner(controller, plan);
    if (controller.signal.aborted) {
      throw new WorkshopPreviewActionSupersededError();
    }
  }

  #assertCurrentResourceFetchOwner(
    controller: AbortController,
    plan: ReleaseDocumentFetchPlan,
  ): void {
    if (this.#terminated || this.#worker === null) {
      throw new WorkshopPreviewSessionTerminatedError();
    }
    if (this.#state.readOnly) {
      throw new WorkshopPreviewWorkerActionError(
        workerFailureFromErrorCode('READ_ONLY'),
      );
    }
    if (
      this.#resourceAbortController !== controller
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
      throw new WorkshopPreviewWorkerActionError(
        workerFailureFromErrorCode('READ_ONLY'),
      );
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
    // A pending main action reports this error through its UI owner; report
    // here only when detail requests are the sole callers left to observe it.
    if (this.#pending === null && this.#pendingLocalPreviewDetails.size > 0) {
      reportWorkshopClientFailure(error, { subsystem: 'session', operation: 'preview_detail' });
    }
    this.#pending?.reject(error);
    this.#pending = null;
    this.#rejectAllLocalPreviewDetails(error);
    this.#rejectAllTavernApplyPlans(error);
    this.dispose();
  }

  #rejectAllTavernApplyPlans(error: Error): void {
    for (const pending of this.#pendingTavernApplyPlans.values()) {
      pending.reject(error);
    }
    this.#pendingTavernApplyPlans.clear();
  }

  #setState(state: WorkshopPreviewWorkerViewState): void {
    this.#state = state;
    this.#notify();
  }

  #notify(): void {
    for (const listener of this.#listeners) listener();
  }
}
