import { v4 as uuidv4 } from 'uuid';
import {
  WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
  workshopTavernHostMessageDataSchemaV5,
  type WorkshopTavernApplyPlanV2,
  type WorkshopTavernArtifactTransferV1,
  type WorkshopTavernFailureDiagnostic,
  type WorkshopTavernFailureEvidenceV2,
  type WorkshopTavernFrameMessage,
  type WorkshopTavernHostMessage,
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
  WorkshopTavernReadFreshness,
} from '../adapters';
import {
  WorkshopTavernAdapterError,
  WorkshopTavernMutationConflictError,
} from '../adapters';
import { workshopTavernWorldbookName } from '../domain';
import { WorkshopTavernHostError } from '../shared/diagnostics';
import { reportWorkshopTavernFailure } from '../runtime/console-diagnostics';

import { bytesToHex, applyHash, failureEvidenceRegexIds } from './support';
import {
  admitWorkshopTavernSnapshot,
  isWorkshopTavernSnapshotCapacityError,
} from './snapshot-admission';
import {
  findWorldbook,
  inspectManagedWorldbook,
  isPrimaryWorldbookMissing,
  inventoryMaps,
  readCharacterWorldbook,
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
  buildManagedWorldbook,
  createApplyReadbackScope,
  normalizeApplyState,
  normalizeApplyAdmissionState,
  buildTargetState,
  assertTargetSnapshotCapacity,
  buildRegexMutation,
  buildScriptMutation,
  regexMutationChangesState,
  scriptMutationChangesState,
  preflightMatches,
  primaryWorldbookChanges,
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
  type ApplyWriteTarget,
  type SessionInvalidationReason,
} from './failure-diagnostic';

/** Report an unconfirmed write while retaining its fence until settlement. */
const HOST_MUTATION_TIMEOUT_MS = 60_000;

type Emit = (message: WorkshopTavernHostMessage) => void;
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
  onApplySucceeded?: () => Promise<void>;
}>;

type ApplyOutcome =
  | Readonly<{
    kind: 'result';
    sourceSnapshotId: string;
    snapshotId: string;
    snapshotBytes: Uint8Array;
  }>
  | Readonly<{
    kind: 'failure';
    code: Extract<WorkshopTavernHostMessage, { type: 'failure' }>['code'];
    partial: boolean;
    diagnostic?: WorkshopTavernFailureDiagnostic;
    evidence: WorkshopTavernFailureEvidenceV2;
  }>;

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
  const bytes = new Uint8Array(18);
  globalThis.crypto.getRandomValues(bytes);
  return `id_${bytesToHex(bytes)}`;
}

class WorkshopTavernFinalCaptureError extends TypeError {
  constructor(cause: unknown) {
    super('Final snapshot capture failed', { cause });
    this.name = 'WorkshopTavernFinalCaptureError';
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
  readonly #onApplySucceeded: () => Promise<void>;
  #capture: CaptureRecord | null = null;
  #prepared: PreparedRecord | null = null;
  #sessionCharacterId: string | null = null;
  #closed = false;
  #actionEpoch = 0;
  #actionQueue: Promise<void> = Promise.resolve();
  #pendingActionCount = 0;
  #activeApplyActionId: string | null = null;
  #activeApplyMutating = false;
  #pendingSessionInvalidation: SessionInvalidationReason | null = null;
  readonly #outcomes = new Map<string, ApplyOutcome>();
  readonly #activeReads = new Set<ReturnType<WorkshopTavernAdapter['createReadScope']>>();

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
    this.#onApplySucceeded = options.onApplySucceeded ?? (async () => undefined);
  }

  invalidate(): void {
    this.#closed = true;
    this.#actionEpoch += 1;
    this.#capture = null;
    this.#prepared = null;
    this.#cancelActiveReads();
  }

  /** Includes a timed-out write that may still finish after its failure was delivered. */
  whenIdle(): Promise<void> {
    return this.#actionQueue;
  }

