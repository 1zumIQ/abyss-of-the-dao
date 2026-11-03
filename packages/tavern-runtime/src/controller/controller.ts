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
  WorkshopTavernWriteResult,
} from '../adapters';
import {
  WorkshopTavernAdapterError,
  WorkshopTavernMutationConflictError,
} from '../adapters';
import { workshopTavernWorldbookName } from '../domain';
import { withHostWriteDeadline } from '../host-operations/deadline';
import { WorkshopTavernHostError, type HostOperationEnding } from '../host-operations/errors';
import type { HostFailureReporter } from '../host-operations/report';
import {
  createHostOperationScope,
  runHostOperation,
  type HostOperationScope,
} from '../host-operations/scope';
import { workshopTavernFailureReporter } from '../runtime/console-diagnostics';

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

type BusinessAction = Extract<WorkshopTavernFrameMessage, {
  type: 'capture-snapshot' | 'prepare-apply' | 'apply-prepared';
}>;

const actionOperations = {
  'capture-snapshot': 'snapshot capture',
  'prepare-apply': 'apply preparation',
  'apply-prepared': 'prepared apply',
} as const satisfies Record<BusinessAction['type'], string>;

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
  /** The next durable capture covers invalidations raised by earlier writes. */
  onApplyReadbackStarted?: () => void;
  onApplySucceeded?: (capture: Pick<CaptureRecord, 'state' | 'managedWorldbook' | 'inventory'>) => Promise<void>;
  /** Receives each failed operation once; tests observe reports through it. */
  reporter?: HostFailureReporter;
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
  readonly #onApplyReadbackStarted: () => void;
  readonly #onApplySucceeded: NonNullable<ControllerOptions['onApplySucceeded']>;
  readonly #reporter: HostFailureReporter;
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
  }

  invalidate(): void {
    this.#closed = true;
    this.#actionEpoch += 1;
    this.#capture = null;
    this.#prepared = null;
    this.#endActions('session-invalid');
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
      case 'prepare-apply':
      case 'apply-prepared':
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
    this.#endActions('cancelled');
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
      return await this.#captureFrom(reader, installationHint);
    } finally {
      withdraw();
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
   * host write finished, so a read that fails says nothing about the saved
   * state. While the session is current it gets one more read through the same
   * capture path, never another write: the second capture either verifies the
   * target, finds drift, or fails again and leaves the apply written but
   * unverified. The first failure is reported, so a stalled host stays visible.
   */
  async #captureFinal(
    scope: HostOperationScope,
    installationHint: string,
    actionEpoch: number,
    writes: readonly ApplyWriteRecord[],
  ): Promise<CaptureRecord> {
    this.#onApplyReadbackStarted();
    const first = scope.child('final capture');
    try {
      const capture = await this.#captureCurrent(first, installationHint);
      first.end();
      return capture;
    } catch (cause) {
      if (!this.#isActionCurrent(actionEpoch)) throw cause;
      first.fail(cause, {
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
      this.#onApplyReadbackStarted();
      return await this.#captureCurrent(scope, installationHint);
    }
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
      const scope = createApplyReadbackScope(capture, plan, source);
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

  async #apply(
    action: HostOperationScope,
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
      operation: () => Promise<WorkshopTavernWriteResult>,
    ): Promise<void> => {
      if (!this.#isActionCurrent(actionEpoch)) {
        throw new TypeError('Controller session was invalidated');
      }
      const startedAt = performance.now();
      const record = (outcome: ApplyWriteRecord['outcome']) => {
        writes.push({ target, outcome, elapsedMs: Math.round(performance.now() - startedAt) });
      };
      try {
        const result = await withHostWriteDeadline({
          writeTarget: target,
          // The failure stops the remaining plan, but does not cancel this
          // host call or release the writer while it can still take effect.
          onAbandoned: (pending) => { pendingWrite = pending.then(() => undefined); },
        }, operation);
        mutated = true;
        record(result === 'submitted' ? 'unknown' : 'confirmed');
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
      }
    };
    let failureDiagnostic: WorkshopTavernFailureDiagnostic = {
      stage: 'apply-preflight',
      field: 'snapshot',
    };
    try {
      const preflight = await this.#captureCurrent(
        action,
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
          () => this.#adapter.setWorldbookEntriesEnabled(
            name,
            changes,
            findWorldbook(preflight.state, name),
          ),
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
          action,
          prepared.capture.installationId,
          actionEpoch,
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
      // A native save event acknowledges submission, not persistence. Only the
      // complete durable comparison can confirm those Worldbook writes.
      writes.forEach((write, index) => {
        if (write.outcome === 'unknown') writes[index] = { ...write, outcome: 'confirmed' };
      });
      this.#capture = finalCapture;
      const outcome: ApplyOutcome = {
        kind: 'result',
        sourceSnapshotId: prepared.capture.snapshot.snapshotId,
        snapshotId: finalCapture.snapshot.snapshotId,
        snapshotBytes: finalCapture.snapshotBytes,
      };
      this.#outcomes.set(message.actionId, outcome);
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
      const code = conflict
        ? 'stale'
        : mutated
          ? 'partial-apply'
          : this.#closed
            ? 'session-invalid'
            : !this.#isActionCurrent(actionEpoch)
              ? 'cancelled'
              : capacityRefusal ? 'verification-failed' : 'write-failed';
      if (code === 'session-invalid' || code === 'cancelled') {
        // Nothing was written: the apply stopped because its session ended.
        action.end(code);
      } else if (!conflict && !capacityRefusal) {
        action.fail(error, {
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
        code,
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
