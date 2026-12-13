import { collectTavernHelperScriptIdsV1 } from '@daoyuan/domain/tavern/helper-script';
import { v4 as uuidv4 } from 'uuid';
import {
  WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
  WORKSHOP_TAVERN_PROTOCOL_LIMITS,
  workshopTavernHostMessageDataSchemaV7,
  type WorkshopTavernApplyPlanV2,
  type WorkshopTavernArtifactTransferV1,
  type WorkshopTavernFailureDiagnostic,
  type WorkshopTavernFailureEvidenceV3,
  type WorkshopTavernFrameMessage,
  type WorkshopTavernHostMessage,
  type WorkshopTavernInstallationInspectionV1,
  type WorkshopTavernRegistrySnapshotTransferV1,
  type WorkshopTavernSnapshotKnownNoticeV1,
  type WorkshopTavernSnapshotV4,
} from '@daoyuan/domain/tavern';
import {
  WorkshopDymodVerificationError,
  WorkshopDymodCryptoError,
  type WorkshopDymodVerifiedRegistryAuthority,
  type WorkshopDymodVerifiedTransport,
} from '@daoyuan/rules/transport/verifier';

import type {
  CapturedWorkshopTavernState,
  WorkshopTavernAdapter,
  WorkshopTavernCharacterLinks,
  WorkshopTavernCharacterScriptCapture,
  WorkshopTavernCharacterScriptMutation,
  WorkshopTavernReadFreshness,
  WorkshopTavernWorldbookProjection,
} from '../adapters';
import {
  WorkshopTavernAdapterError,
  WorkshopTavernMutationConflictError,
} from '../adapters';
import { workshopTavernWorldbookName } from '../domain';
import { WorkshopTavernHostError, type HostOperationEnding } from '../host-operations/errors';
import {
  readHostFailureEvidence,
  type HostFailureEvidence,
  type HostFailureReporter,
} from '../host-operations/report';
import {
  createHostOperationScope,
  createRandomHexToken,
  runHostOperation,
  type HostOperationScope,
} from '../host-operations/scope';
import { workshopTavernFailureReporter } from '../runtime/console-diagnostics';

import { applyHash, failureEvidenceRegexIds } from './support';
import { createApplyWriter } from './apply-writer';
import { classifyInstallations, otherClaimantIds } from './maintenance/classify';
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
} from './maintenance/repair-plan';
import {
  WorkshopTavernMaintenanceVerificationError,
  persistMaintenancePlan,
  verifyMaintenanceResult,
} from './maintenance/repair-apply';
import {
  admitWorkshopTavernSnapshotSize,
  encodeAdmittedWorkshopTavernSnapshot,
  isWorkshopTavernSnapshotCapacityError,
} from './snapshot-admission';
import {
  findWorldbook,
  inspectManagedWorldbook,
  isPrimaryWorldbookMissing,
  inventoryMaps,
  readCharacterWorldbook,
  unmanagedWorldbookEntries,
  validateExistingInventory,
  validateRecoverableInventory,
  createSnapshotProjection,
  type Source,
  type CaptureRecord,
} from './inventory';
import {
  assertPlanClosure,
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
  preflightMatches,
  assertFinalReadbackMatchesTarget,
  type PreparedPlan,
  type PreparedRecord,
} from './readback';
import {
  WorkshopTavernFinalSessionInvalidatedError,
  applyPersistenceEvidence,
  applyVerificationEvidence,
  capturedLedgerEvidence,
  safeFailureDiagnostic,
  wireFailureEvidence,
  type ApplyWriteRecord,
  type MaintenanceVerificationEvidence,
  type SessionInvalidationReason,
} from './failure-diagnostic';

type BusinessAction = Extract<WorkshopTavernFrameMessage, {
  type:
    | 'capture-snapshot' | 'prepare-apply' | 'apply-prepared'
    | 'inspect-installations' | 'prepare-maintenance' | 'apply-maintenance';
}>;

const actionOperations = {
  'capture-snapshot': 'snapshot capture',
  'prepare-apply': 'apply preparation',
  'apply-prepared': 'prepared apply',
  'inspect-installations': 'installation inspection',
  'prepare-maintenance': 'maintenance preparation',
  'apply-maintenance': 'prepared maintenance',
} as const satisfies Record<BusinessAction['type'], string>;

/** The two actions that hold the controller's single writer. */
function isMutationAction(type: WorkshopTavernFrameMessage['type']): type is 'apply-prepared' | 'apply-maintenance' {
  return type === 'apply-prepared' || type === 'apply-maintenance';
}

type PreparedMaintenance = Readonly<{
  previewId: string;
  plan: MaintenanceRepairPlan;
  touchedWorldbooks: readonly string[];
}>;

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

type Emit =(message: WorkshopTavernHostMessage) => void;
type HostMessageBody =
  WorkshopTavernHostMessage extends infer Message
    ? Message extends WorkshopTavernHostMessage
      ? Omit<Message, 'source' | 'channelId' | 'sessionNonce'>
      : never
    : never;

export type WorkshopTavernArtifactVerifier = Readonly<{
  verify(input: Readonly<{
    plan: WorkshopTavernApplyPlanV2;
    registrySnapshot: WorkshopTavernRegistrySnapshotTransferV1;
    artifacts: readonly WorkshopTavernArtifactTransferV1[];
  }>): Promise<WorkshopDymodVerifiedTransport>;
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
  createScriptId?: () => string;
  now?: () => number;
  /** The next durable capture covers invalidations raised by earlier writes. */
  onApplyReadbackStarted?: () => void;
  onApplySucceeded?: (capture: Pick<CaptureRecord, 'state' | 'managedWorldbook' | 'inventory'>) => Promise<void>;
  /** Receives each failed operation once; tests observe reports through it. */
  reporter?: HostFailureReporter;
  /** The clock of every host deadline the controller runs; tests pass virtual timers. Defaults to the system's. */
  timers?: TimerPort;
}>;