  /**
   * A cancelled or closed session no longer needs its pending capture reads.
   * While an apply mutates, its readback continues so the outcome stays known.
   */
  #cancelActiveReads(): void {
    if (this.#activeApplyMutating) return;
    for (const reader of this.#activeReads) reader.close();
  }

  async pinCurrentCharacter(emit: Emit): Promise<void> {
    if (this.#closed || this.#sessionCharacterId !== null) return;
    try {
      const characterId = await this.#adapter.getCurrentCharacterId();
      if (this.#closed) return;
      this.#sessionCharacterId = characterId;
    } catch (error) {
      if (this.#closed) return;
      reportWorkshopTavernFailure('character pinning', error);
      this.#invalidateForCharacterChange(emit);
    }
  }

  async handleCharacterChange(emit: Emit): Promise<void> {
    if (this.#closed) return;
    const pinned = this.#sessionCharacterId;
    if (pinned === null) {
      await this.pinCurrentCharacter(emit);
      return;
    }
    try {
      const characterId = await this.#adapter.getCurrentCharacterId();
      if (this.#closed || this.#sessionCharacterId !== pinned) return;
      if (characterId !== pinned) this.#invalidateForCharacterChange(emit);
    } catch (error) {
      if (this.#closed || this.#sessionCharacterId !== pinned) return;
      reportWorkshopTavernFailure('character change validation', error);
      this.#invalidateForCharacterChange(emit);
    }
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
    const isBusinessAction = message.type === 'capture-snapshot'
      || message.type === 'prepare-apply'
      || message.type === 'apply-prepared';
    if (isBusinessAction && this.#activeApplyActionId !== null) {
      this.#emitFailure(emit, message.actionId, 'busy', false);
      return;
    }
    if (message.type === 'apply-prepared') {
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
        message.type === 'apply-prepared'
        && this.#activeApplyActionId === message.actionId
      ) {
        this.#activeApplyActionId = null;
        this.#activeApplyMutating = false;
      }
      this.#pendingActionCount -= 1;
      this.#emitPendingSessionInvalidation(emit);
    });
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
          },
        });
        return;
      case 'capture-snapshot':
        await this.#captureSnapshot(message, emit, actionEpoch);
        return;
      case 'prepare-apply':
        await this.#prepare(message, emit, actionEpoch);
        return;
      case 'apply-prepared':
        await this.#apply(message, emit, actionEpoch);
        return;
      case 'cancel':
        return;
      case 'dismiss-modal':
        return;
    }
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
    this.#cancelActiveReads();
    this.#emitFailure(emit, message.actionId, 'cancelled', false);
  }

  #isActionCurrent(actionEpoch: number): boolean {
    return !this.#closed && this.#actionEpoch === actionEpoch;
  }

  /**
   * A preview may show the current Tavern session. Apply preflight and final
   * readback stay durable. After an apply finds the observed state stale, a
   * session preview could repeat that stale view, so later previews read
   * persistence until another apply outcome replaces it.
   */
  #previewFreshness(): WorkshopTavernReadFreshness {
    const outcome = [...this.#outcomes.values()].at(-1);
    return outcome?.kind === 'failure' && outcome.code === 'stale' ? 'durable' : 'session';
  }

