import { cardBundles } from '@daoyuan/content/workshop-identity';
import { registeredCardByName } from '@daoyuan/content/versioning/cards';
import { publishedCardManifestSchema } from '@daoyuan/domain/card-manifest';
import { readMigrationSources } from './maintenance/migration';
import { collectTavernHelperScriptIdsV1 } from '@daoyuan/domain/tavern/helper-script';
import * as Effect from 'effect/Effect';
import * as Latch from 'effect/Latch';
import * as Result from 'effect/Result';
import { v4 as uuidv4 } from 'uuid';
import {
  WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
  WORKSHOP_TAVERN_PROTOCOL_LIMITS,
  isWorkshopTavernLocalStateRefusal,
  workshopTavernWriteOutcome,
  type WorkshopTavernFailureDiagnostic,
  type WorkshopTavernApplyWrite as ApplyWriteRecord,
  type WorkshopTavernFailureEvidence,
  type WorkshopTavernFrameMessage,
  type WorkshopTavernHostMessage,
  type WorkshopTavernInstallationInspectionV1,
  type WorkshopTavernResetGap,
  type WorkshopTavernSnapshotKnownNoticeV1,
  type WorkshopTavernSnapshot,
} from '@daoyuan/domain/tavern';
import {
  WorkshopDymodVerificationError,
  WorkshopDymodCryptoError,
  type WorkshopDymodVerifiedRegistryAuthority,
  type WorkshopDymodTransportVerifier,
  type WorkshopDymodVerifiedTransport,
} from '@daoyuan/rules/transport/verifier';
import { liveRunner, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';
import { runnerOnTimers } from '@daoyuan/effect-kit/timer-runner';
import { runnerTimers } from '@daoyuan/effect-kit/timers';
import { CanonicalJsonStringLengths } from '@daoyuan/schema/canonical-json';

import type {
  CapturedWorkshopTavernState,
  WorkshopTavernAdapter,
  WorkshopTavernCharacterScriptCapture,
  WorkshopTavernCharacterScriptMutation,
  WorkshopTavernWorldbookProjection,
} from '../adapters';
import type { WorkshopTavernCharacterLinks, WorkshopTavernReadFreshness } from '../shared/read-bridge';
import {
  WorkshopTavernAdapterError,
  WorkshopTavernMutationConflictError,
} from '../adapters';
import { workshopTavernWorldbookName } from '../domain';
import { WorkshopTavernHostError, type HostOperationEnding } from '../host-operations/errors';
import {
  readHostFailureEvidence,
  readHostFailureReason,
  type HostFailureReporter,
} from '../host-operations/report';
import {
  createHostOperationScope,
  createRandomHexToken,
  runHostOperation,
  type HostOperationScope,
} from '../host-operations/scope';
import { workshopTavernFailureReporter } from '../runtime/console-diagnostics';
import { createDegradationNotices } from '../runtime/degradation-notices';
import { hostCall, thrownAsFailure } from '../shared/host-effect';

import { applyHash, failureEvidenceRegexIds } from './support';
import { deriveScriptId, type CreateScriptId } from './kinds';
import { createApplyWriter } from './apply-writer';
import { classifyInstallations, installationControlReader, otherClaimantIds } from './maintenance/classify';
import {
  WorkshopTavernMaintenanceRejection,
  resolveMaintenanceRepairs,
  type MaintenanceHandleTable,
} from './maintenance/handles';
import { projectInstallationInspection } from './maintenance/project';
import {
  maintenanceFactsDigest,
  maintenanceTouchedWorldbooks,
  planMaintenanceRepairs,
  type MaintenanceRead,
  type MaintenanceRepairPlan,
  admitScriptWrite,
} from './maintenance/repair-plan';
import {
  WorkshopTavernMaintenanceVerificationError,
  persistMaintenancePlan,
  verifyMaintenanceResult,
} from './maintenance/repair-apply';
import {
  planCurrentCharacterReset,
  resetFactsMatch,
  type ResetCard,
  type ResetRead,
  type ResetRepairPlan,
} from './maintenance/reset-plan';
import { verifyResetResult } from './maintenance/reset-apply';
import {
  admitExternalRegexScope,
  admitWorkshopTavernSnapshotSize,
  encodeAdmittedWorkshopTavernSnapshot,
  isWorkshopTavernSnapshotCapacityError,
} from './snapshot-admission';
import {
  findWorldbook,
  inspectManagedWorldbook,
  isPrimaryWorldbookMissing,
  inventoryMaps,
  captureLocators,
  readCharacterWorldbook,
  inspectInstallationInventory,
  nameHolderEvidence,
  createSnapshotProjection,
  type capturedContentStatus,
  type Source,
  type CaptureRecord,
} from './inventory';
import {
  resolvePlanReplacements,
  type WorkshopTavernCoreCardSource,
} from './replacements';
import {
  planForVerification,
  verifiedEvidenceLookup,
  materializeApplySource,
  materializeApplyTarget,
} from './plan-materialization';
import {
  createApplyReadbackScope,
  normalizeApplyState,
  buildTargetState,
  buildCapacityCheckedMutations,
  regexMutationChangesState,
  scriptMutationChangesState,
  preflightMismatch,
  assertFinalReadbackMatchesTarget,
  type PreparedPlan,
  type PreparedRecord,
} from './readback';
import {
  WorkshopTavernFinalCaptureError,
  WorkshopTavernFinalSessionInvalidatedError,
  requestedPackageChanges,
  applyPersistenceEvidence,
  applyVerificationEvidence,
  capturedLedgerEvidence,
  safeFailureDiagnostic,
  failureEvidence,
  type MaintenanceVerificationEvidence,
  type SessionInvalidationReason,
} from './failure-diagnostic';

type BusinessAction = Extract<WorkshopTavernFrameMessage, {
  type:
    | 'capture-snapshot' | 'prepare-apply' | 'apply-prepared'
    | 'inspect-installations' | 'prepare-maintenance' | 'prepare-reset'
    | 'prepare-global-reset' | 'apply-maintenance';
}>;

const actionOperations = {
  'capture-snapshot': 'snapshot capture',
  'prepare-apply': 'apply preparation',
  'apply-prepared': 'prepared apply',
  'inspect-installations': 'installation inspection',
  'prepare-maintenance': 'maintenance preparation',
  'prepare-reset': 'reset preparation',
  'prepare-global-reset': 'global reset preparation',
  'apply-maintenance': 'prepared maintenance',
} as const satisfies Record<BusinessAction['type'], string>;

/** The two actions that hold the controller's single writer. */
function isMutationAction(type: WorkshopTavernFrameMessage['type']): type is 'apply-prepared' | 'apply-maintenance' {
  return type === 'apply-prepared' || type === 'apply-maintenance';
}

/** The one repair the frame may confirm. A new preparation replaces it. */
type PreparedRepair = Readonly<{ previewId: string; planHash: string }> & (
  | Readonly<{ kind: 'maintenance'; plan: MaintenanceRepairPlan; touchedWorldbooks: readonly string[] }>
  | Readonly<{ kind: 'reset'; plan: ResetRepairPlan }>
  | Readonly<{ kind: 'global-reset' }>
);

type InstallationRead = ResetRead & Readonly<{
  projected?: ReturnType<typeof projectInstallationInspection>;
}>;

type WorldbookCacheTarget = Readonly<{ name: string; expected: WorkshopTavernWorldbookProjection | null; ifAvailable?: boolean }>;

/** What one kind of repair supplies to the shared repair lifecycle. */
type RepairRun = Readonly<{
  /** Names the final read's own operation. */
  finalOperation: string;
  field: WorkshopTavernFailureDiagnostic['field'];
  /** Fresh durable facts checked against the plan; null when they no longer match. */
  preflight(): Effect.Effect<Readonly<{
    cacheTargets: readonly WorldbookCacheTarget[];
    persist(
      write: ReturnType<typeof createApplyWriter>['write'],
      stage: (diagnostic: WorkshopTavernFailureDiagnostic) => void,
    ): Effect.Effect<void, unknown>;
  }> | null, unknown>;
  readFinal(scope: HostOperationScope): Effect.Effect<InstallationRead, unknown>;
  verify(final: InstallationRead): void;
}>;

type InstallationReadOptions = Readonly<{
  touched?: readonly string[];
  inspect?: boolean;
  includeExtensions?: boolean;
  /**
   * Reads every Workshop book and the primary one, and goes on without what
   * cannot be read. Lists the gaps the plan already names, which are not
   * reported again.
   */
  reset?: readonly WorkshopTavernResetGap[];
}>;

/** The one read of a reset's facts: preparation, preflight and verification must compare like with like. */
const resetRead = (known: readonly WorkshopTavernResetGap[] = []): InstallationReadOptions => (
  { includeExtensions: true, reset: known }
);

/** How far one mutation got when it failed: its writes and the step it was in. */
type MutationProgress = Readonly<{
  writer: ReturnType<typeof createApplyWriter>;
  failureDiagnostic: WorkshopTavernFailureDiagnostic;
  finalVerificationReached: boolean;
  finalCaptureFailed: boolean;
}>;

/**
 * A failure one mutation classifies itself before the shared ladder: it ends
 * as `verification-failed` with its own diagnostic and, optionally, evidence.
 */
type MutationRefusal = Readonly<{
  diagnostic: WorkshopTavernFailureDiagnostic;
  verification?: MaintenanceVerificationEvidence;
  /** An expected refusal is not a host fault and is not reported. */
  expected: boolean;
}>;

/** Reports a failure the action goes on without, as its own step under the action's trace. */
function reportDegraded(
  scope: HostOperationScope, operation: string, error: unknown, fallback: WorkshopTavernFailureDiagnostic,
): void {
  scope.child(operation).fail(error, { diagnostic: safeFailureDiagnostic(error, fallback) });
}

type Emit = (message: WorkshopTavernHostMessage) => void;
type ImportWait = (signal: AbortSignal) => Effect.Effect<void>;
type HostMessageBody =
  WorkshopTavernHostMessage extends infer Message
    ? Message extends WorkshopTavernHostMessage
      ? Omit<Message, 'source' | 'channelId' | 'sessionNonce'>
      : never
    : never;

export type WorkshopTavernArtifactVerifier = Readonly<{
  verify(input: Parameters<WorkshopDymodTransportVerifier['verifyDecoded']>[0]): Effect.Effect<WorkshopDymodVerifiedTransport, unknown>;
}>;

/** Effect Kit's `TimerPort`, named through the host-operations kernel that this area depends on. */
type TimerPort = HostOperationScope['timers'];

type ControllerOptions = Readonly<{
  adapter: WorkshopTavernAdapter;
  artifactVerifier: WorkshopTavernArtifactVerifier;
  channelId: string;
  sessionNonce: string;
  releaseId: string;
  generation: number;
  createOpaqueId?: () => string;
  createInstallationId?: () => string;
  createRegexId?: () => string;
  createScriptId?: CreateScriptId;
  /**
   * The registered card source in-place replacements of built-in entries
   * read their originals from. Without it every built-in target's original
   * is unavailable and such a plan is refused before any write.
   */
  coreCardSource?: WorkshopTavernCoreCardSource;
  now?: () => number;
  /** The next durable capture covers invalidations raised by earlier writes. */
  onApplyReadbackStarted?: () => void;
  onApplySucceeded?: (
    capture: Pick<CaptureRecord, 'state' | 'managedWorldbook' | 'inventory'>,
  ) => Effect.Effect<void, unknown>;
  /** The page has the snapshot it asked for; the host can be read again. */
  onSnapshotCaptured?: (capture: Parameters<typeof capturedContentStatus>[0]) => void;
  /** Receives each failed operation once; tests observe reports through it. */
  reporter?: HostFailureReporter;
  /** Runs the controller's Effects; tests pass one with a virtual clock. */
  runner?: EffectRunner;
  /**
   * The clock of every host deadline the controller runs. Defaults to the
   * runner's clock, or the system's.
   */
  timers?: TimerPort;
  /** Optional test-only timing hook. Production callers leave it unset. */
  onBenchmarkStage?: (stage: WorkshopTavernBenchmarkStage) => void;
}>;

export type WorkshopTavernBenchmarkStage =
  | 'controller-verify-start'
  | 'controller-verify-end'
  | 'native-write-start'
  | 'native-write-end'
  | 'readback-start'
  | 'readback-end'
  | 'terminal'
  | 'chat-refresh-scheduled'
  | 'result-acknowledged';

type FullCapture = CaptureRecord & { snapshot: WorkshopTavernSnapshot; byteLength: number };

function retainCapture({ snapshot, byteLength: _length, ...capture }: FullCapture): CaptureRecord {
  const { snapshotId, installation, diagnostics } = snapshot;
  return { ...capture, snapshot: { snapshotId, installation, diagnostics } };
}

type ApplyOutcome =
  | Readonly<{
    kind: 'result';
    sourceSnapshotId: string;
    snapshotId: string;
    encode: (() => Uint8Array) | null;
  }>
  | Readonly<{
    kind: 'maintenance-result';
    previewId: string;
    inspection: WorkshopTavernInstallationInspectionV1;
  }>
  | Readonly<{
    kind: 'failure';
    code: Extract<WorkshopTavernHostMessage, { type: 'failure' }>['code'];
    partial: boolean;
    diagnostic?: WorkshopTavernFailureDiagnostic;
    evidence: WorkshopTavernFailureEvidence;
  }>;

/** Changes nothing: the writer only has Tavern Helper load the stored collection. */
function unchangedScriptMutation(
  capture: WorkshopTavernCharacterScriptCapture,
): WorkshopTavernCharacterScriptMutation {
  return Object.freeze({
    target: capture.target,
    expectedRawTrees: capture.rawTrees,
    removals: Object.freeze([]),
    updates: Object.freeze([]),
  });
}

function verifiedRegistryAuthorityIsCurrent(
  authority: WorkshopDymodVerifiedRegistryAuthority,
  now: () => number,
): boolean {
  let observedAt: number;
  try {
    observedAt = now();
  } catch {
    // A clock that cannot be read confirms no authority.
    return false;
  }
  return Number.isSafeInteger(observedAt)
    && Number.isSafeInteger(authority.validFromEpochMilliseconds)
    && Number.isSafeInteger(authority.expiresAtEpochMilliseconds)
    && authority.validFromEpochMilliseconds < authority.expiresAtEpochMilliseconds
    && authority.validFromEpochMilliseconds <= observedAt
    && observedAt < authority.expiresAtEpochMilliseconds;
}

function randomToken(): string {
  return `id_${createRandomHexToken(18)}`;
}

function maintenanceUnavailable(): WorkshopTavernMaintenanceRejection {
  return new WorkshopTavernMaintenanceRejection('host-incompatible', {
    stage: 'installation-maintenance',
    reason: 'host-capability-unavailable',
  }, 'Workshop installation maintenance is unavailable');
}

/** Every failure of `effect` as a result, thrown ones included: one settled read of `Promise.allSettled`. */
function settle<A>(effect: Effect.Effect<A, unknown>): Effect.Effect<Result.Result<A, unknown>> {
  return Effect.result(thrownAsFailure(effect));
}

export class WorkshopTavernController {
  readonly #adapter: WorkshopTavernAdapter;
  readonly #artifactVerifier: WorkshopTavernArtifactVerifier;
  readonly #channelId: string;
  readonly #sessionNonce: string;
  readonly #releaseId: string;
  readonly #generation: number;
  readonly #createOpaqueId: () => string;
  readonly #createInstallationId: () => string;
  readonly #createRegexId: () => string;
  readonly #createScriptId: CreateScriptId;
  readonly #coreCardSource: WorkshopTavernCoreCardSource | null;
  readonly #now: () => number;
  readonly #onApplyReadbackStarted: () => void;
  readonly #onApplySucceeded: NonNullable<ControllerOptions['onApplySucceeded']>;
  readonly #onSnapshotCaptured: NonNullable<ControllerOptions['onSnapshotCaptured']>;
  readonly #reporter: HostFailureReporter;
  readonly #notices = createDegradationNotices();
  readonly #timers: TimerPort | undefined;
  readonly #onBenchmarkStage: NonNullable<ControllerOptions['onBenchmarkStage']>;
  readonly #runner: EffectRunner;
  #capture: CaptureRecord | null = null;
  #prepared: (PreparedRecord & { writeWorldbooks: ReadonlySet<string> }) | null = null;
  #maintenanceHandles: MaintenanceHandleTable | null = null;
  #preparedRepair: PreparedRepair | null = null;
  #sessionCharacterId: string | null = null;
  #closed = false;
  #actionEpoch = 0;
  /** Completes once every action queued so far has settled; never fails. */
  #actionQueue: Effect.Effect<void> = Effect.void;
  #pendingActionCount = 0;
  #activeApplyActionId: string | null = null;
  #activeApplyMutating = false;
  #activeImportWait?: ImportWait;
  readonly #closedSignal = new AbortController();
  #dismissedResultId: string | null = null;
  #pendingSessionInvalidation: SessionInvalidationReason | null = null;
  /**
   * The latest mutation's terminal. A verified snapshot can be replayed until
   * its ACK. Keep the consumed identity until the next mutation to reject a
   * duplicate without executing another write.
   */
  #lastOutcome: Readonly<{ actionId: string; outcome: ApplyOutcome }> | null = null;
  /**
   * Set when a script write ended with an unknown outcome: persistence can
   * then hold a collection Tavern Helper never loaded. Captures compare
   * Helper's collection with the stored one and report a difference, and an
   * apply has Helper load what is stored. Cleared once a capture or a script
   * write confirms that Helper runs the stored collection.
   */
  #scriptActivationUnconfirmed = false;
  /**
   * Chat changes the host reported. An apply re-renders the chat only when
   * none arrived while it ran, so the chat it refreshes is the one it started in.
   */
  #chatChanges = 0;
  /** Running business actions; ending one releases its pending host reads. */
  readonly #actionScopes = new Set<HostOperationScope>();

  constructor(options: ControllerOptions) {
    this.#adapter = options.adapter;
    this.#artifactVerifier = options.artifactVerifier;
    this.#channelId = options.channelId;
    this.#sessionNonce = options.sessionNonce;
    this.#releaseId = options.releaseId;
    this.#generation = options.generation;
    this.#createOpaqueId = options.createOpaqueId ?? randomToken;
    this.#createInstallationId = options.createInstallationId ?? uuidv4;
    this.#createRegexId = options.createRegexId ?? uuidv4;
    this.#createScriptId = options.createScriptId ?? deriveScriptId;
    this.#coreCardSource = options.coreCardSource ?? null;
    this.#now = options.now ?? Date.now;
    this.#onApplyReadbackStarted = options.onApplyReadbackStarted ?? (() => undefined);
    this.#onApplySucceeded = options.onApplySucceeded ?? (() => Effect.void);
    this.#onSnapshotCaptured = options.onSnapshotCaptured ?? (() => undefined);
    this.#reporter = options.reporter ?? workshopTavernFailureReporter;
    this.#runner = options.runner ?? (options.timers === undefined ? liveRunner : runnerOnTimers(options.timers));
    this.#timers = options.timers ?? (options.runner === undefined ? undefined : runnerTimers(options.runner));
    this.#onBenchmarkStage = options.onBenchmarkStage ?? (() => undefined);
  }

  #benchmarkStage(stage: WorkshopTavernBenchmarkStage): void {
    this.#onBenchmarkStage(stage);
  }

  /** A user dismissal ends the import wait but still owes the verified chat its repaint. */
  onModalDismissed(): void {
    const last = this.#lastOutcome;
    if (!this.#closed && last?.outcome.kind === 'result' && last.outcome.encode === null) {
      this.#dismissedResultId = last.actionId;
    }
  }

  invalidate(): void {
    this.#closed = true;
    this.#closedSignal.abort();
    // A verified result can still be handing its replay writer to the host.
    if (!this.#activeApplyMutating) this.#lastOutcome = null;
    this.#actionEpoch += 1;
    this.#capture = null;
    this.#prepared = null;
    this.#clearMaintenance();
    this.#endActions('session-invalid');
  }

  /** Whether this controller answers the installation maintenance commands. */
  get installationMaintenance(): boolean {
    return this.#adapter.installationMaintenance !== null;
  }

  /** Whether this controller answers the independent current-card reset. */
  get installationReset(): boolean {
    return this.installationMaintenance;
  }

  /**
   * What every reader of a `ready` message knows. The host's offer sends only
   * these, which keeps it decodable by frames older than the reset flags; the
   * handshake reply adds those.
   */
  get capabilities() {
    return {
      captureSnapshot: true,
      prepareApply: true,
      applyPrepared: true,
      transferableArtifacts: true,
      transferableSnapshots: true,
      pageOwnedChrome: true,
      installationMaintenance: this.installationMaintenance,
    } as const;
  }

  get installationGlobalReset(): boolean {
    return this.#adapter.installationGlobalReset;
  }

  #clearMaintenance(): void {
    this.#maintenanceHandles = null;
    this.#preparedRepair = null;
  }

  /** Includes a timed-out write that may still finish after its failure was delivered. */
  whenIdle(): Promise<void> {
    return runPromise(this.#actionQueue, { runner: this.#runner });
  }

  /**
   * A cancelled or closed session no longer needs its running actions or their
   * pending reads. While an apply mutates, it continues so its outcome stays known.
   */
  #endActions(ending: HostOperationEnding): void {
    if (this.#activeApplyMutating) return;
    for (const scope of this.#actionScopes) scope.end(ending);
  }

  #operation(operation: string, actionId?: string): HostOperationScope {
    return createHostOperationScope({
      operation,
      ...(actionId === undefined ? {} : { actionId }),
      ...(this.#timers === undefined ? {} : { timers: this.#timers }),
      reporter: this.#reporter,
    });
  }

  /** Starts background work of this controller: a post-apply refresh or reload, as its own operation. */
  #runDetached(operation: string, actionId: string, work: Effect.Effect<void, unknown>): Effect.Effect<void> {
    const scope = this.#operation(operation, actionId);
    // The kernel completes, ends or fails the operation and reports it; it never rejects.
    // It starts before the action continues, as the result it follows is emitted next.
    return Effect.forkDetach(
      hostCall(() => runHostOperation(scope, () => runPromise(work, { runner: this.#runner }))),
      { startImmediately: true },
    ).pipe(Effect.asVoid);
  }

  pinCurrentCharacter(emit: Emit): Promise<void> {
    return runPromise(this.#pinCurrentCharacter(emit), { runner: this.#runner });
  }

  readonly #pinCurrentCharacter = Effect.fn('tavern.controller.pin-character')(function* (
    this: WorkshopTavernController,
    emit: Emit,
  ): Effect.fn.Return<void> {
    if (this.#closed || this.#sessionCharacterId !== null) return;
    const read = yield* this.#readCharacterUnlessClosed('character pinning', () => !this.#closed);
    if (read === null) return;
    if ('failed' in read) {
      this.#invalidateForCharacterChange(emit);
      return;
    }
    this.#sessionCharacterId = read.characterId;
  });

  handleCharacterChange(emit: Emit): Promise<void> {
    this.#chatChanges += 1;
    return runPromise(this.#validateCharacter(emit), { runner: this.#runner });
  }

  readonly #validateCharacter = Effect.fn('tavern.controller.validate-character')(function* (
    this: WorkshopTavernController,
    emit: Emit,
  ): Effect.fn.Return<void> {
    if (this.#closed) return;
    const pinned = this.#sessionCharacterId;
    if (pinned === null) {
      yield* this.#pinCurrentCharacter(emit);
      return;
    }
    const stillCurrent = () => !this.#closed && this.#sessionCharacterId === pinned;
    const read = yield* this.#readCharacterUnlessClosed('character change validation', stillCurrent);
    if (read === null) return;
    if ('failed' in read || read.characterId !== pinned) this.#invalidateForCharacterChange(emit);
  });

  /**
   * A failure is reported only while the session it would invalidate is still
   * current; one that settles after the session closed is that closure's effect.
   */
  readonly #readCharacterUnlessClosed = Effect.fn('tavern.controller.read-character')(function* (
    this: WorkshopTavernController,
    operation: 'character pinning' | 'character change validation',
    stillCurrent: () => boolean,
  ): Effect.fn.Return<Readonly<{ characterId: string } | { failed: true }> | null> {
    const scope = this.#operation(operation);
    const read = yield* settle(Effect.suspend(() => this.#adapter.getCurrentCharacterId()));
    if (!stillCurrent()) {
      scope.end('session-invalid');
      return null;
    }
    if (Result.isFailure(read)) {
      scope.fail(read.failure);
      return { failed: true };
    }
    scope.end();
    return { characterId: read.success };
  });

  handle(
    message: WorkshopTavernFrameMessage,
    emit: Emit,
    importSettled?: ImportWait,
  ): Promise<void> {
    if (
      message.channelId !== this.#channelId
      || message.sessionNonce !== this.#sessionNonce
    ) {
      return Promise.resolve();
    }
    if (message.type === 'cancel') {
      this.#cancel(message, emit);
      return Promise.resolve();
    }
    const isBusinessAction = Object.hasOwn(actionOperations, message.type);
    if (isBusinessAction && this.#activeApplyActionId !== null) {
      this.#emitFailure(emit, message.actionId, 'busy', false);
      return Promise.resolve();
    }
    if (isMutationAction(message.type)) {
      if (this.#pendingActionCount !== 0) {
        this.#emitFailure(emit, message.actionId, 'busy', false);
        return Promise.resolve();
      }
      this.#activeApplyActionId = message.actionId;
      this.#activeImportWait = importSettled;
      this.#activeApplyMutating = false;
    }
    const actionEpoch = this.#actionEpoch;
    this.#pendingActionCount += 1;
    const previous = this.#actionQueue;
    // The queue moves on before this action starts: an action runs at once
    // when nothing is queued, and a message it emits may queue the next one.
    const settled = Latch.makeUnsafe(false);
    this.#actionQueue = settled.await;
    const action = previous.pipe(
      Effect.andThen(Effect.suspend(() => this.#handleMessage(message, emit, actionEpoch))),
      Effect.ensuring(Effect.sync(() => {
        if (
          isMutationAction(message.type)
          && this.#activeApplyActionId === message.actionId
        ) {
          this.#activeApplyActionId = null;
          this.#activeImportWait = undefined;
          if (this.#closed) this.#lastOutcome = null;
          this.#activeApplyMutating = false;
        }
        this.#pendingActionCount -= 1;
        this.#emitPendingSessionInvalidation(emit);
      })),
      // The queue only orders actions; this action's failure reaches its caller.
      Effect.ensuring(Latch.open(settled)),
    );
    return runPromise(action, { runner: this.#runner });
  }

  readonly #handleMessage = Effect.fn('tavern.controller.handle-message')(function* (
    this: WorkshopTavernController,
    message: WorkshopTavernFrameMessage,
    emit: Emit,
    actionEpoch: number,
  ): Effect.fn.Return<void, unknown> {
    if (this.#closed) {
      this.#emitFailure(emit, message.actionId, 'session-invalid', false);
      return;
    }
    if (!this.#isActionCurrent(actionEpoch)) {
      this.#emitFailure(emit, message.actionId, 'cancelled', false);
      return;
    }
    switch (message.type) {
      case 'handshake':
        yield* this.#pinCurrentCharacter(emit);
        if (this.#closed) return;
        this.#emit(emit, {
          type: 'ready',
          actionId: message.actionId,
          releaseId: this.#releaseId,
          generation: this.#generation,
          capabilities: {
            ...this.capabilities,
            ...(this.installationReset ? { installationReset: true as const } : {}),
            ...(this.installationGlobalReset ? { installationGlobalReset: true as const } : {}),
          },
        });
        return;
      case 'capture-snapshot':
      case 'prepare-apply':
      case 'apply-prepared':
      case 'inspect-installations':
      case 'prepare-maintenance':
      case 'prepare-reset':
      case 'prepare-global-reset':
      case 'apply-maintenance':
        yield* this.#runAction(message, emit, actionEpoch);
        return;
      case 'cancel':
        return;
      case 'dismiss-modal':
        return;
    }
  });

  /**
   * Runs one business action as an operation traced by its action ID. The
   * action reports its own failure through the scope; anything it leaves
   * running when it settles is released.
   */
  #runAction(message: BusinessAction, emit: Emit, actionEpoch: number): Effect.Effect<void, unknown> {
    return Effect.acquireUseRelease(
      Effect.sync(() => {
        const scope = this.#operation(actionOperations[message.type], message.actionId);
        this.#actionScopes.add(scope);
        return scope;
      }),
      (scope) => {
        switch (message.type) {
          case 'capture-snapshot':
            return this.#captureSnapshot(scope, message, emit, actionEpoch);
          case 'prepare-apply':
            return this.#prepare(scope, message, emit, actionEpoch);
          case 'apply-prepared':
            return this.#apply(scope, message, emit, actionEpoch);
          case 'inspect-installations':
            return this.#inspectInstallations(scope, message, emit, actionEpoch);
          case 'prepare-maintenance':
            return this.#prepareMaintenance(scope, message, emit, actionEpoch);
          case 'prepare-reset':
            return this.#prepareReset(scope, message, emit, actionEpoch);
          case 'prepare-global-reset':
            return this.#prepareGlobalReset(scope, message, emit, actionEpoch);
          case 'apply-maintenance':
            return this.#applyMaintenance(scope, message, emit, actionEpoch);
        }
      },
      (scope) => Effect.sync(() => {
        this.#actionScopes.delete(scope);
        scope.end();
      }),
    );
  }

  /** Ends an action that stopped because its session closed or it was cancelled. */
  #endStale(scope: HostOperationScope): Extract<WorkshopTavernHostMessage, { type: 'failure' }>['code'] {
    const code = this.#closed ? 'session-invalid' : 'cancelled';
    scope.end(code);
    return code;
  }

  #cancel(
    message: Extract<WorkshopTavernFrameMessage, { type: 'cancel' }>,
    emit: Emit,
  ): void {
    if (this.#closed) {
      this.#emitFailure(emit, message.actionId, 'session-invalid', false);
      return;
    }
    if (this.#activeApplyActionId !== null && this.#activeApplyMutating) {
      this.#emitFailure(emit, message.actionId, 'busy', false);
      return;
    }
    this.#actionEpoch += 1;
    this.#prepared = null;
    this.#clearMaintenance();
    this.#endActions('cancelled');
    // The cancelled preflight is still unwinding on the queue. A new capture can queue behind it.
    this.#activeApplyActionId = null;
    this.#emitFailure(emit, message.actionId, 'cancelled', false);
  }

  #isActionCurrent(actionEpoch: number): boolean {
    return !this.#closed && this.#actionEpoch === actionEpoch;
  }

  /**
   * A preview may show the current Tavern session. Apply preflight and final
   * readback stay durable. After an apply finds the observed state stale, or
   * may have written part of its target, the loaded session can differ from
   * persistence: a write whose reply was lost is stored but not loaded. Later
   * previews read persistence until another apply outcome replaces it, so a
   * confirmed change is not planned again and a loaded edit that persistence
   * lacks is refused rather than overwritten. They also read it while Helper
   * may not run the stored scripts, which only a durable capture compares.
   */
  #previewFreshness(): WorkshopTavernReadFreshness {
    const outcome = this.#lastOutcome?.outcome;
    return this.#scriptActivationUnconfirmed
      || (outcome?.kind === 'failure' && (outcome.code === 'stale' || outcome.partial))
      ? 'durable'
      : 'session';
  }

  #recordOutcome(actionId: string, outcome: ApplyOutcome): void {
    this.#lastOutcome = { actionId, outcome };
  }

  /** Capture the encoder before the host transfers the result. It survives session invalidation. */
  resultWriter(actionId: string): () => Uint8Array {
    const outcome = this.#outcomeOf(actionId);
    if (outcome?.kind !== 'result' || !outcome.encode) throw new TypeError('No pending Tavern result');
    return outcome.encode;
  }

  /** Keep the consumed action identity, but release the replay tree at the matching ACK. */
  acknowledgeResult(actionId: string): void {
    const outcome = this.#outcomeOf(actionId);
    if (outcome?.kind === 'result' && outcome.encode !== null) {
      // The next plan still needs the host capture matching the imported snapshot.
      this.#recordOutcome(actionId, { ...outcome, encode: null });
      this.#benchmarkStage('result-acknowledged');
    }
  }

  #outcomeOf(actionId: string): ApplyOutcome | undefined {
    return this.#lastOutcome?.actionId === actionId ? this.#lastOutcome.outcome : undefined;
  }

  /**
   * Opens a read scope for one capture or inspection. Ending `scope` closes
   * it, and so does the read's end, however it ends.
   */
  #withReadScope<A>(
    scope: HostOperationScope,
    freshness: WorkshopTavernReadFreshness,
    read: (reader: ReturnType<WorkshopTavernAdapter['createReadScope']>) => Effect.Effect<A, unknown>,
    bindingReadback?: object,
  ): Effect.Effect<A, unknown> {
    return Effect.acquireUseRelease(
      Effect.try({
        try: () => {
          scope.throwIfEnded();
          const reader = this.#adapter.createReadScope(bindingReadback ? { freshness, bindingReadback } : { freshness });
          return { reader, withdraw: scope.defer(() => reader.close()) };
        },
        catch: (error) => error,
      }),
      ({ reader }) => thrownAsFailure(Effect.suspend(() => read(reader))),
      ({ reader, withdraw }) => Effect.sync(() => {
        withdraw();
        reader.close();
      }),
    );
  }

  /** One capture's reads belong to `scope`; ending it closes them. */
  #captureCurrent(
    scope: HostOperationScope,
    installationHint?: string,
    options: {
      freshness?: WorkshopTavernReadFreshness;
      preflightWrites?: ReadonlySet<string>;
      bindingReadback?: object;
      snapshotLengths?: CanonicalJsonStringLengths;
    } = {},
  ): Effect.Effect<FullCapture, unknown> {
    return this.#withReadScope(
      scope,
      options.freshness ?? 'durable',
      (reader) => this.#captureFrom(
        reader, installationHint, this.#scriptActivationUnconfirmed, options.preflightWrites, options.snapshotLengths,
      ),
      options.bindingReadback,
    ).pipe(Effect.tap((capture) => Effect.sync(() => {
      if (capture.characterScriptCapture?.activeMatchesStored === true) this.#scriptActivationUnconfirmed = false;
    })));
  }

  readonly #captureFrom = Effect.fn('tavern.controller.capture')(function* (
    this: WorkshopTavernController,
    reader: ReturnType<WorkshopTavernAdapter['createReadScope']>,
    installationHint?: string,
    compareActiveScripts = false,
    preflightWrites?: ReadonlySet<string>,
    snapshotLengths?: CanonicalJsonStringLengths,
  ): Effect.fn.Return<FullCapture, unknown> {
    const scan = yield* reader.scanOwnership();
    if (
      this.#sessionCharacterId === null
      || scan.characterId !== this.#sessionCharacterId
    ) {
      return yield* Effect.fail(new WorkshopTavernHostError('character-changed', 'Workshop Tavern session character changed'));
    }
    const ownership = inspectManagedWorldbook(scan);
    const managedName = ownership.managed?.name;
    const projectedWorldbookNames = new Set<string>();
    const primaryWorldbookMissing = isPrimaryWorldbookMissing(scan, managedName);
    if (scan.bindings.primary !== null && !primaryWorldbookMissing) {
      projectedWorldbookNames.add(scan.bindings.primary);
    }
    if (managedName !== undefined) {
      projectedWorldbookNames.add(managedName);
    }
    for (const name of projectedWorldbookNames) {
      if (!scan.worldbookNames.includes(name)) {
        return yield* Effect.fail(new WorkshopTavernAdapterError({
          stage: 'content-projection',
          field: 'worldbook',
          reason: 'worldbook-missing',
        }));
      }
    }
    let scriptsUnreadable = false;
    const [
      worldbooks,
      characterRegexCapture,
      characterScriptCapture,
      optionalCaptures,
    ] = yield* Effect.all([
      Effect.all([...projectedWorldbookNames].map(
        (name) => readCharacterWorldbook(reader, name, managedName, preflightWrites?.has(name)),
      ), { concurrency: 'unbounded' }),
      reader.captureCharacterRegexes(),
      // Required content when the host can install scripts, like character Regex.
      // A collection no one can read only turns script features off.
      reader.captureCharacterScripts(compareActiveScripts ? { compareActive: true } : undefined).pipe(
        Effect.catch((error) => {
          if (
            error instanceof WorkshopTavernAdapterError
            && error.diagnostic.field === 'character-scripts'
            && error.diagnostic.reason === 'schema-invalid'
          ) {
            scriptsUnreadable = true;
            return Effect.succeed(null);
          }
          return Effect.fail(error);
        }),
      ),
      Effect.all([
        preflightWrites ? Effect.succeed(null) : settle(reader.readGlobalRegexes()),
        preflightWrites ? Effect.succeed(null) : settle(reader.readPresetRegexes()),
        reader.readEnvironment(),
      ], { concurrency: 'unbounded' }),
    ], { concurrency: 'unbounded' });
    const managedBook = worldbooks.find(({ name }) => name === managedName);
    if (managedBook && new Set(managedBook.entries.map(({ uid }) => uid)).size !== managedBook.entries.length) {
      return yield* Effect.fail(new WorkshopTavernAdapterError(
        { stage: 'content-projection', field: 'worldbook', reason: 'worldbook-entry-invalid' },
        { cause: new TypeError('Managed Worldbook contains duplicate entry UIDs') },
      ));
    }
    const [globalRegexCapture, presetRegexCapture, { environment, coverage: environmentCoverage }] =
      optionalCaptures;
    if (
      characterRegexCapture.target.avatar !== scan.characterId
      || (characterScriptCapture !== null
        && characterScriptCapture.target.avatar !== scan.characterId)
    ) {
      return yield* Effect.fail(new WorkshopTavernHostError('character-changed', 'Workshop Tavern session character changed'));
    }
    const regexes = characterRegexCapture.regexes;
    // Only the primary book may leave entries out; the managed book is read whole.
    const primaryWorldbook = worldbooks.find(({ name }) => name === scan.bindings.primary);
    let state: CapturedWorkshopTavernState = Object.freeze({
      ...scan,
      worldbooks: Object.freeze(worldbooks),
      regexes: Object.freeze(regexes),
      externalRegexes: Object.freeze([]),
      unusableItems: Object.freeze([
        ...(primaryWorldbook?.unusableItems ?? []).map((item) => (
          Object.freeze({ ...item, scope: 'primaryWorldbook' as const })
        )),
        ...characterRegexCapture.unusableItems.map((item) => (
          Object.freeze({ ...item, scope: 'characterRegexes' as const })
        )),
      ]),
      scriptTrees: characterScriptCapture?.trees ?? Object.freeze([]),
      scriptIds: characterScriptCapture === null ? [] : collectTavernHelperScriptIdsV1(characterScriptCapture.rawTrees),
      environment,
      coverage: Object.freeze({
        primaryWorldbook: true,
        managedWorldbooks: true,
        characterRegexes: true,
        globalRegexes: false,
        presetRegexes: false,
        runtime: environmentCoverage.runtime,
        extensions: environmentCoverage.extensions,
        regexExecution: environmentCoverage.regexExecution,
        characterScripts: characterScriptCapture !== null,
        scriptExecution: environmentCoverage.scriptExecution,
      }),
    });
    const diagnostics: WorkshopTavernSnapshotKnownNoticeV1[] = [...ownership.diagnostics];
    if (scriptsUnreadable) diagnostics.push({ code: 'third-party-scripts-unreadable' });
    if (characterScriptCapture?.activeMatchesStored === false) diagnostics.push({ code: 'script-activation-unconfirmed' });
    if (primaryWorldbookMissing) diagnostics.push({ code: 'primary-worldbook-missing' });
    let blocked = ownership.ownershipBlocked;
    const inventory = ownership.managed ? inventoryMaps(ownership.managed.ledger) : null;
    const locators = captureLocators(state, primaryWorldbook, managedBook, inventory);
    if (ownership.managed && inventory) {
      const finding = inspectInstallationInventory(state, managedBook, inventory, locators.scripts, ownership.managed.bound);
      if (finding) {
        diagnostics.push(finding);
        if (finding.code === 'installation-drift') blocked = true;
      }
    }
    const installationId = ownership.managed?.binding.installationId
      ?? installationHint
      ?? this.#createInstallationId();
    const expectedRevision = ownership.managed?.ledger.revision ?? 0;
    const targetName = workshopTavernWorldbookName(installationId);
    if (
      ownership.managed === null
      && state.worldbookNames.includes(targetName)
    ) {
      // The name this installation would take already belongs to a book that does not prove it.
      const holder = scan.ownershipWorldbooks.find(({ name }) => name === targetName);
      diagnostics.push({
        code: 'ownership-ambiguous',
        ...(holder && { ownership: { candidates: [nameHolderEvidence(holder, scan)], omittedCandidateCount: 0 } }),
      });
      blocked = true;
    }
    const sources = new Map<string, Source>();
    // Reuse v6's open notice and common locator fields; script details never
    // change the snapshot schema or displace required ownership diagnostics.
    const remainingNotices = WORKSHOP_TAVERN_PROTOCOL_LIMITS.diagnostics - diagnostics.length;
    for (const item of (characterScriptCapture?.unusableItems ?? []).slice(0, remainingNotices)) {
      diagnostics.push({ code: 'third-party-scripts-unreadable', ...item });
    }
    const snapshotId = this.#createOpaqueId();
    let snapshot = createSnapshotProjection(
      state,
      ownership.managed,
      inventory,
      snapshotId,
      sources,
      this.#createOpaqueId,
      diagnostics,
      locators.scripts,
    );
    let byteLength = admitWorkshopTavernSnapshotSize(snapshot, 'snapshot-encoding', snapshotLengths);
    // Admit each optional scope whole, unusable items included, only after
    // required content: a covered scope is accounted for item by item. The
    // snapshot and CAS read set must describe the same captured coverage.
    for (const [coverageKey, result] of [
      ['globalRegexes', globalRegexCapture],
      ['presetRegexes', presetRegexCapture],
    ] as const) {
      if (result === null) continue;
      if (Result.isFailure(result)) {
        // Another extension's Regexes are optional: the snapshot states that this scope is not covered.
        this.#notices.warn(coverageKey, 'Other Regexes cannot be read', {
          reason: readHostFailureReason(result.failure), scope: coverageKey,
        });
        continue;
      }
      this.#notices.changed(coverageKey, null);
      const external = [...result.success.locators];
      const unusable = result.success.unusableItems.map(item => ({ ...item, scope: coverageKey }));
      const length = admitExternalRegexScope(snapshot, byteLength, external, unusable, snapshotLengths);
      if (length === null) continue;
      byteLength = length;
      snapshot = {
        ...snapshot,
        externalRegexes: [...snapshot.externalRegexes, ...external],
        unusableItems: [...snapshot.unusableItems, ...unusable],
        coverage: { ...snapshot.coverage, [coverageKey]: true },
      };
    }
    state = Object.freeze({
      ...state,
      externalRegexes: Object.freeze(snapshot.externalRegexes),
      unusableItems: Object.freeze(snapshot.unusableItems),
      coverage: Object.freeze(snapshot.coverage),
    });
    return {
      state,
      characterRegexCapture,
      characterScriptCapture,
      snapshot,
      byteLength,
      characterId: state.characterId,
      installationId,
      expectedRevision,
      managedWorldbook: ownership.managed,
      inventory,
      locators,
      sources,
      blocked,
    };
  }, thrownAsFailure);

  /**
   * The read that decides a mutation's outcome. It runs only after every
   * host write finished, so a read that fails says nothing about the saved
   * state. While the session is current it gets one more read through the same
   * path, never another write: the second read either verifies the target,
   * finds drift, or fails again and leaves the mutation written but
   * unverified. The first failure is reported once the second read settles:
   * as recovered when it succeeded, otherwise inside the terminal failure, so
   * one action reports a stalled read once.
   */
  #readFinal<Value>(
    scope: HostOperationScope,
    target: Readonly<{ operation: string; field: WorkshopTavernFailureDiagnostic['field'] }>,
    actionEpoch: number,
    writes: readonly ApplyWriteRecord[],
    read: (scope: HostOperationScope) => Effect.Effect<Value, unknown>,
  ): Effect.Effect<Value, unknown> {
    return Effect.gen({ self: this }, function* () {
      const first = scope.child(target.operation);
      const firstRead = yield* settle(Effect.suspend(() => read(first)));
      // Releases what a failed read still owns before the next read starts.
      first.end();
      if (Result.isSuccess(firstRead)) return firstRead.success;
      const firstFailure = firstRead.failure;
      if (!this.#isActionCurrent(actionEpoch)) {
        return yield* Effect.fail(new WorkshopTavernFinalCaptureError(firstFailure));
      }
      const diagnostic = safeFailureDiagnostic(
        firstFailure,
        { stage: 'apply-final-verification', field: target.field },
        false,
      );
      const result = yield* thrownAsFailure(Effect.suspend(() => read(scope))).pipe(
        Effect.mapError((cause) => new WorkshopTavernFinalCaptureError(
          cause,
          Object.freeze({ diagnostic, ...readHostFailureEvidence(firstFailure) }),
        )),
      );
      const persistence = applyPersistenceEvidence(writes, true);
      // An ended read can still report the failure it ended with.
      first.fail(firstFailure, {
        diagnostic,
        partial: true,
        persistence,
        outcome: workshopTavernWriteOutcome(persistence.completion),
        verification: applyVerificationEvidence(firstFailure, true, true),
        recovery: 'readback-recovered',
      });
      return result;
    }).pipe(thrownAsFailure);
  }

  readonly #captureSnapshot = Effect.fn('tavern.controller.capture-snapshot')(function* (
    this: WorkshopTavernController,
    action: HostOperationScope,
    message: Extract<WorkshopTavernFrameMessage, {
      type: 'capture-snapshot';
    }>,
    emit: Emit,
    actionEpoch: number,
  ): Effect.fn.Return<void> {
    const captured = yield* settle(Effect.gen({ self: this }, function* () {
      yield* this.#pinCurrentCharacter(emit);
      if (!this.#isActionCurrent(actionEpoch)) return null;
      const capture = yield* this.#captureCurrent(action, undefined, { freshness: this.#previewFreshness() });
      if (!this.#isActionCurrent(actionEpoch)) return null;
      const { bytes: snapshotBytes } = encodeAdmittedWorkshopTavernSnapshot(capture.snapshot, capture.byteLength);
      this.#capture = retainCapture(capture);
      this.#prepared = null;
      this.#emit(emit, {
        type: 'snapshot',
        actionId: message.actionId,
        snapshotId: capture.snapshot.snapshotId,
        snapshotBytes,
      });
      this.#onSnapshotCaptured(capture);
      return capture;
    }));
    if (Result.isSuccess(captured)) {
      if (captured.success === null) this.#emitFailure(emit, message.actionId, this.#endStale(action), false);
      return;
    }
    const error = captured.failure;
    if (!this.#isActionCurrent(actionEpoch)) {
      this.#emitFailure(emit, message.actionId, this.#endStale(action), false);
      return;
    }
    const diagnostic = safeFailureDiagnostic(error, { stage: 'content-projection' });
    // The failed capture produced no Ledger, which is not an empty installation.
    const ledger = capturedLedgerEvidence(null);
    const { diagnostics, wire } = failureEvidence({ error, ledger });
    if (!isWorkshopTavernLocalStateRefusal(diagnostic)) action.fail(error, { diagnostic, partial: false, ...diagnostics });
    this.#emitFailure(emit, message.actionId, 'host-incompatible', false, diagnostic, wire);
  });

  readonly #prepare = Effect.fn('tavern.controller.prepare')(function* (
    this: WorkshopTavernController,
    action: HostOperationScope,
    message: Extract<WorkshopTavernFrameMessage, {
      type: 'prepare-apply';
    }>,
    emit: Emit,
    actionEpoch: number,
  ): Effect.fn.Return<void> {
    let failureDiagnostic: WorkshopTavernFailureDiagnostic = {
      stage: 'action-input',
      field: 'plan',
    };
    const prepared = yield* settle(Effect.gen({ self: this }, function* () {
      const capture = this.#capture;
      if (!capture) {
        return yield* Effect.fail(new WorkshopTavernHostError('snapshot-unavailable', 'Snapshot is unavailable'));
      }
      const { plan } = message;
      failureDiagnostic = { stage: 'plan-validation', field: 'plan' };
      const verificationPlan = planForVerification(capture, plan);
      failureDiagnostic = {
        stage: 'artifact-verification',
        field: 'artifacts',
      };
      this.#benchmarkStage('controller-verify-start');
      const verification = yield* this.#artifactVerifier.verify({ ...message, plan: verificationPlan });
      failureDiagnostic = {
        stage: 'target-materialization',
        field: 'plan',
      };
      const evidence = verifiedEvidenceLookup(verification);
      const source = materializeApplySource(capture, plan, evidence, verification.removalSources);
      // Every replacement is re-derived from verified material before the
      // target is materialized, so a refusal precedes any write.
      failureDiagnostic = { stage: 'target-materialization', field: 'replacements' };
      const replacements = yield* resolvePlanReplacements({
        capture,
        plan,
        evidence,
        coreCardSource: this.#coreCardSource,
        verification,
        rewritesWorldbookEntries: this.#adapter.rewritesWorldbookEntries === true,
      });
      failureDiagnostic = { stage: 'target-materialization', field: 'plan' };
      const target = materializeApplyTarget(
        capture,
        plan,
        source,
        evidence,
        this.#createRegexId,
        this.#createScriptId,
        replacements,
      );
      const { coreTargets } = replacements;
      const scope = createApplyReadbackScope(capture, plan, source, target, coreTargets);
      const written = new Set(coreTargets.filter(item => item.written !== null).map(item => item.key));
      const planHash = yield* applyHash(plan, target, written);
      if (!this.#isActionCurrent(actionEpoch)) return false;
      const previewId = this.#createOpaqueId();
      const preparedPlan: PreparedPlan = {
        previewId,
        capture,
        plan,
        registry: verification.registry,
        source,
        target,
        coreTargets,
        planHash,
      };
      const sourceState = normalizeApplyState(capture, scope);
      const preparedRecord: PreparedRecord = {
        ...preparedPlan,
        scope,
        sourceState,
        targetState: buildTargetState(preparedPlan, sourceState, scope),
        // Released with this record: by a new preparation, a reset or the apply's writes.
        snapshotLengths: new CanonicalJsonStringLengths(),
      };
      // Preflight rereads both books. Only a possible write needs a second
      // representation containing the host's unmodeled fields.
      const { primaryWrites } = buildCapacityCheckedMutations(preparedRecord, this.#createOpaqueId);
      const writeWorldbooks = new Set(primaryWrites.map(([name]) => name));
      if (preparedRecord.targetState.managedWorldbook !== sourceState.managedWorldbook) {
        writeWorldbooks.add(target.managedName);
      }
      this.#prepared = { ...preparedRecord, writeWorldbooks };
      this.#benchmarkStage('controller-verify-end');
      this.#emit(emit, {
        type: 'prepared',
        actionId: message.actionId,
        snapshotId: capture.snapshot.snapshotId,
        previewId,
        planHash,
      });
      return true;
    }));
    if (Result.isSuccess(prepared)) {
      if (!prepared.success) this.#emitFailure(emit, message.actionId, this.#endStale(action), false);
      return;
    }
    const error = prepared.failure;
    if (!this.#isActionCurrent(actionEpoch)) {
      this.#emitFailure(emit, message.actionId, this.#endStale(action), false);
      return;
    }
    this.#prepared = null;
    const diagnostic = safeFailureDiagnostic(error,
      error instanceof WorkshopDymodVerificationError
        || error instanceof WorkshopDymodCryptoError
        ? {
            stage: 'artifact-verification',
            field: error.stage,
            reason: error instanceof WorkshopDymodCryptoError ? error.reason : 'artifact-invalid',
          }
        : failureDiagnostic);
    const focusRegexIds = failureEvidenceRegexIds(error);
    const ledger = capturedLedgerEvidence(this.#capture);
    const { diagnostics, wire } = failureEvidence({
      error,
      ledger,
      changes: this.#capture && diagnostic.stage === 'target-materialization'
        ? requestedPackageChanges(this.#capture, message.plan) : undefined,
    });
    // A capacity refusal is the target's size, and a local-state refusal the
    // user's Tavern state, not a fault to report.
    if (!isWorkshopTavernSnapshotCapacityError(error) && !isWorkshopTavernLocalStateRefusal(diagnostic)) {
      action.fail(error, {
        diagnostic,
        partial: false,
        outcome: 'not_submitted',
        ...diagnostics,
        ...(focusRegexIds.length === 0 ? {} : { focusRegexIds }),
      });
    }
    this.#emitFailure(
      emit,
      message.actionId,
      error instanceof WorkshopDymodCryptoError
        ? 'host-incompatible'
        : 'verification-failed',
      false,
      diagnostic,
      wire,
    );
  });

  readonly #checkWorldbookCaches = Effect.fn('tavern.controller.check-worldbook-caches')(function* (
    this: WorkshopTavernController,
    action: HostOperationScope,
    targets: readonly WorldbookCacheTarget[],
    stage: (diagnostic: WorkshopTavernFailureDiagnostic) => void,
  ): Effect.fn.Return<void, unknown> {
    const check = this.#adapter.checkWorldbookCache;
    if (targets.length === 0 || check === undefined) return;
    stage({ stage: 'apply-preflight', field: 'worldbook' });
    for (const { name, expected, ifAvailable } of targets) {
      action.throwIfEnded();
      yield* check.call(this.#adapter, name, expected, {
        signal: action.signal, ...(ifAvailable ? { ifAvailable: true } : {}),
      });
    }
  }, thrownAsFailure);

  /** The preflight refusals that end an apply before any write, recorded for replay. */
  #refuseApply(
    emit: Emit,
    actionId: string,
    prepared: PreparedRecord,
    writes: readonly ApplyWriteRecord[],
    code: 'stale' | 'verification-failed',
    diagnostic: WorkshopTavernFailureDiagnostic,
  ): void {
    const outcome: ApplyOutcome = {
      kind: 'failure',
      code,
      partial: false,
      diagnostic,
      evidence: failureEvidence({
        ledger: capturedLedgerEvidence(prepared.capture),
        persistence: applyPersistenceEvidence(writes, false),
      }).wire,
    };
    this.#recordOutcome(actionId, outcome);
    this.#emitFailure(
      emit,
      actionId,
      outcome.code,
      outcome.partial,
      outcome.diagnostic,
      outcome.evidence,
    );
  }

  readonly #apply = Effect.fn('tavern.controller.apply')(function* (
    this: WorkshopTavernController,
    action: HostOperationScope,
    message: Extract<WorkshopTavernFrameMessage, {
      type: 'apply-prepared';
    }>,
    emit: Emit,
    actionEpoch: number,
  ): Effect.fn.Return<void> {
    const prior = this.#outcomeOf(message.actionId);
    if (prior) {
      this.#emitOutcome(emit, message.actionId, prior);
      return;
    }

    let pending = this.#prepared;
    if (!pending || pending.previewId !== message.previewId) {
      this.#emitFailure(emit, message.actionId, 'stale', false);
      return;
    }
    const { characterId, installationId, snapshot: { snapshotId: sourceSnapshotId } } = pending.capture;
    const ledger = capturedLedgerEvidence(pending.capture);
    const changes = requestedPackageChanges(pending.capture, pending.plan);
    const report = {
      scope: {
        cardRegexCount: pending.scope.cardRegexes.length,
        primaryWorldbookEntryCount: pending.scope.primaryWorldbooks.length,
      },
      environment: pending.capture.state.environment,
      coverage: pending.capture.state.coverage,
    };
    this.#prepared = null;
    // The write changes what any inspection or prepared repair was decided from.
    this.#clearMaintenance();
    this.#emit(emit, {
      type: 'apply-state',
      actionId: message.actionId,
      state: 'preflight',
    });

    let finalVerificationReached = false;
    let finalCaptureFailed = false;
    const writer = createApplyWriter(() => this.#isActionCurrent(actionEpoch), action.timers, this.#runner);
    const { writes } = writer.state;
    const chatChanges = this.#chatChanges;
    let failureDiagnostic: WorkshopTavernFailureDiagnostic = {
      stage: 'apply-preflight',
      field: 'snapshot',
    };
    const writeMutation = (
      field: NonNullable<WorkshopTavernFailureDiagnostic['field']>,
      ...args: Parameters<typeof writer.write>
    ): Effect.Effect<void, unknown> => Effect.suspend(() => {
      // A close during the preceding write belongs to that write's diagnostic.
      if (this.#closed) return Effect.fail(new TypeError('Controller session was invalidated'));
      failureDiagnostic = { stage: 'apply-write', field };
      return writer.write(...args);
    });
    const invalidated = () => Effect.fail(new TypeError('Controller session was invalidated'));
    // End the preflight and mutation scope before building the durable snapshot.
    const persist = Effect.gen({ self: this }, function* () {
      const prepared = pending!;
      pending = null;
      const preflight = yield* this.#captureCurrent(action, installationId, {
        preflightWrites: prepared.writeWorldbooks,
        snapshotLengths: prepared.snapshotLengths,
      });
      if (!this.#isActionCurrent(actionEpoch)) return yield* invalidated();
      const mismatch = preflightMismatch(prepared, preflight);
      if (mismatch !== null) {
        const { stage } = failureDiagnostic;
        const field = safeFailureDiagnostic(mismatch.cause, { stage, field: mismatch.field }).field;
        // Someone else's change is no fault to report, but the page only says that the preview is stale.
        console.warn('[DaoYuan Workshop] The card changed after its preview, so nothing was written.', {
          reason: mismatch.reason, field,
          ...(mismatch.cause !== undefined && { cause: readHostFailureReason(mismatch.cause) }),
        });
        this.#refuseApply(emit, message.actionId, prepared, writes, 'stale', { stage, field });
        return;
      }
      if (!verifiedRegistryAuthorityIsCurrent(
        prepared.registry,
        this.#now,
      )) {
        this.#refuseApply(emit, message.actionId, prepared, writes, 'verification-failed', {
          stage: 'artifact-verification',
          field: 'registry-snapshot',
        });
        return;
      }

      // Local content and script runtime state can grow without changing the
      // plan's owned read set. Budget the fresh target before the first write;
      // an overflow is the same refusal as at preparation, not a host fault.
      const { regexMutation, scriptMutation, primaryWrites: primaryChanges } =
        buildCapacityCheckedMutations(prepared, this.#createOpaqueId, preflight);

      const primaryWrites = primaryChanges
        .map(([name, changes]) => ({ name, changes, expected: findWorldbook(preflight.state, name) ?? null }));
      const managedTarget = prepared.targetState.managedWorldbook!;
      const managedWrite = managedTarget === prepared.sourceState.managedWorldbook ? null : {
        name: managedTarget.name,
        entries: managedTarget.entries,
        expected: findWorldbook(preflight.state, managedTarget.name) ?? null,
      };
      yield* this.#checkWorldbookCaches(
        action,
        managedWrite === null ? primaryWrites : [...primaryWrites, managedWrite],
        (diagnostic) => { failureDiagnostic = diagnostic; },
      );
      if (!this.#isActionCurrent(actionEpoch)) return yield* invalidated();

      this.#capture = null;
      this.#activeApplyMutating = true;
      this.#benchmarkStage('native-write-start');
      this.#emit(emit, {
        type: 'apply-state',
        actionId: message.actionId,
        state: 'mutating',
      });
      if (!this.#isActionCurrent(actionEpoch)) return yield* invalidated();

      if (regexMutationChangesState(regexMutation, prepared.target)) {
        yield* writeMutation(
          'regexes', 'character-regexes',
          (assertCanSubmit) => this.#adapter.mutateCharacterRegexes(regexMutation, assertCanSubmit),
        );
      }

      // Character content first: the script writer confirms persistence and
      // only then lets Tavern Helper start, restart or stop the scripts. When
      // Helper does not run the stored collection, an unchanged mutation has
      // the writer hand it to Helper without writing it again.
      const scriptWrite = scriptMutation !== null && scriptMutationChangesState(scriptMutation)
        ? scriptMutation
        : preflight.characterScriptCapture?.activeMatchesStored === false
          ? scriptMutation ?? unchangedScriptMutation(preflight.characterScriptCapture)
          : null;
      if (scriptWrite !== null) {
        yield* writeMutation(
          'character-scripts', 'character-scripts',
          (assertCanSubmit) => this.#adapter.mutateCharacterScripts(scriptWrite, assertCanSubmit),
        );
        // The writer confirmed that Helper loaded the stored collection.
        this.#scriptActivationUnconfirmed = false;
      }

      for (const { name, changes, expected } of primaryWrites) {
        yield* writeMutation(
          'worldbook', 'primary-worldbook',
          (assertCanSubmit) => this.#adapter.setWorldbookEntriesEnabled(
            name,
            changes,
            expected ?? undefined,
            assertCanSubmit,
          ),
        );
      }

      if (managedWrite !== null) {
        yield* writeMutation(
          'worldbook', 'managed-worldbook',
          (assertCanSubmit) => this.#adapter.replaceWorldbook(
            managedWrite.name, managedWrite.expected, managedWrite.entries, assertCanSubmit,
          ),
        );
      }

      // Binding is the last write. Its post-save settings read can start this
      // apply's final capture only. Recovery always starts a fresh capture.
      let bindingReadback: object | undefined;
      if (prepared.capture.managedWorldbook?.bound !== true) {
        bindingReadback = {};
        yield* writeMutation(
          'worldbook-bindings', 'character-binding',
          (assertCanSubmit) => this.#adapter.rebindCurrentCharacter(
            prepared.capture.characterId,
            preflight.state.bindings,
            prepared.targetState.bindings,
            assertCanSubmit,
            bindingReadback,
          ),
        );
      }

      this.#benchmarkStage('native-write-end');

      return { bindingReadback, targetState: prepared.targetState, scope: prepared.scope };
    });

    const verify = Effect.gen({ self: this }, function* () {
      const persisted = yield* persist;
      if (!persisted) return;
      if (this.#closed) return yield* invalidated();
      this.#emit(emit, {
        type: 'apply-state',
        actionId: message.actionId,
        state: 'verifying',
      });
      failureDiagnostic = {
        stage: 'apply-final-verification',
        field: 'snapshot',
      };
      finalVerificationReached = true;
      this.#benchmarkStage('readback-start');
      const finalCapture = yield* this.#readFinal(
        action,
        { operation: 'final capture', field: 'snapshot' },
        actionEpoch,
        writes,
        (scope) => Effect.suspend(() => {
          const readback = persisted.bindingReadback;
          persisted.bindingReadback = undefined;
          this.#onApplyReadbackStarted();
          return this.#captureCurrent(scope, installationId, { bindingReadback: readback });
        }),
      ).pipe(Effect.tapError(() => Effect.sync(() => { finalCaptureFailed = true; })));
      if (!this.#isActionCurrent(actionEpoch)) {
        // Cancel is refused while mutating, so only a close reaches this point.
        return yield* Effect.fail(new WorkshopTavernFinalSessionInvalidatedError(
          this.#pendingSessionInvalidation ?? 'session-closed',
        ));
      }
      assertFinalReadbackMatchesTarget(persisted, finalCapture);
      this.#benchmarkStage('readback-end');
      return finalCapture;
    });

    const applied = settle(Effect.gen({ self: this }, function* () {
      const finalCapture = yield* verify;
      if (!finalCapture) return;
      const { encode, bytes } = encodeAdmittedWorkshopTavernSnapshot(finalCapture.snapshot, finalCapture.byteLength);
      // The complete durable comparison confirms the submitted Worldbook writes.
      writer.confirmSubmitted();
      this.#capture = retainCapture(finalCapture);
      const outcome: ApplyOutcome = {
        kind: 'result',
        sourceSnapshotId,
        snapshotId: finalCapture.snapshot.snapshotId,
        encode,
      };
      this.#recordOutcome(message.actionId, outcome);
      // Publish from the state we just verified, before the terminal can
      // release the runtime's mutation latch. Projection failure is separate
      // from the successful persistence operation.
      yield* this.#runDetached(
        'post-apply runtime refresh',
        message.actionId,
        Effect.suspend(() => this.#onApplySucceeded(finalCapture)),
      );
      this.#emitOutcome(emit, message.actionId, outcome, bytes);
      this.#benchmarkStage('terminal');
      // Shown messages were rendered with the replaced scoped Regexes, and
      // SillyTavern's Regex panel and consent check read them on a chat load.
      // As the last step, re-render the chat this apply started in, once; a
      // failure leaves the recorded result as it is and submits nothing again.
      if (writes.some(({ target }) => target === 'character-regexes')) {
        yield* this.#refreshChatAfterImport(
          message.actionId, characterId, chatChanges,
        );
      }
    }));
    yield* applied.pipe(Effect.flatMap((result) => Effect.sync(() => {
      if (Result.isSuccess(result)) return;
      const error = result.failure;
      this.#capture = null;
      // A capacity refusal is the target's size, not a fault to report.
      const capacityRefusal = !writer.state.mutated && isWorkshopTavernSnapshotCapacityError(error);
      this.#failMutation({
        action,
        emit,
        actionId: message.actionId,
        actionEpoch,
        error,
        progress: { writer, failureDiagnostic, finalVerificationReached, finalCaptureFailed },
        changes,
        refusal: capacityRefusal ? { diagnostic: error.diagnostic, expected: true } : null,
        ledger,
        report,
      });
    })), Effect.ensuring(this.#releaseMutation(writer)));
  });

  // Keep the detached wait independent of the apply's plans, bytes and read scopes.
  #refreshChatAfterImport(
    actionId: string,
    characterId: string,
    chatChanges: number,
  ): Effect.Effect<void> {
    const reloadChat = this.#adapter.reloadChat;
    if (!reloadChat || this.#chatChanges !== chatChanges) return Effect.void;
    this.#benchmarkStage('chat-refresh-scheduled');
    return this.#runDetached(
      'post-apply chat reload',
      actionId,
      (this.#activeImportWait?.(this.#closedSignal.signal) ?? Effect.void).pipe(Effect.andThen(() => {
        const current = this.#closed ? this.#dismissedResultId : this.#lastOutcome?.actionId;
        return current === actionId && this.#chatChanges === chatChanges
          ? reloadChat.call(this.#adapter, characterId)
          : Effect.void;
      })),
    );
  }

  /**
   * Ends a failed mutation (prepared apply or maintenance) with one terminal.
   * Nothing written: a conflict is `stale`, an ended session or cancellation
   * ends the action, anything else is `write-failed`. After any write it is a
   * `partial-apply`. A `refusal` the mutation classified itself comes first.
   */
  #failMutation(input: Readonly<{
    action: HostOperationScope;
    emit: Emit;
    actionId: string;
    actionEpoch: number;
    error: unknown;
    changes: NonNullable<WorkshopTavernFailureEvidence['changes']>;
    progress: MutationProgress;
    refusal: MutationRefusal | null;
    ledger?: ReturnType<typeof capturedLedgerEvidence>;
    /** Local report facts of this kind of mutation. */
    report?: Readonly<Record<string, unknown>>;
  }>): void {
    const { action, actionEpoch, error, progress, refusal, ledger } = input;
    const { mutated, writes } = progress.writer.state;
    if (writes.some(({ target, outcome }) => target === 'character-scripts' && outcome === 'unknown')) {
      this.#scriptActivationUnconfirmed = true;
    }
    const conflict = error instanceof WorkshopTavernMutationConflictError && !mutated;
    const diagnostic = refusal?.diagnostic ?? safeFailureDiagnostic(
      error instanceof WorkshopTavernFinalCaptureError ? error.cause : error,
      !mutated && error instanceof WorkshopTavernAdapterError && error.submission === 'not-submitted'
        ? { ...progress.failureDiagnostic, stage: 'apply-preflight' }
        : progress.failureDiagnostic,
      false,
    );
    const persistence = applyPersistenceEvidence(writes, progress.finalVerificationReached);
    const verification = refusal?.verification ?? applyVerificationEvidence(
      error,
      progress.finalVerificationReached,
      progress.finalCaptureFailed,
    );
    const code = conflict
      ? 'stale'
      : refusal !== null
        ? 'verification-failed'
        : mutated
          ? 'partial-apply'
          : this.#closed
            ? 'session-invalid'
            : !this.#isActionCurrent(actionEpoch) ? 'cancelled' : 'write-failed';
    const { diagnostics, wire } = failureEvidence({
      error, ledger, persistence, verification,
      // Leave a stale preview on its original envelope when no write was admitted.
      changes: code === 'stale' ? undefined : input.changes,
    });
    if (code === 'session-invalid' || code === 'cancelled') {
      // Nothing was written: the mutation stopped because its session ended.
      action.end(code);
    } else if (!conflict && refusal?.expected !== true && (mutated || !isWorkshopTavernLocalStateRefusal(diagnostic))) {
      const firstReadback = error instanceof WorkshopTavernFinalCaptureError ? error.firstReadback : undefined;
      action.fail(error, {
        diagnostic,
        partial: mutated,
        ...input.report,
        ...diagnostics,
        outcome: workshopTavernWriteOutcome(persistence.completion, {
          conflict: wire.conflict,
          targetMissed: verification.status === 'mismatch',
        }),
        ...(firstReadback === undefined ? {} : { firstReadback }),
      });
    }
    const outcome: ApplyOutcome = {
      kind: 'failure',
      code,
      partial: mutated,
      diagnostic,
      evidence: wire,
    };
    this.#recordOutcome(input.actionId, outcome);
    this.#emitOutcome(input.emit, input.actionId, outcome);
  }

  /**
   * The frame may acknowledge a mutation's terminal now. The host must still
   * wait for this queue before retiring the parent-owned mutation latch.
   */
  #releaseMutation(writer: MutationProgress['writer']): Effect.Effect<void> {
    return Effect.suspend(() => {
      const pending = writer.state.pendingWrite;
      // An abandoned write has settled once this resolves; the kernel already
      // turned its failure into the mutation's own.
      return pending === undefined ? Effect.void : Effect.promise(() => pending);
    }).pipe(Effect.ensuring(Effect.sync(() => { this.#activeApplyMutating = false; })));
  }

  /** Only a retry needs to encode again. The first delivery transfers its sole buffer. */
  #emitOutcome(emit: Emit, actionId: string, prior: ApplyOutcome, bytes?: Uint8Array): void {
    switch (prior.kind) {
      case 'result': {
        const { encode } = prior;
        // Already consumed by this frame. Never execute its action ID again.
        if (!encode) {
          this.#emitFailure(emit, actionId, 'stale', false);
          return;
        }
        this.#emit(emit, {
          type: 'result',
          actionId,
          sourceSnapshotId: prior.sourceSnapshotId,
          snapshotId: prior.snapshotId,
          snapshotBytes: bytes ?? encode(),
          partial: false,
        });
        return;
      }
      case 'maintenance-result':
        this.#emit(emit, {
          type: 'maintenance-result',
          actionId,
          previewId: prior.previewId,
          inspection: prior.inspection,
        });
        return;
      case 'failure':
        this.#emitFailure(emit, actionId, prior.code, prior.partial, prior.diagnostic, prior.evidence);
    }
  }

  /**
   * One durable maintenance read: every Workshop book's controls, other
   * cards' links when the owner can describe them, and the whole `touched`
   * books. A failed link read only narrows coverage to the current card.
   */
  #readInstallations(
    scope: HostOperationScope,
    options: InstallationReadOptions = {},
  ): Effect.Effect<InstallationRead, unknown> {
    const {
      touched = [], inspect = false, includeExtensions = false, reset,
    } = options;
    const gaps = new Set<WorkshopTavernResetGap>();
    /** A reset still cleans up what it can read. What it cannot is reported and named in its plan. */
    const orGap = <A, B>(
      read: Effect.Effect<A, unknown>, absent: B, gap: WorkshopTavernResetGap, field: WorkshopTavernFailureDiagnostic['field'],
    ): Effect.Effect<A | B, unknown> => reset === undefined ? read : Effect.catch(read, (error) => Effect.sync(() => {
      gaps.add(gap);
      if (!reset.includes(gap)) reportDegraded(scope, 'installation reset read', error, { stage: 'ownership-scan', field });
      return absent;
    }));
    const capabilities = this.#adapter.installationMaintenance;
    if (capabilities === null) return Effect.fail(maintenanceUnavailable());
    return this.#withReadScope(scope, 'durable', (reader) => Effect.gen({ self: this }, function* () {
      const scan = yield* reader.scanInstallations();
      if (this.#sessionCharacterId === null || scan.characterId !== this.#sessionCharacterId) {
        return yield* Effect.fail(new WorkshopTavernHostError('character-changed', 'Workshop Tavern session character changed'));
      }
      const readControls = installationControlReader(scan.characterId);
      const target = inspect && registeredCardByName(scan.cardName);
      const migration = !!target && cardBundles(target.coreVersion).length > 0;
      const links: WorkshopTavernCharacterLinks = capabilities.characterLinks
        ? yield* thrownAsFailure(reader.describeCharacterLinks(otherClaimantIds(scan, readControls), migration)).pipe(
            Effect.catch((error) => Effect.succeed({
              cards: [],
              complete: false,
              diagnostic: safeFailureDiagnostic(error, { stage: 'ownership-scan', field: 'worldbook-bindings' }),
            })),
          )
        : {
            cards: [],
            complete: false,
            diagnostic: { stage: 'ownership-scan', field: 'worldbook-bindings', reason: 'host-capability-unavailable' },
          };
      scope.throwIfEnded();
      const extensions = includeExtensions
        ? {
            regexes: yield* orGap(reader.captureCharacterRegexes(), undefined, 'regexes-unreadable', 'character-regex'),
            scripts: yield* orGap(
              reader.captureCharacterScripts({ compareActive: true }), null, 'scripts-unreadable', 'character-scripts',
            ),
          }
        : undefined;
      const books = new Map<string, WorkshopTavernWorldbookProjection>();
      // Repairs compare only the raw book, so a book with entries the content
      // model cannot represent is still repairable.
      const namesToRead = [...new Set([
        ...touched,
        ...(reset ? scan.workshopWorldbookNames : []),
        ...(reset && scan.bindings.primary !== null ? [scan.bindings.primary] : []),
      ])];
      for (const name of namesToRead) {
        const fingerprintOnly = !reset || name !== scan.bindings.primary || scan.workshopWorldbookNames.includes(name);
        const book = yield* orGap(reader.readWorldbook(name, { fingerprintOnly }), null, 'worldbook-unreadable', 'worldbook');
        if (book !== null) books.set(name, book);
      }
      const view = classifyInstallations({
        scan,
        readControls,
        links,
        canDetachBindings: capabilities.detachWorldbookBinding,
        canDeleteWorldbooks: capabilities.deleteWorldbook,
      });
      if (!inspect) return {
        view,
        books,
        ...(scan.bindings.primary === null ? {} : { primary: books.get(scan.bindings.primary) }),
        ...(extensions ?? {}),
        ...(gaps.size === 0 ? {} : { gaps: [...gaps] }),
      };
      const projected = projectInstallationInspection(view, this.#createOpaqueId);
      const switchSources = migration ? yield* readMigrationSources(reader, view, projected.inspection) : [];
      const inspection = switchSources.length ? { ...projected.inspection, switchSources } : projected.inspection;
      return { view, books, ...(extensions ?? {}), projected: { ...projected, inspection } };
    }));
  }

  /**
   * Fails an action that read or validated maintenance state. An expected
   * refusal carries its own code and is not a host fault; anything else is
   * reported with the stage the action reached.
   */
  #failMaintenanceAction(
    action: HostOperationScope,
    emit: Emit,
    actionId: string,
    actionEpoch: number,
    error: unknown,
    outcome: 'not_submitted' | undefined,
  ): void {
    if (!this.#isActionCurrent(actionEpoch)) {
      this.#emitFailure(emit, actionId, this.#endStale(action), false);
      return;
    }
    if (error instanceof WorkshopTavernMaintenanceRejection) {
      this.#emitFailure(emit, actionId, error.code, false, error.diagnostic);
      return;
    }
    const diagnostic = safeFailureDiagnostic(error, { stage: 'ownership-scan' });
    const { diagnostics, wire } = failureEvidence({ error });
    action.fail(error, { diagnostic, partial: false, ...diagnostics, ...(outcome === undefined ? {} : { outcome }) });
    this.#emitFailure(emit, actionId, 'host-incompatible', false, diagnostic, wire);
  }

  /**
   * Runs a maintenance read or validation; a failure ends it through
   * `#failMaintenanceAction`. A preparation states that it wrote nothing; an
   * inspection has no write to state.
   */
  #maintenanceAction(
    action: HostOperationScope,
    emit: Emit,
    actionId: string,
    actionEpoch: number,
    work: Effect.Effect<void, unknown>,
    outcome?: 'not_submitted',
  ): Effect.Effect<void> {
    return thrownAsFailure(work).pipe(Effect.catch((error) => Effect.sync(() => {
      this.#failMaintenanceAction(action, emit, actionId, actionEpoch, error, outcome);
    })));
  }

  #inspectInstallations(
    action: HostOperationScope,
    message: Extract<WorkshopTavernFrameMessage, { type: 'inspect-installations' }>,
    emit: Emit,
    actionEpoch: number,
  ): Effect.Effect<void> {
    return this.#maintenanceAction(action, emit, message.actionId, actionEpoch, Effect.gen({ self: this }, function* () {
      if (this.#adapter.installationMaintenance === null) return yield* Effect.fail(maintenanceUnavailable());
      yield* this.#pinCurrentCharacter(emit);
      if (!this.#isActionCurrent(actionEpoch)) {
        this.#emitFailure(emit, message.actionId, this.#endStale(action), false);
        return;
      }
      const read = yield* this.#readInstallations(action, { inspect: true });
      if (!this.#isActionCurrent(actionEpoch)) {
        this.#emitFailure(emit, message.actionId, this.#endStale(action), false);
        return;
      }
      const { inspection, table } = read.projected!;
      this.#maintenanceHandles = table;
      // Its repairs name the handles this inspection just replaced.
      if (this.#preparedRepair?.kind === 'maintenance') this.#preparedRepair = null;
      this.#emit(emit, { type: 'installations', actionId: message.actionId, inspection });
    }).pipe(Effect.withSpan('tavern.controller.inspect-installations')));
  }

  #prepareMaintenance(
    action: HostOperationScope,
    message: Extract<WorkshopTavernFrameMessage, { type: 'prepare-maintenance' }>,
    emit: Emit,
    actionEpoch: number,
  ): Effect.Effect<void> {
    return this.#maintenanceAction(action, emit, message.actionId, actionEpoch, Effect.gen({ self: this }, function* () {
      if (this.#adapter.installationMaintenance === null) return yield* Effect.fail(maintenanceUnavailable());
      this.#preparedRepair = null;
      const repairs = resolveMaintenanceRepairs(this.#maintenanceHandles, message.inspectionId, message.repairs);
      const touchedWorldbooks = maintenanceTouchedWorldbooks(repairs);
      const requiresExtensions = repairs.some(({ op, record }) => op === 'delete' && record.ledger?.packages.some(pkg => pkg.entries.some(entry => entry.kind === 'regex' || entry.kind === 'script')));
      const read = yield* this.#readInstallations(action, {
        touched: touchedWorldbooks, includeExtensions: requiresExtensions,
      });
      const plan = yield* planMaintenanceRepairs(read, repairs);
      if (!this.#isActionCurrent(actionEpoch)) {
        this.#emitFailure(emit, message.actionId, this.#endStale(action), false);
        return;
      }
      const previewId = this.#createOpaqueId();
      this.#preparedRepair = { kind: 'maintenance', previewId, planHash: plan.planHash, plan, touchedWorldbooks };
      this.#emit(emit, {
        type: 'maintenance-prepared',
        actionId: message.actionId,
        inspectionId: message.inspectionId,
        previewId,
        planHash: plan.planHash,
        summary: plan.summary,
      });
    }).pipe(Effect.withSpan('tavern.controller.prepare-maintenance')), 'not_submitted');
  }

  /**
   * The card a reset restores built-in entries from. A page without its
   * Registry sends no manifest. No failure here blocks removing Workshop
   * content; the plan names it instead.
   */
  readonly #resetCard = Effect.fn('tavern.controller.resolve-reset-card')(function* (
    this: WorkshopTavernController,
    action: HostOperationScope,
    manifest: unknown,
    cardName: string,
  ): Effect.fn.Return<ResetCard> {
    const source = this.#coreCardSource;
    if (manifest === undefined || source === null) return 'card-source-unavailable';
    const resolved = yield* Effect.result(Effect.gen(function* () {
      const cardManifest = yield* Effect.try({ try: () => publishedCardManifestSchema.parse(manifest), catch: (cause) => cause });
      const targetIds = new Set(cardManifest.entries.map(({ entryId }) => entryId));
      return yield* source.resolve({ cardName, targetIds, cardManifest });
    }));
    const failure = Result.isFailure(resolved) ? resolved.failure
      : resolved.success?.originals?.status === 'unavailable' ? resolved.success.originals.error : undefined;
    if (failure !== undefined) {
      reportDegraded(action, 'installation reset card', failure, { stage: 'target-materialization', field: 'replacements' });
    }
    return Result.isFailure(resolved) ? 'card-source-unavailable' : resolved.success ?? 'card-unrecognized';
  });

  #prepareReset(
    action: HostOperationScope,
    message: Extract<WorkshopTavernFrameMessage, { type: 'prepare-reset' }>,
    emit: Emit,
    actionEpoch: number,
  ): Effect.Effect<void> {
    return this.#maintenanceAction(action, emit, message.actionId, actionEpoch, Effect.gen({ self: this }, function* () {
      if (this.#adapter.installationMaintenance === null) return yield* Effect.fail(maintenanceUnavailable());
      this.#preparedRepair = null;
      const read = yield* this.#readInstallations(action, resetRead());
      const card = yield* this.#resetCard(action, message.manifest, read.view.observation.scan.cardName);
      const plan = yield* planCurrentCharacterReset(read, card, this.#adapter.rewritesWorldbookEntries === true);
      if (!this.#isActionCurrent(actionEpoch)) {
        this.#emitFailure(emit, message.actionId, this.#endStale(action), false);
        return;
      }
      const previewId = this.#createOpaqueId();
      this.#preparedRepair = {
        kind: 'reset',
        previewId,
        planHash: plan.planHash,
        plan,
      };
      this.#emit(emit, {
        type: 'reset-prepared',
        actionId: message.actionId,
        inspectionId: message.inspectionId,
        previewId,
        planHash: plan.planHash,
        summary: plan.summary,
      });
    }).pipe(Effect.withSpan('tavern.controller.prepare-reset')), 'not_submitted');
  }

  #prepareGlobalReset(
    action: HostOperationScope,
    message: Extract<WorkshopTavernFrameMessage, { type: 'prepare-global-reset' }>,
    emit: Emit,
    actionEpoch: number,
  ): Effect.Effect<void> {
    return this.#maintenanceAction(action, emit, message.actionId, actionEpoch, Effect.gen({ self: this }, function* () {
      if (!this.installationGlobalReset) return yield* Effect.fail(maintenanceUnavailable());
      this.#clearMaintenance();
      const prepared = yield* this.#adapter.prepareGlobalReset();
      if (!this.#isActionCurrent(actionEpoch)) {
        this.#emitFailure(emit, message.actionId, this.#endStale(action), false);
        return;
      }
      const previewId = this.#createOpaqueId();
      this.#preparedRepair = { kind: 'global-reset', previewId, planHash: prepared.planHash };
      this.#emit(emit, {
        type: 'global-reset-prepared',
        actionId: message.actionId,
        previewId,
        planHash: prepared.planHash,
        summary: prepared.summary,
      });
    }).pipe(Effect.withSpan('tavern.controller.prepare-global-reset')), 'not_submitted');
  }

  /** The reads, facts check, writes and verification of one prepared repair. */
  #repairRun(action: HostOperationScope, prepared: PreparedRepair): RepairRun {
    if (prepared.kind === 'global-reset') {
      return {
        finalOperation: 'final global reset inspection',
        field: 'worldbook-bindings',
        // Reading a large library can outlast one write's budget, so it runs here. The owner
        // keeps this read as the plan it applies, and the confirmed plan must still equal it.
        preflight: () => this.#adapter.prepareGlobalReset().pipe(Effect.map(({ planHash }) => (
          planHash !== prepared.planHash ? null : {
            cacheTargets: [],
            persist: (write, stage) => Effect.suspend(() => {
              stage({ stage: 'apply-write', field: 'worldbook-bindings' });
              return write('global-reset', (assertCanSubmit) => this.#adapter.applyGlobalReset(planHash, assertCanSubmit));
            }),
          }
        ))),
        readFinal: (scope) => this.#readInstallations(scope, { inspect: true }),
        // The owner compared every card itself before it reported success.
        verify: () => {},
      };
    }
    const { plan } = prepared;
    const detached = (books: MaintenanceRead['books']) => plan.detaches.map((name) => ({ name, expected: books.get(name) ?? null }));
    const deletions = (books: MaintenanceRead['books']) => plan.deletes.map((name) => ({ name, expected: books.get(name) ?? null, ifAvailable: true }));
    if (prepared.kind === 'reset') {
      const resetPlan = prepared.plan;
      // The preparation's own read: naming books here would reorder what the facts are compared by.
      const read = (scope: HostOperationScope) => this.#readInstallations(scope, resetRead(resetPlan.summary.gaps));
      return {
        finalOperation: 'final reset inspection',
        field: 'inspection',
        preflight: () => Effect.gen({ self: this }, function* () {
          const preflight = yield* read(action);
          if (!(yield* resetFactsMatch(resetPlan, preflight))) return null;
          yield* admitScriptWrite(preflight, resetPlan.scriptRemovals.length + resetPlan.coreScriptUpdates.length > 0);
          return {
            cacheTargets: [
              ...resetPlan.coreWorldbooks.map(({ name }) => ({ name, expected: preflight.books.get(name) ?? null })),
              ...detached(preflight.books),
              ...deletions(preflight.books),
            ],
            persist: (write, stage) => persistMaintenancePlan({ adapter: this.#adapter, plan: resetPlan, preflight, write, stage }),
          };
        }),
        readFinal: read,
        verify: (final) => { verifyResetResult(resetPlan, final); },
      };
    }
    const { plan: repairPlan, touchedWorldbooks } = prepared;
    const includeExtensions = repairPlan.regexRemovals.length > 0 || repairPlan.scriptRemovals.length > 0;
    return {
      finalOperation: 'final inspection',
      field: 'inspection',
      preflight: () => Effect.gen({ self: this }, function* () {
        const preflight = yield* this.#readInstallations(action, { touched: touchedWorldbooks, includeExtensions });
        if ((yield* maintenanceFactsDigest(preflight, repairPlan.deletes.length > 0)) !== repairPlan.factsDigest) return null;
        yield* admitScriptWrite(preflight, repairPlan.scriptRemovals.length > 0);
        return {
          cacheTargets: [
            ...detached(preflight.books),
            ...deletions(preflight.books),
          ],
          persist: (write, stage) => persistMaintenancePlan({ adapter: this.#adapter, plan: repairPlan, preflight, write, stage }),
        };
      }),
      // Detached books are read whole: the persisted book is the verification.
      readFinal: (scope) => this.#readInstallations(scope, { touched: repairPlan.detaches, includeExtensions }),
      verify: (final) => { verifyMaintenanceResult(repairPlan, final); },
    };
  }

  /**
   * Applies a prepared repair like a prepared apply: one writer, a fresh
   * durable preflight that must equal the prepared facts before any write, a
   * fence before every write, partial apply after any successful write, and
   * a final durable inspection that must show the planned result.
   */
  readonly #applyMaintenance = Effect.fn('tavern.controller.apply-maintenance')(function* (
    this: WorkshopTavernController,
    action: HostOperationScope,
    message: Extract<WorkshopTavernFrameMessage, { type: 'apply-maintenance' }>,
    emit: Emit,
    actionEpoch: number,
  ): Effect.fn.Return<void, unknown> {
    const prior = this.#outcomeOf(message.actionId);
    if (prior) {
      this.#emitOutcome(emit, message.actionId, prior);
      return;
    }
    const prepared = this.#preparedRepair;
    if (prepared === null || prepared.previewId !== message.previewId || prepared.planHash !== message.planHash) {
      this.#emitFailure(emit, message.actionId, 'stale', false);
      return;
    }
    const run = this.#repairRun(action, prepared);
    // Every handle and prepared plan predates this mutation.
    this.#clearMaintenance();
    this.#prepared = null;
    this.#emit(emit, { type: 'apply-state', actionId: message.actionId, state: 'preflight' });

    let finalVerificationReached = false;
    let finalCaptureFailed = false;
    const writer = createApplyWriter(() => this.#isActionCurrent(actionEpoch), action.timers, this.#runner);
    let failureDiagnostic: WorkshopTavernFailureDiagnostic = { stage: 'apply-preflight', field: run.field };
    const stage = (diagnostic: WorkshopTavernFailureDiagnostic) => { failureDiagnostic = diagnostic; };
    const finish = (outcome: ApplyOutcome) => {
      this.#recordOutcome(message.actionId, outcome);
      this.#emitOutcome(emit, message.actionId, outcome);
    };
    const invalidated = () => Effect.fail(new TypeError('Controller session was invalidated'));
    const repaired = settle(Effect.gen({ self: this }, function* () {
      const admitted = yield* run.preflight();
      if (!this.#isActionCurrent(actionEpoch)) return yield* invalidated();
      if (admitted === null) {
        finish({
          kind: 'failure',
          code: 'stale',
          partial: false,
          diagnostic: failureDiagnostic,
          evidence: failureEvidence({ persistence: applyPersistenceEvidence(writer.state.writes, false) }).wire,
        });
        return;
      }
      yield* this.#checkWorldbookCaches(action, admitted.cacheTargets, stage);
      if (!this.#isActionCurrent(actionEpoch)) return yield* invalidated();
      this.#activeApplyMutating = true;
      this.#emit(emit, { type: 'apply-state', actionId: message.actionId, state: 'mutating' });
      // The card's ownership changes; a later apply must capture it again.
      this.#capture = null;
      yield* admitted.persist(writer.write, stage);

      this.#emit(emit, { type: 'apply-state', actionId: message.actionId, state: 'verifying' });
      stage({ stage: 'apply-final-verification', field: 'inspection' });
      finalVerificationReached = true;
      const final = yield* this.#readFinal(
        action,
        { operation: run.finalOperation, field: 'inspection' },
        actionEpoch,
        writer.state.writes,
        run.readFinal,
      ).pipe(Effect.tapError(() => Effect.sync(() => { finalCaptureFailed = true; })));
      if (!this.#isActionCurrent(actionEpoch)) {
        return yield* Effect.fail(new WorkshopTavernFinalSessionInvalidatedError(
          this.#pendingSessionInvalidation ?? 'session-closed',
        ));
      }
      run.verify(final);
      writer.confirmSubmitted();
      const { inspection, table } = final.projected ?? projectInstallationInspection(final.view, this.#createOpaqueId);
      this.#maintenanceHandles = table;
      finish({ kind: 'maintenance-result', previewId: message.previewId, inspection });
    }));
    yield* repaired.pipe(Effect.flatMap((result) => Effect.sync(() => {
      if (Result.isSuccess(result)) return;
      const error = result.failure;
      this.#failMutation({
        action,
        emit,
        actionId: message.actionId,
        actionEpoch,
        changes: prepared.kind === 'maintenance'
          ? { status: 'recorded', kind: prepared.kind, ...prepared.plan.summary }
          : { status: 'recorded', kind: prepared.kind },
        // A refused plan names the host state itself; the mutation classifies that cause.
        error: error instanceof WorkshopTavernMaintenanceRejection ? error.cause : error,
        progress: { writer, failureDiagnostic, finalVerificationReached, finalCaptureFailed },
        // The final inspection read fine but does not show the planned result.
        refusal: error instanceof WorkshopTavernMaintenanceVerificationError
          ? {
              diagnostic: { stage: 'apply-final-verification', field: 'repair-target', reason: 'repair-postcondition' },
              verification: { status: 'mismatch', slot: 'installations' },
              expected: false,
            }
          : null,
      });
    })), Effect.ensuring(this.#releaseMutation(writer)));
  });

  #emit(emit: Emit, message: HostMessageBody): void {
    // The host codec validates the complete message at the transport boundary.
    emit({
      source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
      channelId: this.#channelId,
      sessionNonce: this.#sessionNonce,
      ...message,
    });
  }

  #emitFailure(
    emit: Emit,
    actionId: string,
    code: Extract<WorkshopTavernHostMessage, { type: 'failure' }>['code'],
    partial: boolean,
    diagnostic?: WorkshopTavernFailureDiagnostic,
    evidence: WorkshopTavernFailureEvidence = {},
  ): void {
    this.#emit(emit, {
      type: 'failure',
      actionId,
      code,
      partial,
      ...(diagnostic === undefined ? {} : { diagnostic }),
      evidence,
    });
  }

  #emitPendingSessionInvalidation(emit: Emit): void {
    const reason = this.#pendingSessionInvalidation;
    if (reason === null || this.#pendingActionCount !== 0) return;
    this.#pendingSessionInvalidation = null;
    this.#emit(emit, {
      type: 'session-invalidated',
      actionId: this.#createOpaqueId(),
      reason,
    });
  }

  #invalidateForCharacterChange(emit: Emit): void {
    if (this.#closed) return;
    this.invalidate();
    this.#pendingSessionInvalidation = 'character-changed';
    this.#emitPendingSessionInvalidation(emit);
  }
}