type ApplyOutcome =
  | Readonly<{
    kind: 'result';
    sourceSnapshotId: string;
    snapshotId: string;
    snapshotBytes: Uint8Array;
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
    evidence: WorkshopTavernFailureEvidenceV3;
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
    return false;
  }
  return Number.isSafeInteger(observedAt)
    && Number.isSafeInteger(authority.validFromEpochMilliseconds)
    && Number.isSafeInteger(authority.expiresAtEpochMilliseconds)
    && authority.validFromEpochMilliseconds < authority.expiresAtEpochMilliseconds
    && authority.validFromEpochMilliseconds <= observedAt
    && observedAt < authority.expiresAtEpochMilliseconds;
}

function unavailableTavernEnvironment(): CapturedWorkshopTavernState['environment'] {
  return {
    runtime: null,
    extensions: [],
    regexExecution: null,
    scriptExecution: null,
  };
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

type FirstReadbackEvidence = Readonly<{ diagnostic: WorkshopTavernFailureDiagnostic } & HostFailureEvidence>;

class WorkshopTavernFinalCaptureError extends TypeError {
  /** The bounded facts of the first read, when its retry failed too. */
  declare readonly firstReadback?: FirstReadbackEvidence;

  constructor(cause: unknown, firstReadback?: FirstReadbackEvidence) {
    super('Final snapshot capture failed', { cause });
    this.name = 'WorkshopTavernFinalCaptureError';
    if (firstReadback !== undefined) Object.assign(this, { firstReadback });
  }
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
  readonly #createScriptId: () => string;
  readonly #now: () => number;
  readonly #onApplyReadbackStarted: () => void;
  readonly #onApplySucceeded: NonNullable<ControllerOptions['onApplySucceeded']>;
  readonly #reporter: HostFailureReporter;
  readonly #timers: TimerPort | undefined;
  #capture: CaptureRecord | null = null;
  #prepared: PreparedRecord | null = null;
  #maintenanceHandles: MaintenanceHandleTable | null = null;
  #preparedMaintenance: PreparedMaintenance | null = null;
  #sessionCharacterId: string | null = null;
  #closed = false;
  #actionEpoch = 0;
  #actionQueue: Promise<void> = Promise.resolve();
  #pendingActionCount = 0;
  #activeApplyActionId: string | null = null;
  #activeApplyMutating = false;
  #pendingSessionInvalidation: SessionInvalidationReason | null = null;
  /**
   * The latest mutation's terminal, replayed when its action ID is sent again.
   * A later mutation replaces it: the frame prepares another apply only after
   * it received this one, and the host keeps the terminal until it is acknowledged.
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
    this.#createScriptId = options.createScriptId ?? uuidv4;
    this.#now = options.now ?? Date.now;
    this.#onApplyReadbackStarted = options.onApplyReadbackStarted ?? (() => undefined);
    this.#onApplySucceeded = options.onApplySucceeded ?? (async () => undefined);
    this.#reporter = options.reporter ?? workshopTavernFailureReporter;
    this.#timers = options.timers;
  }

  invalidate(): void {
    this.#closed = true;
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

  #clearMaintenance(): void {
    this.#maintenanceHandles = null;
    this.#preparedMaintenance = null;
  }

  /** Includes a timed-out write that may still finish after its failure was delivered. */
  whenIdle(): Promise<void> {
    return this.#actionQueue;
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

  async pinCurrentCharacter(emit: Emit): Promise<void> {
    if (this.#closed || this.#sessionCharacterId !== null) return;
    const stillCurrent = () => !this.#closed;
    const read = await this.#readCharacterUnlessClosed('character pinning', stillCurrent);
    if (read === null) return;
    if ('failed' in read) {
      this.#invalidateForCharacterChange(emit);
      return;
    }
    this.#sessionCharacterId = read.characterId;
  }

  async handleCharacterChange(emit: Emit): Promise<void> {
    this.#chatChanges += 1;
    if (this.#closed) return;
    const pinned = this.#sessionCharacterId;
    if (pinned === null) {
      await this.pinCurrentCharacter(emit);
      return;
    }
    const stillCurrent = () => !this.#closed && this.#sessionCharacterId === pinned;
    const read = await this.#readCharacterUnlessClosed('character change validation', stillCurrent);
    if (read === null) return;
    if ('failed' in read || read.characterId !== pinned) this.#invalidateForCharacterChange(emit);
  }

  /**
   * A failure is reported only while the session it would invalidate is still
   * current; one that settles after the session closed is that closure's effect.
   */
  async #readCharacterUnlessClosed(
    operation: 'character pinning' | 'character change validation',
    stillCurrent: () => boolean,
  ): Promise<Readonly<{ characterId: string } | { failed: true }> | null> {
    const scope = this.#operation(operation);
    let characterId: string;
    try {
      characterId = await this.#adapter.getCurrentCharacterId();
    } catch (error) {
      if (!stillCurrent()) {
        scope.end('session-invalid');
        return null;
      }
      scope.fail(error);
      return { failed: true };
    }
    if (!stillCurrent()) {
      scope.end('session-invalid');
      return null;
    }
    scope.end();
    return { characterId };
  }

  async handle(message: WorkshopTavernFrameMessage, emit: Emit): Promise<void> {
    if (
      message.channelId !== this.#channelId
      || message.sessionNonce !== this.#sessionNonce
    ) {
      return;
    }
    if (message.type === 'cancel') {
      this.#cancel(message, emit);
      return;
    }
    const isBusinessAction = Object.hasOwn(actionOperations, message.type);
    if (isBusinessAction && this.#activeApplyActionId !== null) {
      this.#emitFailure(emit, message.actionId, 'busy', false);
      return;
    }
    if (isMutationAction(message.type)) {
      if (this.#pendingActionCount !== 0) {
        this.#emitFailure(emit, message.actionId, 'busy', false);
        return;
      }
      this.#activeApplyActionId = message.actionId;
      this.#activeApplyMutating = false;
    }
    const actionEpoch = this.#actionEpoch;
    this.#pendingActionCount += 1;
    const action = this.#actionQueue.then(
      () => this.#handleMessage(message, emit, actionEpoch),
    ).finally(() => {
      if (
        isMutationAction(message.type)
        && this.#activeApplyActionId === message.actionId
      ) {
        this.#activeApplyActionId = null;
        this.#activeApplyMutating = false;
      }
      this.#pendingActionCount -= 1;
      this.#emitPendingSessionInvalidation(emit);
    });
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- The queue only orders actions; this action's failure reaches its caller through the await below.
    this.#actionQueue = action.catch(() => undefined);
    await action;
  }

  async #handleMessage(
    message: WorkshopTavernFrameMessage,
    emit: Emit,
    actionEpoch: number,
  ): Promise<void> {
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
        await this.pinCurrentCharacter(emit);
        if (this.#closed) return;
        this.#emit(emit, {
          type: 'ready',
          actionId: message.actionId,
          releaseId: this.#releaseId,
          generation: this.#generation,
          capabilities: {
            captureSnapshot: true,
            prepareApply: true,
            applyPrepared: true,
            transferableArtifacts: true,
            transferableSnapshots: true,
            pageOwnedChrome: true,
            installationMaintenance: this.installationMaintenance,
          },
        });
        return;
      case 'capture-snapshot':
      case 'prepare-apply':
      case 'apply-prepared':
      case 'inspect-installations':
      case 'prepare-maintenance':
      case 'apply-maintenance':
        await this.#runAction(message, emit, actionEpoch);
        return;
      case 'cancel':
        return;
      case 'dismiss-modal':
        return;
    }
  }

  /**
   * Runs one business action as an operation traced by its action ID. The
   * action reports its own failure through the scope; anything it leaves
   * running when it settles is released.
   */
  async #runAction(message: BusinessAction, emit: Emit, actionEpoch: number): Promise<void> {
    const scope = this.#operation(actionOperations[message.type], message.actionId);
    this.#actionScopes.add(scope);
    try {
      switch (message.type) {
        case 'capture-snapshot':
          await this.#captureSnapshot(scope, message, emit, actionEpoch);
          return;
        case 'prepare-apply':
          await this.#prepare(scope, message, emit, actionEpoch);
          return;
        case 'apply-prepared':
          await this.#apply(scope, message, emit, actionEpoch);
          return;
        case 'inspect-installations':
          await this.#inspectInstallations(scope, message, emit, actionEpoch);
          return;
        case 'prepare-maintenance':
          await this.#prepareMaintenance(scope, message, emit, actionEpoch);
          return;
        case 'apply-maintenance':
          await this.#applyMaintenance(scope, message, emit, actionEpoch);
          return;
      }
    } finally {
      this.#actionScopes.delete(scope);
      scope.end();
    }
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

  #outcomeOf(actionId: string): ApplyOutcome | undefined {
    return this.#lastOutcome?.actionId === actionId ? this.#lastOutcome.outcome : undefined;
  }

  /** One capture's reads belong to `scope`; ending it closes them. */
  async #captureCurrent(
    scope: HostOperationScope,
    installationHint?: string,
    freshness: WorkshopTavernReadFreshness = 'durable',
  ): Promise<CaptureRecord> {
    scope.throwIfEnded();
    const reader = this.#adapter.createReadScope({ freshness });
    const withdraw = scope.defer(() => reader.close());
    try {
      const capture = await this.#captureFrom(reader, installationHint, this.#scriptActivationUnconfirmed);
      if (capture.characterScriptCapture?.activeMatchesStored === true) this.#scriptActivationUnconfirmed = false;
      return capture;
    } finally {
      withdraw();
      reader.close();
    }
  }

  async #captureFrom(
    reader: ReturnType<WorkshopTavernAdapter['createReadScope']>,
    installationHint?: string,
    compareActiveScripts = false,
  ): Promise<CaptureRecord> {
    const scan = await reader.scanOwnership();
    if (
      this.#sessionCharacterId === null
      || scan.characterId !== this.#sessionCharacterId
    ) {
      throw new WorkshopTavernHostError('character-changed', 'Workshop Tavern session character changed');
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
        throw new WorkshopTavernAdapterError({
          stage: 'content-projection',
          field: 'worldbook',
          reason: 'worldbook-missing',
        });
      }
    }
    let scriptsUnreadable = false;
    const [
      worldbooks,
      characterRegexCapture,
      characterScriptCapture,
      optionalCaptures,
    ] = await Promise.all([
      Promise.all([...projectedWorldbookNames].map(
        (name) => readCharacterWorldbook(reader, name, managedName),
      )),
      reader.captureCharacterRegexes(),
      // Required content when the host can install scripts, like character Regex.
      // A collection no one can read only turns script features off.
      reader.captureCharacterScripts(compareActiveScripts ? { compareActive: true } : undefined).catch((error: unknown) => {
        if (
          error instanceof WorkshopTavernAdapterError
          && error.diagnostic.field === 'character-scripts'
          && error.diagnostic.reason === 'schema-invalid'
        ) {
          scriptsUnreadable = true;
          return null;
        }
        throw error;
      }),
      Promise.allSettled([
        reader.readGlobalRegexes(),
        reader.readPresetRegexes(),
        reader.readEnvironment(),
      ] as const),
    ]);
    const managedBook = worldbooks.find(({ name }) => name === managedName);
    if (managedBook && new Set(managedBook.entries.map(({ uid }) => uid)).size !== managedBook.entries.length) {
      throw new WorkshopTavernAdapterError(
        { stage: 'content-projection', field: 'worldbook', reason: 'worldbook-entry-invalid' },
        { cause: new TypeError('Managed Worldbook contains duplicate entry UIDs') },
      );
    }
    const [globalRegexCapture, presetRegexCapture, environmentCapture] =
      optionalCaptures;
    if (
      characterRegexCapture.target.avatar !== scan.characterId
      || (characterScriptCapture !== null
        && characterScriptCapture.target.avatar !== scan.characterId)
    ) {
      throw new WorkshopTavernHostError('character-changed', 'Workshop Tavern session character changed');
    }
    const regexes = characterRegexCapture.regexes;
    const environment = environmentCapture.status === 'fulfilled'
      ? environmentCapture.value.environment
      : unavailableTavernEnvironment();
    const environmentCoverage = environmentCapture.status === 'fulfilled'
      ? environmentCapture.value.coverage
      : Object.freeze({
          runtime: false,
          extensions: false,
          regexExecution: false,
          scriptExecution: false,
        });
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
    let blocked = ownership.writeBlocked;
    const inventory = ownership.managed ? inventoryMaps(ownership.managed.ledger) : null;
    if (ownership.managed && inventory) {
      const exactInventory = validateExistingInventory(
        state,
        ownership.managed,
        inventory,
      );
      if (!ownership.managed.bound || !exactInventory) {
        if (validateRecoverableInventory(state, ownership.managed, inventory)) {
          diagnostics.push({ code: 'installation-recovery-required' });
        } else {
          const book = findWorldbook(state, ownership.managed.name);
          const unmanaged = book && unmanagedWorldbookEntries(book.entries);
          diagnostics.push({
            code: 'installation-drift',
            ...(unmanaged === undefined ? {} : { unmanagedWorldbookEntries: unmanaged }),
          });
          blocked = true;
        }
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
      diagnostics.push({ code: 'ownership-ambiguous' });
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
    );
    admitWorkshopTavernSnapshotSize(snapshot, 'snapshot-encoding');
    // Admit each optional scope whole, unusable items included, only after
    // required content: a covered scope is accounted for item by item. The
    // snapshot and CAS read set must describe the same captured coverage.
    for (const [scope, coverageKey, result] of [
      ['global', 'globalRegexes', globalRegexCapture],
      ['preset', 'presetRegexes', presetRegexCapture],
    ] as const) {
      if (result.status !== 'fulfilled') continue;
      const { regexes: scopeRegexes, unusableItems } = result.value;
      const candidate: WorkshopTavernSnapshotV4 = {
        ...snapshot,
        externalRegexes: [
          ...snapshot.externalRegexes,
          ...scopeRegexes.map((regex) => ({ scope, regex })),
        ],
        unusableItems: [
          ...snapshot.unusableItems,
          ...unusableItems.map((item) => ({ ...item, scope: coverageKey })),
        ],
        coverage: { ...snapshot.coverage, [coverageKey]: true },
      };
      try {
        admitWorkshopTavernSnapshotSize(candidate, 'snapshot-encoding');
        snapshot = candidate;
      } catch (error) {
        if (!isWorkshopTavernSnapshotCapacityError(error)) throw error;
      }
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
      characterId: state.characterId,
      installationId,
      expectedRevision,
      managedWorldbook: ownership.managed,
      inventory,
      sources,
      blocked,
    };
  }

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
  async #readFinal<Result>(
    scope: HostOperationScope,
    target: Readonly<{ operation: string; field: WorkshopTavernFailureDiagnostic['field'] }>,
    actionEpoch: number,
    writes: readonly ApplyWriteRecord[],
    read: (scope: HostOperationScope) => Promise<Result>,
  ): Promise<Result> {
    const first = scope.child(target.operation);
    let firstFailure: unknown;
    try {
      const result = await read(first);
      first.end();
      return result;
    } catch (cause) {
      // Releases what the failed read still owns before the next read starts.
      first.end();
      if (!this.#isActionCurrent(actionEpoch)) throw new WorkshopTavernFinalCaptureError(cause);
      firstFailure = cause;
    }
    const diagnostic = safeFailureDiagnostic(
      firstFailure,
      { stage: 'apply-final-verification', field: target.field },
      false,
    );
    let result: Result;
    try {
      result = await read(scope);
    } catch (cause) {
      throw new WorkshopTavernFinalCaptureError(
        cause,
        Object.freeze({ diagnostic, ...readHostFailureEvidence(firstFailure) }),
      );
    }
    // An ended read can still report the failure it ended with.
    first.fail(firstFailure, {
      diagnostic,
      partial: true,
      persistence: applyPersistenceEvidence(writes, true),
      verification: applyVerificationEvidence(firstFailure, true, true),
      recovery: 'readback-recovered',
    });
    return result;
  }

  async #captureSnapshot(
    action: HostOperationScope,
    message: Extract<WorkshopTavernFrameMessage, {
      type: 'capture-snapshot';
    }>,
    emit: Emit,
    actionEpoch: number,
  ): Promise<void> {
    try {
      await this.pinCurrentCharacter(emit);
      if (!this.#isActionCurrent(actionEpoch)) {
        this.#emitFailure(emit, message.actionId, this.#endStale(action), false);
        return;
      }
      const capture = await this.#captureCurrent(action, undefined, this.#previewFreshness());
      if (!this.#isActionCurrent(actionEpoch)) {
        this.#emitFailure(emit, message.actionId, this.#endStale(action), false);
        return;
      }
      const snapshotBytes = encodeAdmittedWorkshopTavernSnapshot(capture.snapshot);
      this.#capture = capture;
      this.#prepared = null;
      this.#emit(emit, {
        type: 'snapshot',
        actionId: message.actionId,
        snapshotId: capture.snapshot.snapshotId,
        snapshotBytes,
      });
    } catch (error) {
      if (!this.#isActionCurrent(actionEpoch)) {
        this.#emitFailure(emit, message.actionId, this.#endStale(action), false);
        return;
      }
      const diagnostic = safeFailureDiagnostic(error, { stage: 'content-projection' });
      // The failed capture produced no Ledger, which is not an empty installation.
      const ledger = capturedLedgerEvidence(null);
      action.fail(error, { diagnostic, partial: false, ledger });
      this.#emitFailure(
        emit,
        message.actionId,
        'host-incompatible',
        false,
        diagnostic,
        wireFailureEvidence({ error, ledger }),
      );
    }
  }

  async #prepare(
    action: HostOperationScope,
    message: Extract<WorkshopTavernFrameMessage, {
      type: 'prepare-apply';
    }>,
    emit: Emit,
    actionEpoch: number,
  ): Promise<void> {
    let failureDiagnostic: WorkshopTavernFailureDiagnostic = {
      stage: 'action-input',
      field: 'plan',
    };
    try {
      const capture = this.#capture;
      if (!capture) throw new WorkshopTavernHostError('snapshot-unavailable', 'Snapshot is unavailable');
      const { plan, registrySnapshot, artifacts } = message;
      failureDiagnostic = { stage: 'plan-validation', field: 'plan' };
      assertPlanClosure(capture, plan);
      failureDiagnostic = {
        stage: 'artifact-verification',
        field: 'artifacts',
      };
      const verification = await this.#artifactVerifier.verify({
        plan,
        registrySnapshot,
        artifacts,
      });
      failureDiagnostic = {
        stage: 'target-materialization',
        field: 'plan',
      };
      const evidence = verifiedEvidenceLookup(plan, verification);
      const source = materializeApplySource(capture, plan, evidence);
      const target = materializeApplyTarget(
        capture,
        plan,
        source,
        evidence,
        this.#createRegexId,
        this.#createScriptId,
      );
      const scope = createApplyReadbackScope(capture, plan, source, target);
      const planHash = await applyHash(plan, target);
      if (!this.#isActionCurrent(actionEpoch)) {
        this.#emitFailure(emit, message.actionId, this.#endStale(action), false);
        return;
      }
      const previewId = this.#createOpaqueId();
      const preparedPlan: PreparedPlan = {
        previewId,
        capture,
        plan,
        verification,
        source,
        target,
        planHash,
      };
      const sourceState = normalizeApplyState(capture, scope);
      const prepared: PreparedRecord = {
        ...preparedPlan,
        scope,
        sourceState,
        targetState: buildTargetState(preparedPlan, sourceState, scope),
      };
      buildCapacityCheckedMutations(prepared, this.#createOpaqueId);
      this.#prepared = prepared;
      this.#emit(emit, {
        type: 'prepared',
        actionId: message.actionId,
        snapshotId: capture.snapshot.snapshotId,
        previewId,
        planHash,
      });
    } catch (error) {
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
      // A capacity refusal is the target's size, not a fault to report.
      if (!isWorkshopTavernSnapshotCapacityError(error)) {
        action.fail(error, {
          diagnostic,
          partial: false,
          ledger,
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
        wireFailureEvidence({ error, ledger }),
      );
    }
  }

  async #checkWorldbookCaches(
    action: HostOperationScope,
    targets: readonly { name: string; expected: WorkshopTavernWorldbookProjection | null; ifAvailable?: boolean }[],
    stage: (diagnostic: WorkshopTavernFailureDiagnostic) => void,
  ): Promise<void> {
    if (targets.length === 0 || this.#adapter.checkWorldbookCache === undefined) return;
    stage({ stage: 'apply-preflight', field: 'worldbook' });
    for (const { name, expected, ifAvailable } of targets) {
      action.throwIfEnded();
      await this.#adapter.checkWorldbookCache(name, expected, {
        signal: action.signal, ...(ifAvailable ? { ifAvailable: true } : {}),
      });
    }
  }

  async #apply(
    action: HostOperationScope,
    message: Extract<WorkshopTavernFrameMessage, {
      type: 'apply-prepared';
    }>,
    emit: Emit,
    actionEpoch: number,
  ): Promise<void> {
    const prior = this.#outcomeOf(message.actionId);
    if (prior) {
      this.#replayOutcome(emit, message.actionId, prior);
      return;
    }

    const prepared = this.#prepared;
    if (!prepared || prepared.previewId !== message.previewId) {
      this.#emitFailure(emit, message.actionId, 'stale', false);
      return;
    }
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
    const writer = createApplyWriter(() => this.#isActionCurrent(actionEpoch), action.timers);
    const { writes } = writer.state;
    const chatChanges = this.#chatChanges;
    let failureDiagnostic: WorkshopTavernFailureDiagnostic = {
      stage: 'apply-preflight',
      field: 'snapshot',
    };
    const writeMutation = (
      field: NonNullable<WorkshopTavernFailureDiagnostic['field']>,
      ...args: Parameters<typeof writer.write>
    ) => {
      // A close during the preceding write belongs to that write's diagnostic.
      if (this.#closed) throw new TypeError('Controller session was invalidated');
      failureDiagnostic = { stage: 'apply-write', field };
      return writer.write(...args);
    };
    try {
      const preflight = await this.#captureCurrent(
        action,
        prepared.capture.installationId,
      );
      if (!this.#isActionCurrent(actionEpoch)) {
        throw new TypeError('Controller session was invalidated');
      }
      if (!preflightMatches(prepared, preflight)) {
        const outcome: ApplyOutcome = {
          kind: 'failure',
          code: 'stale',
          partial: false,
          diagnostic: failureDiagnostic,
          evidence: wireFailureEvidence({
            ledger: capturedLedgerEvidence(prepared.capture),
            persistence: applyPersistenceEvidence(writes, false),
          }),
        };
        this.#recordOutcome(message.actionId, outcome);
        this.#emitFailure(
          emit,
          message.actionId,
          outcome.code,
          outcome.partial,
          outcome.diagnostic,
          outcome.evidence,
        );
        return;
      }
      if (!verifiedRegistryAuthorityIsCurrent(
        prepared.verification.registry,
        this.#now,
      )) {
        const diagnostic: WorkshopTavernFailureDiagnostic = {
          stage: 'artifact-verification',
          field: 'registry-snapshot',
        };
        const outcome: ApplyOutcome = {
          kind: 'failure',
          code: 'verification-failed',
          partial: false,
          diagnostic,
          evidence: wireFailureEvidence({
            ledger: capturedLedgerEvidence(prepared.capture),
            persistence: applyPersistenceEvidence(writes, false),
          }),
        };
        this.#recordOutcome(message.actionId, outcome);
        this.#emitFailure(
          emit,
          message.actionId,
          outcome.code,
          outcome.partial,
          outcome.diagnostic,
          outcome.evidence,
        );
        return;
      }

      // Local content and script runtime state can grow without changing the
      // plan's owned read set. Budget the fresh target before the first write;
      // an overflow is the same refusal as at preparation, not a host fault.
      const { regexMutation, scriptMutation, primarySwitches } =
        buildCapacityCheckedMutations(prepared, this.#createOpaqueId, preflight);

      const primaryWrites = [...primarySwitches]
        .filter(([, changes]) => changes.some((change) => change.expectedEnabled !== change.enabled))
        .map(([name, changes]) => ({ name, changes, expected: findWorldbook(preflight.state, name) ?? null }));
      const managedTarget = prepared.targetState.managedWorldbook!;
      const managedWrite = managedTarget === prepared.sourceState.managedWorldbook ? null : {
        name: managedTarget.name,
        entries: managedTarget.entries,
        expected: findWorldbook(preflight.state, managedTarget.name) ?? null,
      };
      await this.#checkWorldbookCaches(
        action,
        managedWrite === null ? primaryWrites : [...primaryWrites, managedWrite],
        (diagnostic) => { failureDiagnostic = diagnostic; },
      );
      if (!this.#isActionCurrent(actionEpoch)) {
        throw new TypeError('Controller session was invalidated');
      }

      this.#activeApplyMutating = true;
      this.#emit(emit, {
        type: 'apply-state',
        actionId: message.actionId,
        state: 'mutating',
      });
      if (!this.#isActionCurrent(actionEpoch)) {
        throw new TypeError('Controller session was invalidated');
      }

      if (regexMutationChangesState(preflight, regexMutation)) {
        await writeMutation(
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
        await writeMutation(
          'character-scripts', 'character-scripts',
          (assertCanSubmit) => this.#adapter.mutateCharacterScripts(scriptWrite, assertCanSubmit),
        );
        // The writer confirmed that Helper loaded the stored collection.
        this.#scriptActivationUnconfirmed = false;
      }

      for (const { name, changes, expected } of primaryWrites) {
        await writeMutation(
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
        await writeMutation(
          'worldbook', 'managed-worldbook',
          (assertCanSubmit) => this.#adapter.replaceWorldbook(
            managedWrite.name, managedWrite.expected, managedWrite.entries, assertCanSubmit,
          ),
        );
      }

      if (prepared.capture.managedWorldbook?.bound !== true) {
        await writeMutation(
          'worldbook-bindings', 'character-binding',
          (assertCanSubmit) => this.#adapter.rebindCurrentCharacter(
            prepared.capture.characterId,
            preflight.state.bindings,
            prepared.targetState.bindings,
            assertCanSubmit,
          ),
        );
      }

      if (this.#closed) throw new TypeError('Controller session was invalidated');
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
      let finalCapture: CaptureRecord;
      try {
        finalCapture = await this.#readFinal(
          action,
          { operation: 'final capture', field: 'snapshot' },
          actionEpoch,
          writes,
          (scope) => {
            this.#onApplyReadbackStarted();
            return this.#captureCurrent(scope, prepared.capture.installationId);
          },
        );
      } catch (error) {
        finalCaptureFailed = true;
        throw error;
      }
      if (!this.#isActionCurrent(actionEpoch)) {
        // Cancel is refused while mutating, so only a close reaches this point.
        throw new WorkshopTavernFinalSessionInvalidatedError(
          this.#pendingSessionInvalidation ?? 'session-closed',
        );
      }
      assertFinalReadbackMatchesTarget(prepared, finalCapture);
      const snapshotBytes = encodeAdmittedWorkshopTavernSnapshot(finalCapture.snapshot);
      // The complete durable comparison confirms the submitted Worldbook writes.
      writer.confirmSubmitted();
      this.#capture = finalCapture;
      const outcome: ApplyOutcome = {
        kind: 'result',
        sourceSnapshotId: prepared.capture.snapshot.snapshotId,
        snapshotId: finalCapture.snapshot.snapshotId,
        snapshotBytes,
      };
      this.#recordOutcome(message.actionId, outcome);
      // Publish from the state we just verified, before the terminal can
      // release the runtime's mutation latch. Projection failure is separate
      // from the successful persistence operation.
      void runHostOperation(
        this.#operation('post-apply runtime refresh', message.actionId),
        () => this.#onApplySucceeded(finalCapture),
      );
      this.#emit(emit, {
        type: 'result',
        actionId: message.actionId,
        sourceSnapshotId: outcome.sourceSnapshotId,
        snapshotId: outcome.snapshotId,
        snapshotBytes: Uint8Array.from(outcome.snapshotBytes),
        partial: false,
      });
      // Shown messages were rendered with the replaced scoped Regexes, and
      // SillyTavern's Regex panel and consent check read them on a chat load.
      // As the last step, re-render the chat this apply started in, once; a
      // failure leaves the recorded result as it is and submits nothing again.
      if (
        this.#adapter.reloadChat
        && this.#chatChanges === chatChanges
        && writes.some(({ target }) => target === 'character-regexes')
      ) {
        const { characterId } = prepared.capture;
        void runHostOperation(
          this.#operation('post-apply chat reload', message.actionId),
          () => this.#adapter.reloadChat!(characterId),
        );
      }
    } catch (error) {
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
        refusal: capacityRefusal ? { diagnostic: error.diagnostic, expected: true } : null,
        ledger: capturedLedgerEvidence(prepared.capture),
        report: {
          scope: {
            cardRegexCount: prepared.scope.cardRegexes.length,
            primaryWorldbookEntryCount: prepared.scope.primaryWorldbooks.length,
          },
          environment: prepared.capture.state.environment,
          coverage: prepared.capture.state.coverage,
        },
      });
    } finally {
      await this.#releaseMutation(writer);
    }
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
    const evidence = wireFailureEvidence({ error, ledger, persistence, verification });
    if (code === 'session-invalid' || code === 'cancelled') {
      // Nothing was written: the mutation stopped because its session ended.
      action.end(code);
    } else if (!conflict && refusal?.expected !== true) {
      const firstReadback = error instanceof WorkshopTavernFinalCaptureError ? error.firstReadback : undefined;
      action.fail(error, {
        diagnostic,
        partial: mutated,
        ...input.report,
        ...(ledger === undefined ? {} : { ledger }),
        persistence,
        verification,
        ...(firstReadback === undefined ? {} : { firstReadback }),
        ...(evidence.cacheConflict === undefined ? {} : { cacheConflict: evidence.cacheConflict }),
      });
    }
    const outcome: ApplyOutcome = {
      kind: 'failure',
      code,
      partial: mutated,
      diagnostic,
      // The same facts the Tavern runtime reported, so the page agrees with it.
      evidence,
    };
    this.#recordOutcome(input.actionId, outcome);
    this.#replayOutcome(input.emit, input.actionId, outcome);
  }

  /**
   * The frame may acknowledge a mutation's terminal now. The host must still
   * wait for this queue before retiring the parent-owned mutation latch.
   */
  async #releaseMutation(writer: MutationProgress['writer']): Promise<void> {
    await writer.state.pendingWrite;
    this.#activeApplyMutating = false;
  }

  /** Repeats a mutation's exact terminal for a retried action ID. */
  #replayOutcome(emit: Emit, actionId: string, prior: ApplyOutcome): void {
    switch (prior.kind) {
      case 'result':
        this.#emit(emit, {
          type: 'result',
          actionId,
          sourceSnapshotId: prior.sourceSnapshotId,
          snapshotId: prior.snapshotId,
          snapshotBytes: Uint8Array.from(prior.snapshotBytes),
          partial: false,
        });
        return;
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
  async #readInstallations(
    scope: HostOperationScope,
    touched: readonly string[] = [],
  ): Promise<MaintenanceRead> {
    const capabilities = this.#adapter.installationMaintenance;
    if (capabilities === null) throw maintenanceUnavailable();
    scope.throwIfEnded();
    const reader = this.#adapter.createReadScope({ freshness: 'durable' });
    const withdraw = scope.defer(() => reader.close());
    try {
      const scan = await reader.scanInstallations();
      if (this.#sessionCharacterId === null || scan.characterId !== this.#sessionCharacterId) {
        throw new WorkshopTavernHostError('character-changed', 'Workshop Tavern session character changed');
      }
      let links: WorkshopTavernCharacterLinks = {
        cards: [],
        complete: false,
        diagnostic: { stage: 'ownership-scan', field: 'worldbook-bindings', reason: 'host-capability-unavailable' },
      };
      if (capabilities.characterLinks) {
        links = await reader.describeCharacterLinks(otherClaimantIds(scan)).catch((error: unknown) => ({
          cards: [],
          complete: false,
          diagnostic: safeFailureDiagnostic(error, { stage: 'ownership-scan', field: 'worldbook-bindings' }),
        }));
      }
      scope.throwIfEnded();
      const books = new Map<string, WorkshopTavernWorldbookProjection>();
      // Repairs compare only the raw book, so a book with entries the content
      // model cannot represent is still repairable.
      for (const name of touched) books.set(name, await reader.readWorldbook(name, { fingerprintOnly: true }));
      return {
        view: classifyInstallations({
          scan,
          links,
          canDetachBindings: capabilities.detachWorldbookBinding,
          canDeleteWorldbooks: capabilities.deleteWorldbook,
        }),
        books,
      };
    } finally {
      withdraw();
      reader.close();
    }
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
    action.fail(error, { diagnostic, partial: false });
    this.#emitFailure(emit, actionId, 'host-incompatible', false, diagnostic, wireFailureEvidence({ error }));
  }

  async #inspectInstallations(
    action: HostOperationScope,
    message: Extract<WorkshopTavernFrameMessage, { type: 'inspect-installations' }>,
    emit: Emit,
    actionEpoch: number,
  ): Promise<void> {
    try {
      if (this.#adapter.installationMaintenance === null) throw maintenanceUnavailable();
      await this.pinCurrentCharacter(emit);
      if (!this.#isActionCurrent(actionEpoch)) {
        this.#emitFailure(emit, message.actionId, this.#endStale(action), false);
        return;
      }
      const read = await this.#readInstallations(action);
      if (!this.#isActionCurrent(actionEpoch)) {
        this.#emitFailure(emit, message.actionId, this.#endStale(action), false);
        return;
      }
      const { inspection, table } = projectInstallationInspection(read.view, this.#createOpaqueId);
      this.#maintenanceHandles = table;
      this.#preparedMaintenance = null;
      this.#emit(emit, { type: 'installations', actionId: message.actionId, inspection });
    } catch (error) {
      this.#failMaintenanceAction(action, emit, message.actionId, actionEpoch, error);
    }
  }

  async #prepareMaintenance(
    action: HostOperationScope,
    message: Extract<WorkshopTavernFrameMessage, { type: 'prepare-maintenance' }>,
    emit: Emit,
    actionEpoch: number,
  ): Promise<void> {
    try {
      if (this.#adapter.installationMaintenance === null) throw maintenanceUnavailable();
      this.#preparedMaintenance = null;
      const repairs = resolveMaintenanceRepairs(this.#maintenanceHandles, message.inspectionId, message.repairs);
      const touchedWorldbooks = maintenanceTouchedWorldbooks(repairs);
      const read = await this.#readInstallations(action, touchedWorldbooks);
      const plan = await planMaintenanceRepairs(read, repairs);
      if (!this.#isActionCurrent(actionEpoch)) {
        this.#emitFailure(emit, message.actionId, this.#endStale(action), false);
        return;
      }
      const previewId = this.#createOpaqueId();
      this.#preparedMaintenance = { previewId, plan, touchedWorldbooks };
      this.#emit(emit, {
        type: 'maintenance-prepared',
        actionId: message.actionId,
        inspectionId: message.inspectionId,
        previewId,
        planHash: plan.planHash,
        summary: plan.summary,
      });
    } catch (error) {
      this.#failMaintenanceAction(action, emit, message.actionId, actionEpoch, error);
    }
  }

  /**
   * Applies a prepared repair like a prepared apply: one writer, a fresh
   * durable preflight that must equal the prepared facts before any write, a
   * fence before every write, partial apply after any successful write, and
   * a final durable inspection that must show the planned result.
   */
  async #applyMaintenance(
    action: HostOperationScope,
    message: Extract<WorkshopTavernFrameMessage, { type: 'apply-maintenance' }>,
    emit: Emit,
    actionEpoch: number,
  ): Promise<void> {
    const prior = this.#outcomeOf(message.actionId);
    if (prior) {
      this.#replayOutcome(emit, message.actionId, prior);
      return;
    }
    const prepared = this.#preparedMaintenance;
    if (
      prepared === null
      || prepared.previewId !== message.previewId
      || prepared.plan.planHash !== message.planHash
    ) {
      this.#emitFailure(emit, message.actionId, 'stale', false);
      return;
    }
    const { plan } = prepared;
    // Every handle and prepared plan predates this mutation.
    this.#clearMaintenance();
    this.#prepared = null;
    this.#emit(emit, { type: 'apply-state', actionId: message.actionId, state: 'preflight' });

    let finalVerificationReached = false;
    let finalCaptureFailed = false;
    const writer = createApplyWriter(() => this.#isActionCurrent(actionEpoch), action.timers);
    let failureDiagnostic: WorkshopTavernFailureDiagnostic = { stage: 'apply-preflight', field: 'inspection' };
    const finish = (outcome: ApplyOutcome) => {
      this.#recordOutcome(message.actionId, outcome);
      this.#replayOutcome(emit, message.actionId, outcome);
    };
    try {
      const preflight = await this.#readInstallations(action, prepared.touchedWorldbooks);
      if (!this.#isActionCurrent(actionEpoch)) {
        throw new TypeError('Controller session was invalidated');
      }
      if (await maintenanceFactsDigest(preflight, plan.deletes.length > 0) !== plan.factsDigest) {
        finish({
          kind: 'failure',
          code: 'stale',
          partial: false,
          diagnostic: failureDiagnostic,
          evidence: wireFailureEvidence({ persistence: applyPersistenceEvidence(writer.state.writes, false) }),
        });
        return;
      }
      await this.#checkWorldbookCaches(
        action,
        [
          ...plan.detaches.map((name) => ({ name, expected: preflight.books.get(name) ?? null })),
          ...plan.deletes.map((name) => ({ name, expected: preflight.books.get(name) ?? null, ifAvailable: true })),
        ],
        (diagnostic) => { failureDiagnostic = diagnostic; },
      );
      if (!this.#isActionCurrent(actionEpoch)) throw new TypeError('Controller session was invalidated');
      this.#activeApplyMutating = true;
      this.#emit(emit, { type: 'apply-state', actionId: message.actionId, state: 'mutating' });
      // The card's ownership changes; a later apply must capture it again.
      this.#capture = null;
      await persistMaintenancePlan({
        adapter: this.#adapter,
        plan,
        preflight,
        write: writer.write,
        stage: (diagnostic) => { failureDiagnostic = diagnostic; },
      });

      this.#emit(emit, { type: 'apply-state', actionId: message.actionId, state: 'verifying' });
      failureDiagnostic = { stage: 'apply-final-verification', field: 'inspection' };
      finalVerificationReached = true;
      let final: MaintenanceRead;
      try {
        final = await this.#readFinal(
          action,
          { operation: 'final inspection', field: 'inspection' },
          actionEpoch,
          writer.state.writes,
          // Detached books are read whole: the persisted book is the verification.
          (scope) => this.#readInstallations(scope, plan.detaches),
        );
      } catch (error) {
        finalCaptureFailed = true;
        throw error;
      }
      if (!this.#isActionCurrent(actionEpoch)) {
        throw new WorkshopTavernFinalSessionInvalidatedError(
          this.#pendingSessionInvalidation ?? 'session-closed',
        );
      }
      verifyMaintenanceResult(plan, final);
      writer.confirmSubmitted();
      const { inspection, table } = projectInstallationInspection(final.view, this.#createOpaqueId);
      this.#maintenanceHandles = table;
      finish({ kind: 'maintenance-result', previewId: message.previewId, inspection });
    } catch (error) {
      this.#failMutation({
        action,
        emit,
        actionId: message.actionId,
        actionEpoch,
        error,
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
    } finally {
      await this.#releaseMutation(writer);
    }
  }

  #emit(
    emit: Emit,
    message: HostMessageBody,
  ): void {
    emit(workshopTavernHostMessageDataSchemaV7.parse({
      source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
      channelId: this.#channelId,
      sessionNonce: this.#sessionNonce,
      ...message,
    }));
  }

  #emitFailure(
    emit: Emit,
    actionId: string,
    code: Extract<WorkshopTavernHostMessage, { type: 'failure' }>['code'],
    partial: boolean,
    diagnostic?: WorkshopTavernFailureDiagnostic,
    evidence: WorkshopTavernFailureEvidenceV3 = {},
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
