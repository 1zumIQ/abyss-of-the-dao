'use client';

import { v4 as uuidV4 } from 'uuid';
import type {
  WorkshopTavernRegistrySnapshotTransferV1,
} from '@daoyuan/domain/tavern';

import { emptyPreviewState } from '@daoyuan/previewer/view-model/empty-projection';
import type { PackageIntent } from '@daoyuan/previewer/domain/package-intent';
import { readLocalJsonFileBytes } from '@daoyuan/previewer/domain/bounded-json';
import { isLocalSnapshotDecodeError, type ReleaseDocumentLoadFailureReason } from '@daoyuan/previewer/domain/errors';
import type {
  LocalPreviewClosureBudgetNameV1,
} from '@daoyuan/previewer/domain/release-document-closure';
import { reportWorkshopClientFailure } from '@daoyuan/workshop-observability/browser-reporter';
import { RegistrySnapshotFreshnessError } from '@daoyuan/domain/registry/snapshot';
import {
  WorkshopRegistrySnapshotUnavailableError,
  type WorkshopRegistrySnapshotFailureReason,
} from '@daoyuan/domain/registry/consumer-failure';
import { failWithRecordedDefects } from '@daoyuan/effect-kit/failure';
import { createLifetime, type Lifetime, type TimerSlot } from '@daoyuan/effect-kit/lifetime';
import { fork, liveRunner, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import * as Deferred from 'effect/Deferred';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Fiber from 'effect/Fiber';
import * as Result from 'effect/Result';

import {
  decodeWorkshopPreviewWorkerResponse,
  encodeWorkshopPreviewWorkerRequest,
  mapWorkshopPreviewWorkerErrorCodeToFailure,
  mapLocalSnapshotDecodeErrorToWorkerFailure,
  type WorkshopPreviewWorkerFailure,
  type WorkshopPreviewWorkerRequest,
  type ReleaseDocumentFetchPlan,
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
  WorkshopPreviewIncompleteCheckError,
  WorkshopPreviewSessionTerminatedError,
  WorkshopPreviewWorkerActionError,
  WorkshopPreviewImportError,
  WorkshopPreviewWorkerProtocolError,
  WorkshopPreviewWorkerRuntimeError,
  WorkshopTavernApplyPlanError,
  type WorkshopPreviewActionWorkload,
} from './errors';

export type WorkshopTavernApplyPlanDraftV1 = Readonly<{
  workerResponse: WorkshopTavernApplyPlanWorkerResponse;
  copyRegistrySnapshot: () => WorkshopTavernRegistrySnapshotTransferV1;
}>;

/** Public Registry transport only. Implementations must never accept local state. */
export type WorkshopPreviewRegistryBytesPort = Readonly<{
  /** Each call returns copies the session owns. */
  loadForWorker(): Promise<WorkshopTavernRegistrySnapshotTransferV1>;
}>;

export type WorkshopPreviewReleaseDocumentFetchResourceV1 =
  ReleaseDocumentFetchPlan['resources'][number];

type ReleaseDocumentReadErrorOptions = ErrorOptions & Readonly<{
  /** The dimension and numbers of a budget the batch exceeds, so the failure can name what is too large. */
  profileViolation?: Readonly<{
    budget: LocalPreviewClosureBudgetNameV1;
    actual: number;
    limit: number;
  }>;
  workload?: Readonly<{
    documentCount: number;
    totalBytes: number;
    completedDocumentCount: number;
    completedBytes: number;
    concurrency: number;
  }>;
}>;

/** A batch of release documents that could not be read whole. */
export class WorkshopPreviewReleaseDocumentReadError extends Error {
  readonly profileViolation: ReleaseDocumentReadErrorOptions['profileViolation'];
  readonly workload: ReleaseDocumentReadErrorOptions['workload'];

  constructor(readonly reason: ReleaseDocumentLoadFailureReason, options: ReleaseDocumentReadErrorOptions = {}) {
    super(`Workshop preview ReleaseDocument could not be read safely: ${reason}`, options);
    this.name = 'WorkshopPreviewReleaseDocumentReadError';
    this.profileViolation = options.profileViolation;
    this.workload = options.workload;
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
}>;

const RELEASE_DOCUMENT_BATCH_DEADLINE_MS = 90_000;

/** The documents a port returned, when they are the ones the plan asked for. */
function plannedReleaseDocuments(
  { resources }: ReleaseDocumentFetchPlan,
  documents: readonly Uint8Array[],
): Effect.Effect<readonly Uint8Array[], WorkshopPreviewReleaseDocumentReadError> {
  const reason = documents.length !== resources.length ? 'count-mismatch'
    : documents.some((bytes, index) => bytes.byteLength !== resources[index]?.byteLength) ? 'byte-length-mismatch' : null;
  return reason === null ? Effect.succeed(documents) : Effect.fail(new WorkshopPreviewReleaseDocumentReadError(reason));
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

type PendingReply<Value> = Pick<ReturnType<typeof pendingCompletion<Value>>, 'resolve' | 'reject'>
  & Readonly<{ sessionRevision: number }>;

type WorkerOutcome = WorkshopPreviewWorkerViewState | ReleaseDocumentFetchPlan;

/** Reads the outcomes one action accepts; null for one it did not ask for. */
type ReadOutcome<Outcome extends WorkerOutcome> = (outcome: WorkerOutcome) => Outcome | null;
const stateOutcome: ReadOutcome<WorkshopPreviewWorkerViewState> = (outcome) => ('kind' in outcome ? null : outcome);
const fetchPlanOutcome: ReadOutcome<ReleaseDocumentFetchPlan> = (outcome) => ('kind' in outcome ? outcome : null);
const anyOutcome: ReadOutcome<WorkerOutcome> = (outcome) => outcome;

type PendingAction = Readonly<{
  sessionRevision: number;
  actionId: string;
  workload: WorkshopPreviewActionWorkload;
  /** Resolves the caller with `outcome`; null when the action did not ask for that outcome. */
  settlementOf(outcome: WorkerOutcome): (() => void) | null;
  reject(error: Error): void;
}>;

type WorkshopLocalPreviewDetailSuccessV1 = Extract<
  WorkshopLocalPreviewDetailResponse,
  { status: 'success' }
>['result'];

type WorkshopLocalPreviewDetailOf<Kind extends WorkshopLocalPreviewDetailSuccessV1['kind']> = Extract<
  WorkshopLocalPreviewDetailSuccessV1,
  { kind: Kind }
>;

function isLocalPreviewDetailOf<Kind extends WorkshopLocalPreviewDetailSuccessV1['kind']>(
  result: WorkshopLocalPreviewDetailSuccessV1,
  kind: Kind,
): result is WorkshopLocalPreviewDetailOf<Kind> {
  return result.kind === kind;
}

// Distribute over the request union to keep the payload of each kind.
type WithoutContext<Request, Key extends keyof Request> = Request extends unknown ? Omit<Request, Key> : never;
type LocalPreviewDetailExpectation = WithoutContext<
  WorkshopLocalPreviewDetailRequest, 'channel' | 'requestId' | 'sessionRevision'
>;

type LocalPreviewDetailInput<Kind extends LocalPreviewDetailExpectation['kind']> = Readonly<
  WithoutContext<Extract<LocalPreviewDetailExpectation, { kind: Kind }>, 'kind'>
>;

type PendingLocalPreviewDetail = PendingReply<WorkshopLocalPreviewDetailSuccessV1> & Readonly<{
  expected: LocalPreviewDetailExpectation;
  detachExternalAbort(): void;
}>;

type PendingTavernApplyPlan = PendingReply<WorkshopTavernApplyPlanWorkerResponse>;

function localPreviewDetailMatchesExpectation(
  expected: LocalPreviewDetailExpectation,
  result: WorkshopLocalPreviewDetailSuccessV1,
): boolean {
  if (expected.kind === 'node' && result.kind === 'node') {
    return result.node.kind === expected.nodeKind
      && result.node.ownerId === expected.ownerId;
  }
  if (
    (expected.kind === 'replacement-body' && result.kind === 'replacement-body')
    || (expected.kind === 'restore-changes' && result.kind === 'restore-changes')
  ) {
    return result.detail.target.packageId === expected.target.packageId && result.detail.target.entryId === expected.target.entryId;
  }
  if (
    expected.kind === 'package-entry-content'
    && result.kind === 'package-entry-content'
  ) {
    return result.detail.packageId === expected.packageId
      && result.detail.version === expected.version
      && result.detail.entryId === expected.entryId;
  }
  return false;
}

type WorkshopPreviewWorkerRequestPayload = WithoutContext<WorkshopPreviewWorkerRequest, 'sessionRevision' | 'actionId'>;

// checkingState and incompleteState reuse `current` without reparsing because it is session state
// this process already validated. Worker, Registry, Tavern or persisted input must pass its schema first.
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
    skippedIntents: undefined,
  } satisfies WorkshopPreviewWorkerViewState);
}