  async #captureCurrent(
    installationHint?: string,
    freshness: WorkshopTavernReadFreshness = 'durable',
  ): Promise<CaptureRecord> {
    const reader = this.#adapter.createReadScope({ freshness });
    this.#activeReads.add(reader);
    try {
      return await this.#captureFrom(reader, installationHint);
    } finally {
      this.#activeReads.delete(reader);
      reader.close();
    }
  }

  async #captureFrom(
    reader: ReturnType<WorkshopTavernAdapter['createReadScope']>,
    installationHint?: string,
  ): Promise<CaptureRecord> {
    const scan = await reader.scanOwnership();
    if (
      this.#sessionCharacterId === null
      || scan.characterId !== this.#sessionCharacterId
    ) {
      throw new WorkshopTavernHostError('character-changed', 'Workshop Tavern session character changed');
    }
    const ownership = inspectManagedWorldbook(scan);
    const projectedWorldbookNames = new Set<string>();
    const primaryWorldbookMissing = isPrimaryWorldbookMissing(scan, ownership.managed?.name);
    if (scan.bindings.primary !== null && !primaryWorldbookMissing) {
      projectedWorldbookNames.add(scan.bindings.primary);
    }
    if (ownership.managed !== null) {
      projectedWorldbookNames.add(ownership.managed.name);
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
        (name) => readCharacterWorldbook(reader, name, ownership.managed?.name),
      )),
      reader.captureCharacterRegexes(),
      // Required content when the host can install scripts, like character Regex.
      // A collection no one can read only turns script features off.
      reader.captureCharacterScripts().catch((error: unknown) => {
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
          diagnostics.push({ code: 'installation-drift' });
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
    let snapshotBytes = admitWorkshopTavernSnapshot(snapshot, 'snapshot-encoding');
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
        snapshotBytes = admitWorkshopTavernSnapshot(candidate, 'snapshot-encoding');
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
      snapshotBytes,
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
   * The capture that decides an apply's outcome. It runs only after every
   * write returned confirmed, so a read that fails says nothing about the saved
   * state. While the session is current it gets one more read through the same
   * capture path, never another write: the second capture either verifies the
   * target, finds drift, or fails again and leaves the apply written but
   * unverified. The first failure is reported, so a stalled host stays visible.
   */
  async #captureFinal(
    installationHint: string,
    actionEpoch: number,
    actionId: string,
    writes: readonly ApplyWriteRecord[],
  ): Promise<CaptureRecord> {
    try {
      return await this.#captureCurrent(installationHint);
    } catch (cause) {
      if (!this.#isActionCurrent(actionEpoch)) throw cause;
      reportWorkshopTavernFailure('final capture', cause, actionId, {
        diagnostic: safeFailureDiagnostic(
          cause,
          { stage: 'apply-final-verification', field: 'snapshot' },
          false,
        ),
        partial: true,
        persistence: applyPersistenceEvidence(writes, true),
        verification: applyVerificationEvidence(cause, true, true),
        recovery: 'readback-retried',
      });
      return await this.#captureCurrent(installationHint);
    }
  }

  async #captureSnapshot(
    message: Extract<WorkshopTavernFrameMessage, {
      type: 'capture-snapshot';
    }>,
    emit: Emit,
    actionEpoch: number,
  ): Promise<void> {
    try {
      await this.pinCurrentCharacter(emit);
      if (!this.#isActionCurrent(actionEpoch)) {
        this.#emitFailure(
          emit,
          message.actionId,
          this.#closed ? 'session-invalid' : 'cancelled',
          false,
        );
        return;
      }
      const capture = await this.#captureCurrent(undefined, this.#previewFreshness());
      if (!this.#isActionCurrent(actionEpoch)) {
        this.#emitFailure(
          emit,
          message.actionId,
          this.#closed ? 'session-invalid' : 'cancelled',
          false,
        );
        return;
      }
      this.#capture = capture;
      this.#prepared = null;
      this.#emit(emit, {
        type: 'snapshot',
        actionId: message.actionId,
        snapshotId: capture.snapshot.snapshotId,
        snapshotBytes: capture.snapshotBytes,
      });
    } catch (error) {
      if (!this.#isActionCurrent(actionEpoch)) {
        this.#emitFailure(
          emit,
          message.actionId,
          this.#closed ? 'session-invalid' : 'cancelled',
          false,
        );
        return;
      }
      const diagnostic = safeFailureDiagnostic(error, { stage: 'content-projection' });
      // The failed capture produced no Ledger, which is not an empty installation.
      const ledger = capturedLedgerEvidence(null);
      reportWorkshopTavernFailure('snapshot capture', error, message.actionId, {
        diagnostic,
        partial: false,
        ledger,
      });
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
      const scope = createApplyReadbackScope(capture, plan, source);
      const planHash = await applyHash(plan, target);
      if (!this.#isActionCurrent(actionEpoch)) {
        this.#emitFailure(
          emit,
          message.actionId,
          this.#closed ? 'session-invalid' : 'cancelled',
          false,
        );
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
        sourceAdmissionState: normalizeApplyAdmissionState(capture, scope),
        targetState: buildTargetState(preparedPlan, sourceState),
      };
      assertTargetSnapshotCapacity(prepared, this.#createOpaqueId);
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
        this.#emitFailure(
          emit,
          message.actionId,
          this.#closed ? 'session-invalid' : 'cancelled',
          false,
        );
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
      if (!isWorkshopTavernSnapshotCapacityError(error)) {
        reportWorkshopTavernFailure('apply preparation', error, message.actionId, {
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

  async #apply(
    message: Extract<WorkshopTavernFrameMessage, {
      type: 'apply-prepared';
    }>,
    emit: Emit,
    actionEpoch: number,
  ): Promise<void> {
    const prior = this.#outcomes.get(message.actionId);
    if (prior) {
      if (prior.kind === 'result') {
        this.#emit(emit, {
          type: 'result',
          actionId: message.actionId,
          sourceSnapshotId: prior.sourceSnapshotId,
          snapshotId: prior.snapshotId,
          snapshotBytes: Uint8Array.from(prior.snapshotBytes),
          partial: false,
        });
      } else {
        this.#emitFailure(
          emit,
          message.actionId,
          prior.code,
          prior.partial,
          prior.diagnostic,
          prior.evidence,
        );
      }
      return;
    }

    const prepared = this.#prepared;
    if (!prepared || prepared.previewId !== message.previewId) {
      this.#emitFailure(emit, message.actionId, 'stale', false);
      return;
    }
    this.#prepared = null;
    this.#emit(emit, {
      type: 'apply-state',
      actionId: message.actionId,
      state: 'preflight',
    });

    let mutated = false;
    let finalVerificationReached = false;
    let finalCaptureFailed = false;
    let pendingWrite: Promise<void> | undefined;
    const writes: ApplyWriteRecord[] = [];
    const writeMutation = async (
      target: ApplyWriteTarget,
      operation: () => Promise<void>,
    ): Promise<void> => {
      if (!this.#isActionCurrent(actionEpoch)) {
        throw new TypeError('Controller session was invalidated');
      }
      const startedAt = performance.now();
      const record = (outcome: ApplyWriteRecord['outcome']) => {
        writes.push({ target, outcome, elapsedMs: Math.round(performance.now() - startedAt) });
      };
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const write = operation();
        await Promise.race([
          write,
          new Promise<never>((_resolve, reject) => {
            timer = setTimeout(() => {
              // The failure stops the remaining plan, but does not cancel this
              // host call or release the writer while it can still take effect.
              pendingWrite = write.catch(() => undefined);
              reject(Object.assign(new WorkshopTavernHostError(
                'host-operation-timeout',
                `SillyTavern ${target} write was not confirmed after ${HOST_MUTATION_TIMEOUT_MS} ms`,
              ), {
                writeTarget: target,
                timeoutMs: HOST_MUTATION_TIMEOUT_MS,
                elapsedMs: Math.round(performance.now() - startedAt),
              }));
            }, HOST_MUTATION_TIMEOUT_MS);
          }),
        ]);
        mutated = true;
        record('confirmed');
      } catch (error) {
        if (error instanceof WorkshopTavernMutationConflictError) {
          record('conflict-not-applied');
        } else if (error instanceof WorkshopTavernAdapterError && error.submission === 'not-submitted') {
          record('not-submitted');
        } else {
          // A timeout or lost response does not prove that nothing was written.
          mutated = true;
          record('unknown');
        }
        throw error;
      } finally {
        clearTimeout(timer);
      }
    };
    let failureDiagnostic: WorkshopTavernFailureDiagnostic = {
      stage: 'apply-preflight',
      field: 'snapshot',
    };
    try {
      const preflight = await this.#captureCurrent(
        prepared.capture.installationId,
      );
      if (!this.#isActionCurrent(actionEpoch)) {
        throw new TypeError('Controller session was invalidated');
      }
      if (
        preflight.characterId !== prepared.capture.characterId
        || !preflightMatches(prepared, preflight)
      ) {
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
        this.#outcomes.set(message.actionId, outcome);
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
        this.#outcomes.set(message.actionId, outcome);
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
      assertTargetSnapshotCapacity(prepared, this.#createOpaqueId, preflight);
      this.#activeApplyMutating = true;
      this.#emit(emit, {
        type: 'apply-state',
        actionId: message.actionId,
        state: 'mutating',
      });
      if (!this.#isActionCurrent(actionEpoch)) {
        throw new TypeError('Controller session was invalidated');
      }

      const regexMutation = buildRegexMutation(prepared, preflight);
      if (regexMutationChangesState(preflight, regexMutation)) {
        failureDiagnostic = { stage: 'apply-write', field: 'regexes' };
        await writeMutation(
          'character-regexes',
          () => this.#adapter.mutateCharacterRegexes(regexMutation),
        );
        if (this.#closed) throw new TypeError('Controller session was invalidated');
      }

      // Character content first: the script writer confirms persistence and
      // only then lets Tavern Helper start, restart or stop the scripts.
      const scriptMutation = buildScriptMutation(prepared, preflight);
      if (scriptMutation !== null && scriptMutationChangesState(scriptMutation)) {
        failureDiagnostic = { stage: 'apply-write', field: 'character-scripts' };
        await writeMutation(
          'character-scripts',
          () => this.#adapter.mutateCharacterScripts(scriptMutation),
        );
        if (this.#closed) throw new TypeError('Controller session was invalidated');
      }

      const worldbookChanges = primaryWorldbookChanges(prepared, preflight);
      for (const [name, changes] of worldbookChanges) {
        if (changes.every((change) => change.expectedEnabled === change.enabled)) {
          continue;
        }
        failureDiagnostic = { stage: 'apply-write', field: 'worldbook' };
        await writeMutation(
          'primary-worldbook',
          () => this.#adapter.setWorldbookEntriesEnabled(name, changes),
        );
        if (this.#closed) throw new TypeError('Controller session was invalidated');
      }

      const managedEntries = buildManagedWorldbook(prepared);
      const managedName = prepared.target.managedName;
      const expectedManagedWorldbook = findWorldbook(
        preflight.state,
        managedName,
      ) ?? null;
      failureDiagnostic = { stage: 'apply-write', field: 'worldbook' };
      await writeMutation(
        'managed-worldbook',
        () => this.#adapter.replaceWorldbook(
          managedName,
          expectedManagedWorldbook,
          managedEntries,
        ),
      );
      if (this.#closed) throw new TypeError('Controller session was invalidated');

      if (prepared.capture.managedWorldbook?.bound !== true) {
        failureDiagnostic = {
          stage: 'apply-write',
          field: 'worldbook-bindings',
        };
        await writeMutation(
          'character-binding',
          () => this.#adapter.rebindCurrentCharacter(
            prepared.capture.characterId,
            preflight.state.bindings,
            prepared.targetState.bindings,
          ),
        );
        if (this.#closed) throw new TypeError('Controller session was invalidated');
      }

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
        finalCapture = await this.#captureFinal(
          prepared.capture.installationId,
          actionEpoch,
          message.actionId,
          writes,
        );
      } catch (cause) {
        finalCaptureFailed = true;
        throw new WorkshopTavernFinalCaptureError(cause);
      }
      if (!this.#isActionCurrent(actionEpoch)) {
        // Cancel is refused while mutating, so only a close reaches this point.
        throw new WorkshopTavernFinalSessionInvalidatedError(
          this.#pendingSessionInvalidation ?? 'session-closed',
        );
      }
      assertFinalReadbackMatchesTarget(prepared, finalCapture);
      this.#capture = finalCapture;
      const outcome: ApplyOutcome = {
        kind: 'result',
        sourceSnapshotId: prepared.capture.snapshot.snapshotId,
        snapshotId: finalCapture.snapshot.snapshotId,
        snapshotBytes: finalCapture.snapshotBytes,
      };
      this.#outcomes.set(message.actionId, outcome);
      this.#emit(emit, {
        type: 'result',
        actionId: message.actionId,
        sourceSnapshotId: outcome.sourceSnapshotId,
        snapshotId: outcome.snapshotId,
        snapshotBytes: Uint8Array.from(outcome.snapshotBytes),
        partial: false,
      });
      void Promise.resolve()
        .then(() => this.#onApplySucceeded())
        .catch((error: unknown) => {
          reportWorkshopTavernFailure('post-apply runtime refresh', error);
        });
    } catch (error) {
      const conflict = error instanceof WorkshopTavernMutationConflictError
        && !mutated;
      const capacityRefusal = !mutated && isWorkshopTavernSnapshotCapacityError(error);
      const diagnostic = capacityRefusal ? error.diagnostic : safeFailureDiagnostic(
        error instanceof WorkshopTavernFinalCaptureError ? error.cause : error,
        !mutated
          && error instanceof WorkshopTavernAdapterError
          && error.submission === 'not-submitted'
          ? { ...failureDiagnostic, stage: 'apply-preflight' }
          : failureDiagnostic,
        false,
      );
      const ledger = capturedLedgerEvidence(prepared.capture);
      const persistence = applyPersistenceEvidence(writes, finalVerificationReached);
      const verification = applyVerificationEvidence(error, finalVerificationReached, finalCaptureFailed);
      if (!conflict && !capacityRefusal) {
        reportWorkshopTavernFailure('prepared apply', error, message.actionId, {
          diagnostic,
          partial: mutated,
          scope: {
            cardRegexCount: prepared.scope.cardRegexes.length,
            primaryWorldbookEntryCount: prepared.scope.primaryWorldbooks.length,
          },
          environment: prepared.capture.state.environment,
          coverage: prepared.capture.state.coverage,
          ledger,
          persistence,
          verification,
        });
      }
      const outcome: ApplyOutcome = {
        kind: 'failure',
        code: conflict
          ? 'stale'
          : mutated
            ? 'partial-apply'
            : this.#closed
              ? 'session-invalid'
              : !this.#isActionCurrent(actionEpoch)
                ? 'cancelled'
                : capacityRefusal ? 'verification-failed' : 'write-failed',
        partial: mutated,
        diagnostic,
        // The same facts the Tavern runtime reported, so the page agrees with it.
        evidence: wireFailureEvidence({ error, ledger, persistence, verification }),
      };
      this.#outcomes.set(message.actionId, outcome);
      this.#capture = null;
      this.#emitFailure(
        emit,
        message.actionId,
        outcome.code,
        outcome.partial,
        outcome.diagnostic,
        outcome.evidence,
      );
    } finally {
      // The frame may acknowledge the failure now. The host must still wait
      // for this queue before retiring the parent-owned mutation latch.
      await pendingWrite;
      this.#activeApplyMutating = false;
    }
  }

  #emit(
    emit: Emit,
    message: HostMessageBody,
  ): void {
    emit(workshopTavernHostMessageDataSchemaV5.parse({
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
    evidence: WorkshopTavernFailureEvidenceV2 = {},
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