function shouldReconcileAfterImport(
  state: WorkshopPreviewWorkerViewState,
): boolean {
  if (state.card?.status === 'unsupported-card') return false;
  const packages = state.projection.packages;
  if (packages.some(pkg => pkg.intent !== null)) return true;
  // Repair can change installed versions and disable native switches. Let the player request it.
  const bundles = state.card?.bundleControls?.bundles;
  if (packages.some(pkg => pkg.actual && !bundles?.some(bundle => bundle.packageId === pkg.packageId))) return false;
  // Even a card with no external packages may need a pool or directory proposal.
  return !!state.card?.bundleControls
    || (state.projection.capabilities.repair && state.projection.graph.verdict.status === 'verdict');
}

function cardReadFailure(error: unknown): unknown {
  if (!isLocalSnapshotDecodeError(error)) return error;
  const failure = new WorkshopPreviewWorkerActionError(
    mapLocalSnapshotDecodeErrorToWorkerFailure(error),
    { cause: error },
  );
  failure.failureId = reportWorkshopClientFailure(failure, {
    subsystem: 'session',
    operation: 'read_card_file',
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
    skippedIntents: undefined,
  } satisfies WorkshopPreviewWorkerViewState);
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

/** How a failed bootstrap dispatch reaches the session's caller. */
function bootstrapDispatchFailure(error: unknown): unknown {
  if (
    error instanceof WorkshopPreviewActionSupersededError
    || error instanceof WorkshopPreviewSessionTerminatedError
  ) {
    return error;
  }
  if (error instanceof WorkshopPreviewWorkerRuntimeError) {
    return new WorkshopPreviewBootstrapError(error.stage, { cause: error });
  }
  if (error instanceof WorkshopPreviewWorkerProtocolError) {
    return new WorkshopPreviewBootstrapError('worker-communication', {
      cause: error,
    });
  }
  const workerFailure = error instanceof WorkshopPreviewWorkerActionError
    ? error.failure
    : null;
  return new WorkshopPreviewBootstrapError('worker-bootstrap', {
    cause: error,
    workerFailure,
    registryFailureReason: registryFailureReasonFromWorkerFailure(
      workerFailure,
    ),
  });
}

/**
 * A Promise port as one step whose synchronous throw is its failure, as a
 * `try` around `await port()` saw. Unlike `portStep` it resumes as soon as the
 * Promise settles, as `await` did, so the session's Worker requests keep their
 * order relative to the caller's own microtasks.
 */
function callPort<A>(call: () => PromiseLike<A>): Effect.Effect<A, unknown> {
  return Effect.flatMap(Effect.try({ try: call, catch: (error) => error }), awaitPort);
}

/** A synchronous check that throws its refusal, as one failing step. */
function checked(assert: () => void): Effect.Effect<void, unknown> {
  return Effect.try({ try: assert, catch: (error) => error });
}

/** A reply the Worker settles later: `settled` waits for it. */
function pendingCompletion<A>(): Readonly<{
  settled: Effect.Effect<A, Error>;
  resolve(value: A): void;
  reject(error: Error): void;
}> {
  const deferred = Deferred.makeUnsafe<A, Error>();
  return {
    settled: Deferred.await(deferred),
    resolve: (value) => {
      Deferred.doneUnsafe(deferred, Exit.succeed(value));
    },
    reject: (error) => {
      Deferred.doneUnsafe(deferred, Exit.fail(error));
    },
  };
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
  #state: WorkshopPreviewWorkerViewState = emptyPreviewState('initializing');
  /** The last projection the Worker sent, shown or not: the one its next check starts from. */
  #workerProjection: WorkshopPreviewWorkerViewState['projection'] = this.#state.projection;
  #registrySnapshot: WorkshopTavernRegistrySnapshotTransferV1 | null = null;
  #pending: PendingAction | null = null;
  #sessionRevision = 0;
  #latestActionId: string | null = null;
  #startFiber: Fiber.Fiber<WorkshopPreviewWorkerViewState, unknown> | null = null;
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
    this.#lifetime = createLifetime(options.runner ?? liveRunner);
    this.#resourceDeadline = this.#lifetime.slot();
  }

  getSnapshot = (): WorkshopPreviewWorkerViewState => this.#state;

  /** Whether the Worker accepted the Registry snapshot this session runs on. */
  hasRegistrySnapshot = (): boolean => this.#registrySnapshot !== null;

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
    return runPromise(this.#started());
  }

  /** Joins the one bootstrap in flight, starting it when none is. */
  #started(): Effect.Effect<WorkshopPreviewWorkerViewState, unknown> {
    return Effect.suspend(() => {
      if (this.#terminated) {
        return Effect.fail(new WorkshopPreviewSessionTerminatedError());
      }
      this.#ensureLifecycleRegistered();
      return Fiber.join(this.#startFiber ?? this.#forkStart());
    });
  }

  /** A failed bootstrap is forgotten, so the next caller starts another. */
  #forkStart(): Fiber.Fiber<WorkshopPreviewWorkerViewState, unknown> {
    // Every caller joins the fiber and receives its failure.
    const fiber = fork(this.#startInternal(), { onFailure: () => undefined });
    this.#startFiber = fiber;
    fiber.addObserver((exit) => {
      if (Exit.isFailure(exit) && this.#startFiber === fiber) {
        this.#startFiber = null;
      }
    });
    return fiber;
  }

  importCardFile(
    file: WorkshopPreviewCardFile,
  ): Promise<WorkshopPreviewWorkerViewState> {
    return runPromise(Effect.gen({ self: this }, function* () {
      const importGeneration = this.#supersedePendingCardImports();
      this.#ensureLifecycleRegistered();
      // An async function: it never throws synchronously.
      const bytes = yield* awaitPort(readLocalJsonFileBytes(file)).pipe(
        Effect.catch((error) => Effect.gen({ self: this }, function* () {
          yield* checked(() => this.#assertCardImportCurrent(importGeneration));
          return yield* Effect.fail(cardReadFailure(error));
        })),
      );
      yield* checked(() => this.#assertCardImportCurrent(importGeneration));
      return yield* this.#importCard(importGeneration, bytes);
    }));
  }

  importTavernSnapshot(
    snapshot: Readonly<{ snapshotId: string; snapshotBytes: Uint8Array }>,
    onImported?: () => void,
  ): Promise<WorkshopPreviewWorkerViewState> {
    return runPromise(Effect.suspend(() => {
      const importGeneration = this.#supersedePendingCardImports();
      let stage: WorkshopPreviewImportError['stage'] = 'snapshot-import';
      return Effect.gen({ self: this }, function* () {
        yield* this.#prepareImport();
        yield* checked(() => this.#assertCardImportCurrent(importGeneration));
        const state = yield* this.#dispatch({
          kind: 'import-tavern-snapshot',
          snapshotId: snapshot.snapshotId,
          snapshotBytes: snapshot.snapshotBytes,
        });
        // Release chat repaint before release-document downloads and proposal solving.
        yield* checked(() => { onImported?.(); });
        return yield* this.#reconcileImport(importGeneration, state, (next) => {
          stage = next;
        });
      }).pipe(
        // The caller reports the cause with the stage it met, and reads its kind.
        failWithRecordedDefects,
        Effect.mapError((cause) => new WorkshopPreviewImportError(stage, cause)),
      );
    }));
  }

  #importCard(
    importGeneration: number,
    cardBytes: Uint8Array,
  ): Effect.Effect<WorkshopPreviewWorkerViewState, unknown> {
    return Effect.gen({ self: this }, function* () {
      yield* this.#prepareImport();
      yield* checked(() => this.#assertCardImportCurrent(importGeneration));
      const state = yield* this.#dispatch({ kind: 'import-card', cardBytes });
      return yield* this.#reconcileImport(importGeneration, state);
    });
  }

  /**
   * After a Registry-backed import, hydrates the captured releases and runs
   * the automatic check when the imported state needs one.
   */
  #reconcileImport(
    importGeneration: number,
    imported: WorkshopPreviewWorkerViewState,
    enterStage: (
      stage: 'release-document-load' | 'automatic-check',
    ) => void = () => {},
  ): Effect.Effect<WorkshopPreviewWorkerViewState, unknown> {
    return Effect.gen({ self: this }, function* () {
      if (this.#registrySnapshot === null) return imported;
      enterStage('release-document-load');
      const hydrated = yield* this.#hydrateActualReleaseDocuments();
      yield* checked(() => this.#assertCardImportCurrent(importGeneration));
      if (!shouldReconcileAfterImport(hydrated)) return hydrated;
      enterStage('automatic-check');
      return yield* this.#resolveProposal({ kind: 'repair' });
    });
  }

  /** Supersedes pending card imports, then runs `action` once the session started. */
  #afterStart<A>(
    action: () => Effect.Effect<A, unknown>,
  ): Promise<A> {
    return runPromise(Effect.suspend(() => {
      this.#supersedePendingCardImports();
      return Effect.andThen(this.#started(), action);
    }));
  }

  setPackageIntent(
    packageId: string,
    intent: PackageIntent,
  ): Promise<WorkshopPreviewWorkerViewState> {
    return this.#afterStart(() => this.#resolveProposal({
      kind: 'set-package-intent',
      packageId,
      intent,
    }));
  }

  setPackageIntents(
    intents: Extract<WorkshopPreviewWorkerRequestPayload, {
      kind: 'set-package-intents';
    }>['intents'],
  ): Promise<WorkshopPreviewWorkerViewState> {
    return this.#afterStart(() => this.#resolveProposal({ kind: 'set-package-intents', intents }));
  }

  undo(): Promise<WorkshopPreviewWorkerViewState> {
    return this.#afterStart(() => this.#dispatch({ kind: 'undo' }));
  }

  resetChanges(): Promise<WorkshopPreviewWorkerViewState> {
    return this.#afterStart(() => this.#dispatch({ kind: 'reset-changes' }));
  }

  applyDirectSwitch(
    action: Extract<WorkshopPreviewWorkerRequest, {
      kind: 'apply-direct-switch';
    }>['action'],
  ): Promise<WorkshopPreviewWorkerViewState> {
    return this.#afterStart(() => this.#resolveProposal({ kind: 'apply-direct-switch', action }));
  }

  repair(): Promise<WorkshopPreviewWorkerViewState> {
    return this.#afterStart(() => this.#resolveProposal({ kind: 'repair' }));
  }

  applyPackageContent(
    packageId: string,
    version: string,
    operation: Extract<WorkshopPreviewWorkerRequest, {
      kind: 'apply-package-content';
    }>['operation'],
  ): Promise<WorkshopPreviewWorkerViewState> {
    return this.#afterStart(() => this.#dispatch({
      kind: 'apply-package-content',
      packageId,
      version,
      operation,
    }));
  }

  /**
   * Restores in-place replacement targets whose captured content differs from
   * their expected content. A local edit only: it never runs the resolver.
   */
  restoreReplacementTargets(
    targets: Readonly<Extract<WorkshopPreviewWorkerRequest, { kind: 'restore-replacement-targets' }>['targets']>,
  ): Promise<WorkshopPreviewWorkerViewState> {
    return this.#afterStart(() => this.#dispatch({
      kind: 'restore-replacement-targets',
      targets: targets.map(({ packageId, entryId }) => ({ packageId, entryId })),
    }));
  }

  createTavernApplyPlan(
    snapshotId: string,
  ): Promise<WorkshopTavernApplyPlanDraftV1> {
    return runPromise(Effect.gen({ self: this }, function* () {
      yield* this.#started();
      const worker = this.#worker;
      if (this.#terminated || worker === null) {
        return yield* Effect.fail(new WorkshopPreviewSessionTerminatedError());
      }
      if (this.#state.readOnly) {
        return yield* Effect.fail(new WorkshopPreviewWorkerActionError(
          mapWorkshopPreviewWorkerErrorCodeToFailure('READ_ONLY'),
        ));
      }
      if (this.#pendingTavernApplyPlans.size >= 4) {
        return yield* Effect.fail(new WorkshopPreviewWorkerProtocolError());
      }
      const requestId = this.#createAuxiliaryRequestId();
      const sessionRevision = this.#sessionRevision;
      const completion = pendingCompletion<WorkshopTavernApplyPlanWorkerResponse>();
      this.#pendingTavernApplyPlans.set(requestId, {
        sessionRevision,
        resolve: completion.resolve,
        reject: completion.reject,
      });
      try {
        worker.postMessage(encodeWorkshopTavernApplyWorkerRequest({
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
      const workerResponse = yield* completion.settled;
      const registrySnapshot = this.#registrySnapshot;
      if (this.#terminated) {
        return yield* Effect.fail(new WorkshopPreviewSessionTerminatedError());
      }
      if (registrySnapshot === null) {
        return yield* Effect.fail(new WorkshopPreviewWorkerProtocolError());
      }
      return Object.freeze({
        workerResponse,
        copyRegistrySnapshot: () => Object.freeze({
          descriptorBytes: Uint8Array.from(registrySnapshot.descriptorBytes),
          indexBytes: Uint8Array.from(registrySnapshot.indexBytes),
        }),
      });
    }));
  }

  loadLocalPreviewNodeDetail(
    input: LocalPreviewDetailInput<'node'>,
    options?: WorkshopLocalPreviewDetailRequestOptions,
  ): Promise<WorkshopLocalPreviewDetailOf<'node'>['node']> {
    return runPromise(Effect.map(this.#loadDetail({ kind: 'node', ...input }, options), ({ node }) => node));
  }

  loadLocalPreviewEntryContent(
    input: LocalPreviewDetailInput<'package-entry-content'>,
    options?: WorkshopLocalPreviewDetailRequestOptions,
  ): Promise<WorkshopLocalPreviewDetailOf<'package-entry-content'>['detail']> {
    return runPromise(Effect.map(
      this.#loadDetail({ kind: 'package-entry-content', ...input }, options),
      ({ detail }) => detail,
    ));
  }

  loadLocalPreviewReplacementBody(
    input: LocalPreviewDetailInput<'replacement-body'>,
    options?: WorkshopLocalPreviewDetailRequestOptions,
  ): Promise<WorkshopLocalPreviewDetailOf<'replacement-body'>['detail']> {
    return runPromise(Effect.map(
      this.#loadDetail({ kind: 'replacement-body', ...input }, options),
      ({ detail }) => detail,
    ));
  }

  loadLocalPreviewRestoreChanges(
    input: LocalPreviewDetailInput<'restore-changes'>,
    options?: WorkshopLocalPreviewDetailRequestOptions,
  ): Promise<WorkshopLocalPreviewDetailOf<'restore-changes'>['detail']> {
    return runPromise(Effect.map(
      this.#loadDetail({ kind: 'restore-changes', ...input }, options),
      ({ detail }) => detail,
    ));
  }

  #loadDetail<Request extends LocalPreviewDetailExpectation>(
    request: Request,
    options: WorkshopLocalPreviewDetailRequestOptions = {},
  ): Effect.Effect<WorkshopLocalPreviewDetailOf<Request['kind']>, unknown> {
    return Effect.gen({ self: this }, function* () {
      yield* this.#prepareImport();
      const result = yield* this.#dispatchLocalPreviewDetail(request, options);
      // The session already ended on a reply of another kind.
      return isLocalPreviewDetailOf<Request['kind']>(result, request.kind)
        ? result
        : yield* Effect.fail(new WorkshopPreviewWorkerProtocolError());
    });
  }

  #hydrateActualReleaseDocuments(): Effect.Effect<
    WorkshopPreviewWorkerViewState,
    unknown
  > {
    return Effect.flatMap(
      this.#dispatchFor({ kind: 'prepare-actual-release-documents' }, fetchPlanOutcome),
      (plan) => this.#hydrateReleaseDocumentPlan(plan, 'actual'),
    );
  }

  #resolveProposal(
    payload: Extract<WorkshopPreviewWorkerRequestPayload, {
      kind:
        | 'set-package-intent'
        | 'set-package-intents'
        | 'apply-direct-switch'
        | 'repair';
    }>,
  ): Effect.Effect<WorkshopPreviewWorkerViewState, unknown> {
    return Effect.flatMap(
      this.#dispatchFor(payload, anyOutcome),
      (outcome) => 'kind' in outcome
        ? this.#hydrateReleaseDocumentPlan(outcome, 'proposal')
        : Effect.succeed(outcome),
    );
  }

  #hydrateReleaseDocumentPlan(
    plan: ReleaseDocumentFetchPlan,
    lane: 'actual' | 'proposal',
  ): Effect.Effect<WorkshopPreviewWorkerViewState, unknown> {
    return Effect.gen({ self: this }, function* () {
      yield* checked(() => this.#assertCurrentFetchPlan(plan));
      const controller = new AbortController();
      this.#resourceAbortController?.abort();
      this.#resourceAbortController = controller;
      // Arming replaces the deadline of a batch this one superseded.
      this.#resourceDeadlineOwner = controller;
      this.#resourceDeadline.arm(RELEASE_DOCUMENT_BATCH_DEADLINE_MS, () => {
        controller.abort(new WorkshopPreviewReleaseDocumentReadError('batch-timeout'));
      });
      const loaded = yield* callPort(() => this.#registryResources.fetchReleaseDocuments(
        plan.resources,
        { signal: controller.signal },
      )).pipe(
        Effect.flatMap((documents) => plannedReleaseDocuments(plan, documents)),
        Effect.mapError((cause) => (cause instanceof WorkshopPreviewReleaseDocumentReadError
          ? cause : new WorkshopPreviewReleaseDocumentReadError('request-failed', { cause }))),
        Effect.result,
        Effect.ensuring(Effect.sync(() => {
          if (this.#resourceDeadlineOwner === controller) {
            this.#resourceDeadline.clear();
            this.#resourceDeadlineOwner = null;
          }
        })),
      );
      const reason: unknown = controller.signal.reason;
      const timeout = reason instanceof WorkshopPreviewReleaseDocumentReadError ? reason : null;
      yield* checked(() => timeout
        ? this.#assertCurrentResourceFetchOwner(controller, plan)
        : this.#assertCurrentResourceFetch(controller, plan));
      this.#resourceAbortController = null;
      const outcome = timeout ? Result.fail(timeout) : loaded;
      if (Result.isFailure(outcome)) {
        const { failure } = outcome;
        controller.abort();
        // The Worker keeps the plan it could already verify and says why the optional part is missing.
        return yield* plan.optionalPool
          ? this.#dispatch({ kind: 'release-document-load-failed', requestId: plan.requestId, reason: failure.reason })
          : this.#releaseDocumentLoadFailure(failure);
      }
      const documents = outcome.success.map((bytes) => ({ bytes }));
      const reply = yield* this.#dispatchFor({
        kind: lane === 'actual' ? 'complete-actual-release-documents' : 'complete-release-documents',
        requestId: plan.requestId,
        documents,
      }, anyOutcome);
      // Signed declarations can reveal an additional batch of historical owner documents.
      return 'kind' in reply ? yield* this.#hydrateReleaseDocumentPlan(reply, lane) : reply;
    });
  }

  /** Ends the action a required ReleaseDocument batch belongs to. */
  #releaseDocumentLoadFailure(
    cause: WorkshopPreviewReleaseDocumentReadError,
  ): Effect.Effect<never, WorkshopPreviewWorkerActionError> {
    return Effect.suspend(() => {
      const { profileViolation, reason } = cause;
      // A measured limit takes the class every limit takes: its numbers reach
      // the copy that names what is too large instead of asking for a retry.
      const failure: WorkshopPreviewWorkerFailure = {
        category: 'action',
        code: profileViolation === undefined ? 'RELEASE_DOCUMENT_CLOSURE_INVALID' : 'CLIENT_PROFILE_LIMIT_EXCEEDED',
        stage: null,
        reason,
        diagnostic: {
          stage: 'release-document-load',
          code: 'RELEASE_DOCUMENT_LOAD_FAILED',
          ...(profileViolation === undefined ? {} : { profileViolation }),
        },
      };
      this.#setState(incompleteState(this.#state, failure));
      return Effect.fail(new WorkshopPreviewWorkerActionError(failure, { cause }));
    });
  }

  #dispatchLocalPreviewDetail(
    expected: LocalPreviewDetailExpectation,
    options: WorkshopLocalPreviewDetailRequestOptions,
  ): Effect.Effect<WorkshopLocalPreviewDetailSuccessV1, unknown> {
    return Effect.suspend(() => {
      const worker = this.#worker;
      if (this.#terminated || worker === null) {
        return Effect.fail(new WorkshopPreviewSessionTerminatedError());
      }
      if (options.signal?.aborted) {
        return Effect.fail(new WorkshopLocalPreviewDetailCancelledError());
      }
      if (this.#pendingLocalPreviewDetails.size >= 16) {
        return Effect.fail(new WorkshopLocalPreviewDetailError(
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
      const completion = pendingCompletion<WorkshopLocalPreviewDetailSuccessV1>();
      this.#pendingLocalPreviewDetails.set(requestId, {
        expected,
        sessionRevision,
        detachExternalAbort,
        resolve: completion.resolve,
        reject: completion.reject,
      });
      options.signal?.addEventListener('abort', onExternalAbort, { once: true });
      if (options.signal?.aborted) {
        this.#cancelLocalPreviewDetail(requestId);
        return completion.settled;
      }
      try {
        worker.postMessage(request);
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
      return completion.settled;
    });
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
    this.#discardWorker();
    this.#registrySnapshot = null;
    this.#latestActionId = null;
    this.#state = emptyPreviewState('ended-reload-required');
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

  #startInternal(): Effect.Effect<WorkshopPreviewWorkerViewState, unknown> {
    return Effect.gen({ self: this }, function* () {
      yield* checked(() => { this.#ensureWorker(); });
      const registrySnapshot = yield* callPort(() => this.#registryBytes.loadForWorker()).pipe(
        Effect.catch((error) => Effect.fail(this.#registryLoadFailure(error))),
      );
      if (this.#terminated) {
        return yield* Effect.fail(new WorkshopPreviewSessionTerminatedError());
      }
      const state = yield* this.#dispatch({
        kind: 'bootstrap-registry',
        descriptorBytes: Uint8Array.from(registrySnapshot.descriptorBytes),
        indexBytes: Uint8Array.from(registrySnapshot.indexBytes),
      }).pipe(
        Effect.tapError((error) => Effect.sync(() => {
          // A Worker can keep a failed import of its Ed25519 fallback, which refuses every later
          // bootstrap in it. The action's progress already showed a card the Worker holds; that one stays.
          if (
            error instanceof WorkshopPreviewWorkerActionError
            && error.failure.code === 'REGISTRY_INVALID'
            && this.#state.card === null
          ) this.#discardWorker();
        })),
        Effect.mapError(bootstrapDispatchFailure),
      );
      if (this.#terminated) {
        return yield* Effect.fail(new WorkshopPreviewSessionTerminatedError());
      }
      this.#registrySnapshot = registrySnapshot;
      this.#notify();
      return state;
    });
  }

  #registryLoadFailure(error: unknown): Error {
    if (
      this.#terminated
      || (error instanceof WorkshopRegistrySnapshotUnavailableError
        && error.reason === 'SNAPSHOT_ABORTED')
    ) {
      return new WorkshopPreviewSessionTerminatedError({ cause: error });
    }
    return new WorkshopPreviewBootstrapError(
      'registry-load',
      {
        cause: error,
        workerFailure: error instanceof RegistrySnapshotFreshnessError
          && error.code === 'REGISTRY_SNAPSHOT_EXPIRED'
          ? mapWorkshopPreviewWorkerErrorCodeToFailure('SNAPSHOT_EXPIRED')
          : mapWorkshopPreviewWorkerErrorCodeToFailure('REGISTRY_INVALID'),
        registryFailureReason: registryFailureReasonFromError(error),
        ...(error instanceof WorkshopRegistrySnapshotUnavailableError ? {
          failureId: error.failureId,
          reportedByServer: error.reportedByServer,
        } : {}),
      },
    );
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

  #discardWorker(): void {
    const worker = this.#worker;
    if (worker === null) return;
    worker.removeEventListener('message', this.#onWorkerMessage);
    worker.removeEventListener('error', this.#onWorkerError);
    worker.removeEventListener('messageerror', this.#onWorkerMessageError);
    worker.terminate();
    this.#worker = null;
  }

  #dispatch(
    payload: WorkshopPreviewWorkerRequestPayload,
  ): Effect.Effect<WorkshopPreviewWorkerViewState, unknown> {
    return this.#dispatchFor(payload, stateOutcome);
  }

  #dispatchFor<Outcome extends WorkerOutcome>(
    payload: WorkshopPreviewWorkerRequestPayload,
    readOutcome: ReadOutcome<Outcome>,
  ): Effect.Effect<Outcome, unknown> {
    return Effect.flatten(Effect.try({
      try: () => this.#postAction(payload, readOutcome),
      catch: (error) => error,
    }));
  }

  #postAction<Outcome extends WorkerOutcome>(
    payload: WorkshopPreviewWorkerRequestPayload,
    readOutcome: ReadOutcome<Outcome>,
  ): Effect.Effect<Outcome, Error> {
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
    });
    const bytes = workerRequestBytes(request);
    const workload: WorkshopPreviewActionWorkload = {
      requestKind: payload.kind,
      ...(bytes.length > 0
        ? { inputBytes: bytes.reduce((total, input) => total + input.byteLength, 0) }
        : {}),
      ...(payload.kind === 'complete-release-documents'
        || payload.kind === 'complete-actual-release-documents'
        ? { documentCount: payload.documents.length } : {}),
    };
    this.#setState(checkingState(this.#state));

    const completion = pendingCompletion<Outcome>();
    this.#pending = {
      sessionRevision,
      actionId,
      workload,
      settlementOf: (outcome) => {
        const accepted = readOutcome(outcome);
        return accepted && (() => { completion.resolve(accepted); });
      },
      reject: completion.reject,
    };
    worker.postMessage(request, bytes.map(({ buffer }) => buffer)
      .filter((buffer): buffer is ArrayBuffer => buffer instanceof ArrayBuffer));
    return completion.settled;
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
      pending.resolve(detailResponse.result);
      return;
    }

    let response;
    try {
      response = decodeWorkshopPreviewWorkerResponse(input);
    } catch (decodeError) {
      this.#failWorkerProtocol('Preview', decodeError);
      return;
    }

    // The Worker committed this state even when a newer action keeps the page from showing it.
    if (response.kind === 'state' || response.kind === 'snapshot-expired') {
      this.#workerProjection = response.state.projection;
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
      this.#setState(response.state);
      this.#pending?.reject(new WorkshopPreviewWorkerActionError(
        mapWorkshopPreviewWorkerErrorCodeToFailure('READ_ONLY'),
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
      this.#setState({ ...response.state, projection: this.#workerProjection });
      return;
    }
    if (response.kind === 'release-document-fetch-plan') {
      const settle = pending.settlementOf(response);
      if (settle === null) {
        this.#endFromWorkerFailure(new WorkshopPreviewWorkerProtocolError());
        return;
      }
      this.#pending = null;
      settle();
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

    if (response.incompleteCheck !== undefined) {
      const { failureId, reason, exception } = response.incompleteCheck;
      // The state stands and names the incomplete check; only this record reaches the consented reporter.
      reportWorkshopClientFailure(new WorkshopPreviewIncompleteCheckError(reason, workerExceptionCause(exception)), {
        subsystem: 'session', operation: 'preview_resolver_input', failureId,
      });
    }
    const { state } = response;
    const settle = pending.settlementOf(state);
    if (settle === null) {
      const error = new WorkshopPreviewWorkerProtocolError();
      pending.reject(error);
      this.#endFromWorkerFailure(error);
      return;
    }
    this.#setState(state);
    settle();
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

  #prepareImport(): Effect.Effect<void, unknown> {
    return this.#started().pipe(
      Effect.asVoid,
      Effect.catch((error) => (
        this.#canContinueWithGenericPreview(error)
          ? checked(() => { this.#ensureWorker(); })
          : Effect.fail(error)
      )),
    );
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
    this.#assertCurrentFetchPlan(plan);
    if (this.#resourceAbortController !== controller) {
      throw new WorkshopPreviewActionSupersededError();
    }
  }

  #assertCurrentFetchPlan(plan: ReleaseDocumentFetchPlan): void {
    if (this.#terminated || this.#worker === null) {
      throw new WorkshopPreviewSessionTerminatedError();
    }
    if (this.#state.readOnly) {
      throw new WorkshopPreviewWorkerActionError(
        mapWorkshopPreviewWorkerErrorCodeToFailure('READ_ONLY'),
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
