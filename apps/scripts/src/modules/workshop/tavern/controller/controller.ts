import { v4 as uuidv4 } from 'uuid';
import { digestWorkshopSha256 } from '@daoyuan/catalog/embed/protocol/workshop-crypto';
import {
  WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
  WORKSHOP_TAVERN_READ_LIMITS,
  WorkshopTavernSnapshotLimitError,
  encodeWorkshopTavernSnapshotBytesV5,
  formatWorkshopManagedEntryMarkerV1,
  isWorkshopTavernEntryInventoryContainedV1,
  isWorkshopTavernEntryInventoryExactV1,
  isWorkshopTavernPlanReleaseExactV1,
  parseWorkshopManagedEntryMarkerV1,
  workshopTavernObservedRegexSchemaV1,
  workshopTavernPlanReleaseKeyV1,
  workshopTavernReleaseCoordinateKeyV1,
  workshopTavernHostMessageDataSchemaV3,
  workshopTavernWorldbookEntrySchemaV2,
  type WorkshopTavernApplyPlanV1,
  type WorkshopTavernCardRegexStateV1,
  type WorkshopTavernPlanReleaseV1,
  type WorkshopTavernArtifactTransferV1,
  type WorkshopTavernFailureDiagnostic,
  type WorkshopTavernFrameMessage,
  type WorkshopTavernHostMessage,
  type WorkshopTavernObservedRegexV1,
  type WorkshopTavernRegistrySnapshotTransferV1,
  type WorkshopTavernSnapshotV3,
  type WorkshopTavernOwnershipEvidence,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';
import {
  canonicalJsonEquals,
  requireCanonicalJson,
} from '@daoyuan/schema/canonical-json';
import type { ImageV2 } from '@daoyuan/catalog/images';
import {
  projectWorkshopDymodRegexToTavernV2,
  projectWorkshopDymodWorldbookToLegacyTavernV1Observation,
  projectWorkshopDymodWorldbookToTavernV2,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/tavern-projector';
import {
  WorkshopDymodVerificationError,
  WorkshopDymodCryptoError,
  type WorkshopDymodVerifiedRegistryAuthority,
  type WorkshopDymodVerifiedRegistryRelease,
  type WorkshopDymodVerifiedReleaseEntry,
  type WorkshopDymodVerifiedReleaseMaterial,
  type WorkshopDymodVerifiedTransport,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/transport-verifier';

import type {
  CapturedWorkshopTavernState,
  WorkshopTavernAdapter,
  WorkshopTavernCharacterRegexCapture,
  WorkshopTavernCharacterRegexMutation,
  WorkshopTavernOwnershipScan,
  WorkshopTavernWorldbookEnabledChange,
} from '../adapters';
import {
  WorkshopTavernAdapterError,
  WorkshopTavernMutationConflictError,
  workshopTavernCharacterBindingsSchema,
} from '../adapters';
import {
  WORKSHOP_TAVERN_ENTRY_EXTRA_KEY,
  controlEntryKindOf,
  createWorkshopTavernControlEntry,
  decodeWorkshopTavernBindingEntry,
  decodeWorkshopTavernLedgerEntry,
  formatWorkshopTavernWorldbookEntryName,
  inspectWorkshopTavernEntryIdentity,
  inspectWorkshopTavernComponentSelectionEntry,
  toWorkshopTavernInstallationSummary,
  workshopTavernWorldbookName,
  workshopTavernEntryIdentityCodec,
  type WorkshopTavernCharacterBindingV1,
  type WorkshopTavernHostWorldbookEntry,
  type WorkshopTavernInstallationLedger,
  type WorkshopTavernComponentSelection,
} from '../domain';
import { diagnoseTavernHostFailure, WorkshopTavernHostError } from '../shared/diagnostics';
import { reportWorkshopTavernFailure } from '../runtime/console-diagnostics';
import type { WorkshopRuntimeEntity } from '../runtime/content';

const SOURCE_TARGET_APPLY_HASH_DOMAIN =
  'daoyuan.workshop.tavern.source-target-apply.v1';

type Emit = (message: WorkshopTavernHostMessage) => void;
type HostMessageBody =
  WorkshopTavernHostMessage extends infer Message
    ? Message extends WorkshopTavernHostMessage
      ? Omit<Message, 'source' | 'channelId' | 'sessionNonce'>
      : never
    : never;

export type WorkshopTavernArtifactVerifier = Readonly<{
  verify(input: Readonly<{
    plan: WorkshopTavernApplyPlanV1;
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
  now?: () => number;
  onApplySucceeded?: () => Promise<void>;
}>;

type ManagedWorldbook = Readonly<{
  name: string;
  bound: boolean;
  binding: WorkshopTavernCharacterBindingV1;
  ledger: WorkshopTavernInstallationLedger;
  componentSelection: WorkshopTavernComponentSelection | null;
  bindingEntry: WorkshopTavernHostWorldbookEntry;
  ledgerEntry: WorkshopTavernHostWorldbookEntry;
}>;

type WorldbookSource = Readonly<{
  kind: 'worldbook';
  worldbookName: string;
  uid: number;
  source: 'primary' | 'managed-additional';
}>;

type RegexSource = Readonly<{
  kind: 'regex';
  regexId: string;
}>;

type Source = WorldbookSource | RegexSource;

type CaptureRecord = Readonly<{
  state: CapturedWorkshopTavernState;
  characterRegexCapture: WorkshopTavernCharacterRegexCapture;
  snapshot: WorkshopTavernSnapshotV3;
  snapshotBytes: Uint8Array;
  characterId: string;
  installationId: string;
  expectedRevision: number;
  managedWorldbook: ManagedWorldbook | null;
  inventory: ReturnType<typeof inventoryMaps> | null;
  sources: ReadonlyMap<string, Source>;
  blocked: boolean;
}>;

type PreparedPlan = Readonly<{
  previewId: string;
  capture: CaptureRecord;
  plan: WorkshopTavernApplyPlanV1;
  verification: WorkshopDymodVerifiedTransport;
  source: MaterializedApplySource;
  target: MaterializedApplyTarget;
  planHash: string;
}>;

type ApplyReadbackScope = Readonly<{
  managedName: string;
  cardRegexes: readonly Readonly<{
    sourceId: string;
    identity: Readonly<{ id: string; scriptName: string }>;
  }>[];
  primaryWorldbooks: readonly Readonly<{
    sourceId: string;
    worldbookName: string;
    uid: number;
  }>[];
}>;

type NormalizedApplyState = Readonly<{
  characterId: string;
  blocked: boolean;
  bindings: CapturedWorkshopTavernState['bindings'];
  managedWorldbook: Readonly<{
    name: string;
    entries: readonly WorkshopTavernHostWorldbookEntry[];
  }> | null;
  workshopRegexes: readonly WorkshopTavernObservedRegexV1[];
  cardRegexes: readonly Readonly<{
    sourceId: string;
    regex: WorkshopTavernObservedRegexV1;
  }>[];
  primaryWorldbooks: readonly Readonly<{
    sourceId: string;
    worldbookName: string;
    uid: number;
    entry: WorkshopTavernHostWorldbookEntry;
  }>[];
}>;

type ApplyAdmissionState = Readonly<{
  applyState: NormalizedApplyState;
  coverage: CapturedWorkshopTavernState['coverage'];
  environment: CapturedWorkshopTavernState['environment'];
  externalRegexes: CapturedWorkshopTavernState['externalRegexes'];
}>;

type PreparedRecord = PreparedPlan & Readonly<{
  scope: ApplyReadbackScope;
  sourceAdmissionState: ApplyAdmissionState;
  targetState: NormalizedApplyState;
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
  }>;

type PlanEntryIdentity = Readonly<{
  packageId: string;
  version: string;
  artifactSha256: string;
  entryId: string;
  kind: 'worldbook' | 'character' | 'regex';
}>;

type ResolvedWorldbookEntry = Readonly<{
  identity: PlanEntryIdentity;
  entry: WorkshopTavernHostWorldbookEntry;
}>;

type ResolvedRegexEntry = Readonly<{
  identity: PlanEntryIdentity & Readonly<{ kind: 'regex' }>;
  expected: WorkshopTavernObservedRegexV1 | null;
  regex: WorkshopTavernObservedRegexV1;
  mutation: 'none' | 'enabled' | 'content-preserving-unknown'
    | 'content-restoring-signed';
}>;

type MaterializedSourceRegexEntry = Readonly<{
  identity: PlanEntryIdentity & Readonly<{ kind: 'regex' }>;
  regex: WorkshopTavernObservedRegexV1;
}>;

type MaterializedApplySource = Readonly<{
  packages: WorkshopTavernInstallationLedger['packages'];
  worldbookEntries: readonly ResolvedWorldbookEntry[];
  regexes: readonly MaterializedSourceRegexEntry[];
}>;

type MaterializedApplyTarget = Readonly<{
  managedName: string;
  packages: WorkshopTavernInstallationLedger['packages'];
  worldbookEntries: readonly ResolvedWorldbookEntry[];
  regexes: readonly ResolvedRegexEntry[];
}>;

type FailureField = NonNullable<
  WorkshopTavernFailureDiagnostic['field']
>;

type FailureReason = NonNullable<
  WorkshopTavernFailureDiagnostic['reason']
>;

/** The package entry a rejection concerns, when the owner knows it. */
type FailureSubject = Readonly<{ packageId: string; entryId?: string }>;

class WorkshopTavernTargetMaterializationError extends TypeError {
  constructor(
    readonly field: Extract<
      FailureField,
      'plan' | 'regexes' | 'worldbook' | 'worldbook-bindings'
    >,
    readonly reason: FailureReason,
    message: string,
    options?: ErrorOptions & Readonly<{ subject?: FailureSubject }>,
  ) {
    super(message, options);
    this.name = 'WorkshopTavernTargetMaterializationError';
    this.subject = options?.subject;
  }

  readonly subject: FailureSubject | undefined;
}

/** Console/Sentry-only triage label; the protocol diagnostic stays 'snapshot'. */
type ApplyReadbackSlot =
  | 'character-id'
  | 'bindings'
  | 'managed-worldbook'
  | 'workshop-regexes'
  | 'card-regexes'
  | 'primary-worldbooks'
  | 'blocked';

type ApplyReadbackValueShape =
  | 'missing'
  | 'null'
  | 'boolean'
  | 'number'
  | 'string'
  | 'array'
  | 'object'
  | 'other';

/** Console/Sentry-only location of a readback difference; never a compared value. */
type ApplyReadbackDifference = Readonly<{
  path: string;
  observed: ApplyReadbackValueShape;
  target: ApplyReadbackValueShape;
  observedLength?: number;
  targetLength?: number;
}>;

type ApplyReadbackDifferences = Readonly<{
  differences: readonly ApplyReadbackDifference[];
  /** More differences exist than are listed, or locating them stopped early. */
  truncated: boolean;
}>;

class WorkshopTavernApplyReadbackMismatchError extends TypeError {
  // Present only when differences were located; absence means not computed.
  declare readonly differences?: ApplyReadbackDifferences['differences'];
  declare readonly differencesTruncated?: boolean;

  constructor(
    readonly slot: ApplyReadbackSlot,
    readonly reason: Extract<
      FailureReason,
      'readback-mismatch' | 'readback-uncomparable' | 'readback-unreadable'
    >,
    message: string,
    options?: ErrorOptions,
    located?: ApplyReadbackDifferences,
  ) {
    super(message, options);
    this.name = 'WorkshopTavernApplyReadbackMismatchError';
    if (located !== undefined) {
      Object.assign(this, {
        differences: located.differences,
        differencesTruncated: located.truncated,
      });
    }
  }
}

type SessionInvalidationReason = Extract<
  WorkshopTavernHostMessage,
  { type: 'session-invalidated' }
>['reason'];

/** Console/Sentry-only: which local invalidation ended the session before final readback. */
class WorkshopTavernFinalSessionInvalidatedError extends TypeError {
  // 'character-changed' is the protocol reason, which also covers a character
  // that could not be re-validated; 'session-closed' is a host or frame close.
  constructor(
    readonly invalidation: SessionInvalidationReason | 'session-closed',
    options?: ErrorOptions,
  ) {
    super('Final installation verification failed: session-invalidated', options);
    this.name = 'WorkshopTavernFinalSessionInvalidatedError';
  }
}

function targetMaterializationFailure(
  field: WorkshopTavernTargetMaterializationError['field'],
  reason: FailureReason,
  message: string,
  subject?: FailureSubject,
): never {
  throw new WorkshopTavernTargetMaterializationError(
    field,
    reason,
    message,
    subject === undefined ? undefined : { subject },
  );
}

function assertWritableWorldbookTarget(
  entry: WorkshopTavernHostWorldbookEntry,
): void {
  const projection: Record<string, unknown> = { ...entry };
  delete projection.extra;
  if (!workshopTavernWorldbookEntrySchemaV2.safeParse(projection).success) {
    targetMaterializationFailure(
      'worldbook',
      'target-worldbook-entry-not-writable',
      'Target Worldbook entry cannot be written exactly',
    );
  }
}

function isControlEntry(entry: WorkshopTavernHostWorldbookEntry): boolean {
  return controlEntryKindOf(entry.name) !== null;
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
  };
}

function observedWorldbookEntry(
  entry: WorkshopTavernHostWorldbookEntry,
): WorkshopTavernSnapshotV3['worldbookEntries'][number]['entry'] {
  const observed = { ...entry };
  delete observed.extra;
  return observed;
}

function bytesToHex(bytes: Uint8Array): string {
  return [...bytes].map((value) => value.toString(16).padStart(2, '0')).join('');
}

async function domainHash(domain: string, value: unknown): Promise<string> {
  const input = new TextEncoder().encode(requireCanonicalJson({ domain, value }));
  const digest = await digestWorkshopSha256(input);
  return bytesToHex(new Uint8Array(digest));
}

/** The protocol field that names each final readback slot. */
const readbackSlotFields = {
  'character-id': 'character-id',
  bindings: 'worldbook-bindings',
  'managed-worldbook': 'worldbook',
  'workshop-regexes': 'regexes',
  'card-regexes': 'character-regex',
  'primary-worldbooks': 'primary-worldbooks',
  blocked: 'snapshot-blocked',
} as const satisfies Readonly<Record<ApplyReadbackSlot, FailureField>>;

const sessionInvalidationReasons = {
  'character-changed': 'character-changed',
  closed: 'session-closed',
  reloaded: 'session-reloaded',
  'session-closed': 'session-closed',
} as const satisfies Readonly<Record<
  WorkshopTavernFinalSessionInvalidatedError['invalidation'],
  FailureReason
>>;

function safeFailureDiagnostic(
  error: unknown,
  fallback: WorkshopTavernFailureDiagnostic,
  preserveAdapterStage = true,
): WorkshopTavernFailureDiagnostic {
  if (error instanceof WorkshopTavernTargetMaterializationError) {
    return {
      stage: fallback.stage,
      field: error.field,
      reason: error.reason,
      ...(error.subject === undefined ? {} : error.subject),
    };
  }
  if (error instanceof WorkshopTavernApplyReadbackMismatchError) {
    return {
      stage: fallback.stage,
      field: readbackSlotFields[error.slot],
      reason: error.reason,
    };
  }
  if (error instanceof WorkshopTavernFinalSessionInvalidatedError) {
    return {
      stage: fallback.stage,
      field: fallback.field ?? 'snapshot',
      reason: sessionInvalidationReasons[error.invalidation],
    };
  }
  if (!(error instanceof WorkshopTavernAdapterError)) return { ...diagnoseTavernHostFailure(error), ...fallback };
  const stage = preserveAdapterStage
    ? error.diagnostic.stage
    : fallback.stage;
  const field = error.diagnostic.field ?? fallback.field;
  return {
    ...error.diagnostic,
    stage,
    ...(field === undefined ? {} : { field }),
  };
}

function randomToken(): string {
  const bytes = new Uint8Array(18);
  globalThis.crypto.getRandomValues(bytes);
  return `id_${bytesToHex(bytes)}`;
}

function entryKey(
  packageId: string,
  entryId: string,
): string {
  return `${packageId}\u0000${entryId}`;
}

function findWorldbook(
  state: CapturedWorkshopTavernState,
  name: string,
) {
  return state.worldbooks.find((worldbook) => worldbook.name === name);
}

function inspectManagedWorldbook(
  state: WorkshopTavernOwnershipScan,
): Readonly<{
  managed: ManagedWorldbook | null;
  diagnostics: WorkshopTavernSnapshotV3['diagnostics'];
  ownershipBlocked: boolean;
  writeBlocked: boolean;
}> {
  const diagnostics: Array<WorkshopTavernSnapshotV3['diagnostics'][number]> = [];
  const ownershipCandidates: ManagedWorldbook[] = [];
  let ownershipBlocked = false;
  const candidateEvidence: WorkshopTavernOwnershipEvidence['candidates'] = [];
  const addOwnershipDiagnostic = (
    code: 'orphan-binding-marker' | 'ownership-ambiguous',
    candidate: WorkshopTavernOwnershipEvidence['candidates'][number],
  ) => {
    let diagnostic = diagnostics.find(value => value.code === code);
    if (diagnostic === undefined) {
      diagnostic = { code, ownership: { candidates: [], omittedCandidateCount: 0 } };
      diagnostics.push(diagnostic);
    }
    const evidence = diagnostic.ownership!;
    if (evidence.candidates.length < 16) evidence.candidates.push(candidate);
    else evidence.omittedCandidateCount += 1;
  };

  for (const worldbook of state.ownershipWorldbooks) {
    const namedBindings = worldbook.controls.filter(
      (entry) => entry.kind === 'binding',
    );
    const namedLedgers = worldbook.controls.filter(
      (entry) => entry.kind === 'ledger',
    );
    const decodedBindings = namedBindings
      .filter((candidate) => candidate.status === 'valid')
      .map(({ entry }) => ({
        entry,
        data: decodeWorkshopTavernBindingEntry(entry),
      }))
      .filter((value): value is {
        entry: WorkshopTavernHostWorldbookEntry;
        data: WorkshopTavernCharacterBindingV1;
      } => value.data !== null);
    const decodedLedgers = namedLedgers
      .filter((candidate) => candidate.status === 'valid')
      .map(({ entry }) => ({
        entry,
        data: decodeWorkshopTavernLedgerEntry(entry),
      }))
      .filter((value): value is {
        entry: WorkshopTavernHostWorldbookEntry;
        data: WorkshopTavernInstallationLedger;
      } => value.data !== null);

    const claimsCurrentCharacter = decodedBindings.some(
      ({ data }) => data.characterId === state.characterId,
    );
    const bound = state.bindings.additional.includes(worldbook.name);
    const characterMatches = decodedBindings.length === 1
      ? decodedBindings[0].data.characterId === state.characterId : null;
    const installationMatches = decodedBindings.length === 1 && decodedLedgers.length === 1
      ? decodedBindings[0].data.installationId === decodedLedgers[0].data.installationId : null;
    const expectedNameMatches = decodedLedgers.length === 1
      ? worldbook.name === workshopTavernWorldbookName(decodedLedgers[0].data.installationId) : null;
    // Slice by code point first so a truncated name never contains a lone surrogate.
    const name = Array.from(worldbook.name).slice(0, 80).join('');
    const evidence: WorkshopTavernOwnershipEvidence['candidates'][number] = {
      worldbookName: name, nameTruncated: name !== worldbook.name, bound,
      bindingCount: namedBindings.length, ledgerCount: namedLedgers.length,
      validBindingCount: decodedBindings.length, validLedgerCount: decodedLedgers.length,
      characterMatches, installationMatches, expectedNameMatches, reasons: [],
    };
    if (claimsCurrentCharacter && !bound) {
      addOwnershipDiagnostic('orphan-binding-marker', { ...evidence, reasons: ['unbound'] });
    }
    if (!bound && !claimsCurrentCharacter) continue;

    if (
      namedBindings.length === 0
      && namedLedgers.length === 0
    ) {
      continue;
    }
    if (namedBindings.length !== 1) evidence.reasons.push('binding-count');
    if (namedLedgers.length !== 1) evidence.reasons.push('ledger-count');
    if (decodedBindings.length !== namedBindings.length) evidence.reasons.push('invalid-binding');
    if (decodedLedgers.length !== namedLedgers.length) evidence.reasons.push('invalid-ledger');
    if (characterMatches === false) evidence.reasons.push('character-mismatch');
    if (installationMatches === false) evidence.reasons.push('installation-mismatch');
    if (!bound && expectedNameMatches === false) evidence.reasons.push('name-mismatch');
    if (evidence.reasons.length > 0) {
      addOwnershipDiagnostic('ownership-ambiguous', evidence);
      ownershipBlocked = true;
      continue;
    }

    const componentSelection = inspectWorkshopTavernComponentSelectionEntry(
      decodedLedgers[0].entry,
    );
    if (componentSelection.status === 'invalid') {
      diagnostics.push({ code: 'component-selection-invalid' });
    }
    if (
      componentSelection.status === 'valid'
      && (
        componentSelection.data.installationId
          !== decodedLedgers[0].data.installationId
        || componentSelection.data.revision !== decodedLedgers[0].data.revision
        || componentSelection.data.planHash !== decodedLedgers[0].data.planHash
      )
    ) {
      diagnostics.push({ code: 'installation-drift' });
    }

    candidateEvidence.push(evidence);
    ownershipCandidates.push({
      name: worldbook.name,
      bound,
      binding: decodedBindings[0].data,
      ledger: decodedLedgers[0].data,
      componentSelection: componentSelection.status === 'valid'
        ? componentSelection.data
        : null,
      bindingEntry: decodedBindings[0].entry,
      ledgerEntry: decodedLedgers[0].entry,
    });
  }

  if (ownershipCandidates.length > 1) {
    for (const candidate of candidateEvidence) {
      addOwnershipDiagnostic('ownership-ambiguous', { ...candidate, reasons: ['multiple-candidates'] });
    }
    ownershipBlocked = true;
  }

  return {
    managed: ownershipCandidates.length === 1 ? ownershipCandidates[0] : null,
    diagnostics,
    ownershipBlocked,
    writeBlocked: ownershipBlocked || diagnostics.some(({ code }) => (
      code === 'component-selection-invalid' || code === 'installation-drift'
    )),
  };
}

function inventoryMaps(ledger: WorkshopTavernInstallationLedger) {
  const releases = new Map(ledger.packages.map((pkg) => [
    pkg.packageId,
    pkg,
  ]));
  type LocatedInventoryEntry = WorkshopTavernInstallationLedger[
    'packages'
  ][number]['entries'][number] & Readonly<{
    packageId: string;
    version: string;
    artifactSha256: string;
  }>;
  const entries = new Map<string, LocatedInventoryEntry>();
  let duplicate = releases.size !== ledger.packages.length;
  for (const pkg of ledger.packages) {
    for (const entry of pkg.entries) {
      const key = entryKey(pkg.packageId, entry.entryId);
      if (entries.has(key)) duplicate = true;
      entries.set(key, {
        packageId: pkg.packageId,
        version: pkg.version,
        artifactSha256: pkg.artifactSha256,
        ...entry,
      });
    }
  }
  // Derive from the final logical inventory so duplicate-entry handling stays
  // identical to the ownership checks. A null locator records an ambiguous ID.
  const regexesById = new Map<string, LocatedInventoryEntry | null>();
  for (const entry of entries.values()) {
    if (entry.kind !== 'regex') continue;
    regexesById.set(entry.regexId, regexesById.has(entry.regexId) ? null : entry);
  }
  return { releases, entries, regexesById, duplicate };
}

function managedIdentityForWorldbookEntry(
  entry: WorkshopTavernHostWorldbookEntry,
  index: ReturnType<typeof inventoryMaps>,
): PlanEntryIdentity | null {
  const metadata = inspectWorkshopTavernEntryIdentity(entry);
  if (metadata.status === 'invalid') return null;
  if (metadata.status === 'valid') {
    const identity = metadata.identity;
    const inventory = index.entries.get(
      entryKey(identity.packageId, identity.entryId),
    );
    return inventory !== undefined
      && identity.version === inventory.version
      && identity.artifactSha256 === inventory.artifactSha256
      && identity.kind === inventory.kind
      ? identity
      : null;
  }
  const marker = parseWorkshopManagedEntryMarkerV1(entry.name);
  if (!marker) return null;
  const { releases, entries } = index;
  const release = releases.get(marker.packageId);
  const inventory = entries.get(entryKey(marker.packageId, marker.entryId));
  if (
    !release
    || !inventory
    || inventory.kind === 'regex'
    || marker.version !== release.version
    || marker.artifactSha256Prefix !== release.artifactSha256.slice(0, 16)
  ) {
    return null;
  }
  return {
    packageId: marker.packageId,
    version: release.version,
    artifactSha256: release.artifactSha256,
    entryId: marker.entryId,
    kind: inventory.kind,
  };
}

function managedIdentityForRegex(
  regex: WorkshopTavernObservedRegexV1,
  index: ReturnType<typeof inventoryMaps>,
): (PlanEntryIdentity & Readonly<{ regexId: string }>) | null {
  const inventory = index.regexesById.get(regex.id);
  if (inventory?.kind !== 'regex') return null;
  const marker = parseWorkshopManagedEntryMarkerV1(regex.scriptName);
  // A readable label may replace the old marker. An explicit contradictory
  // marker is still conflicting evidence, never a reason to reassign ownership.
  if (marker && (marker.packageId !== inventory.packageId || marker.entryId !== inventory.entryId
    || marker.version !== inventory.version
    || marker.artifactSha256Prefix !== inventory.artifactSha256.slice(0, 16))) return null;
  return {
    packageId: inventory.packageId,
    version: inventory.version,
    artifactSha256: inventory.artifactSha256,
    entryId: inventory.entryId,
    kind: 'regex',
    regexId: regex.id,
  };
}

function validateWorldbookInventory(
  worldbook: CapturedWorkshopTavernState['worldbooks'][number],
  inventory: ReturnType<typeof inventoryMaps>,
): boolean {
  const { entries, duplicate } = inventory;
  if (duplicate) return false;
  const expected = [...entries.values()].filter(({ kind }) => kind !== 'regex');
  const observed = new Set<string>();
  for (const entry of worldbook.entries) {
    if (isControlEntry(entry)) continue;
    const identity = managedIdentityForWorldbookEntry(entry, inventory);
    if (!identity) return false;
    const key = entryKey(identity.packageId, identity.entryId);
    if (observed.has(key)) return false;
    observed.add(key);
  }
  return observed.size === expected.length
    && expected.every(({ packageId, entryId }) => observed.has(entryKey(packageId, entryId)));
}

function validateExistingInventory(
  state: CapturedWorkshopTavernState,
  managed: ManagedWorldbook,
  inventory: ReturnType<typeof inventoryMaps>,
): boolean {
  const worldbook = findWorldbook(state, managed.name);
  if (!worldbook || !validateWorldbookInventory(worldbook, inventory)) return false;
  const { entries } = inventory;
  const expected = [...entries.values()].filter((entry) => entry.kind === 'regex');
  const expectedIds = new Set(expected.map((entry) => entry.regexId));
  const observed = new Set<string>();
  for (const regex of state.regexes) {
    const identity = managedIdentityForRegex(regex, inventory);
    if (!identity) {
      const marker = parseWorkshopManagedEntryMarkerV1(regex.scriptName);
      if (expectedIds.has(regex.id)
        || (marker && entries.has(entryKey(marker.packageId, marker.entryId)))) return false;
      continue;
    }
    const key = entryKey(identity.packageId, identity.entryId);
    if (observed.has(key)) return false;
    observed.add(key);
  }
  return observed.size === expected.length
    && expected.every(({ packageId, entryId }) => observed.has(entryKey(packageId, entryId)));
}

function validateRecoverableInventory(
  state: CapturedWorkshopTavernState,
  managed: ManagedWorldbook,
  index: ReturnType<typeof inventoryMaps>,
): boolean {
  const { entries, duplicate } = index;
  if (duplicate) return false;
  const worldbook = findWorldbook(state, managed.name);
  if (!worldbook) return false;
  const observed = new Set<string>();
  const claim = (packageId: string, entryId: string): boolean => {
    const key = entryKey(packageId, entryId);
    if (observed.has(key)) return false;
    observed.add(key);
    return true;
  };

  for (const entry of worldbook.entries) {
    if (isControlEntry(entry)) continue;
    const metadata = inspectWorkshopTavernEntryIdentity(entry);
    if (metadata.status !== 'missing') {
      const identity = managedIdentityForWorldbookEntry(entry, index);
      if (!identity || !claim(identity.packageId, identity.entryId)) return false;
      continue;
    }
    const marker = parseWorkshopManagedEntryMarkerV1(entry.name);
    if (!marker || !claim(marker.packageId, marker.entryId)) return false;
    const inventory = entries.get(entryKey(marker.packageId, marker.entryId));
    if (inventory?.kind === 'regex') return false;
  }
  for (const regex of state.regexes) {
    const marker = parseWorkshopManagedEntryMarkerV1(regex.scriptName);
    if (!marker) continue;
    if (!claim(marker.packageId, marker.entryId)) return false;
    const inventory = entries.get(entryKey(marker.packageId, marker.entryId));
    if (inventory !== undefined && inventory.kind !== 'regex') return false;
  }
  return true;
}

export class WorkshopTavernRuntimeEntitiesInvalidError extends Error {
  constructor(options?: ErrorOptions) {
    super('Workshop Tavern runtime entities are invalid', options);
    this.name = 'WorkshopTavernRuntimeEntitiesInvalidError';
  }
}

export type WorkshopTavernRuntimeContent = Readonly<{
  entities: readonly WorkshopRuntimeEntity[];
  enabledBuiltinEntryUids: readonly number[];
  worldbookNames: readonly string[];
}>;

export async function readWorkshopTavernRuntimeContent(
  adapter: WorkshopTavernAdapter,
): Promise<WorkshopTavernRuntimeContent> {
  const reader = adapter.createReadScope();
  const scan = await reader.scanOwnership();
  const ownership = inspectManagedWorldbook(scan);
  if (ownership.ownershipBlocked) {
    throw new WorkshopTavernRuntimeEntitiesInvalidError();
  }
  const managed = ownership.managed;
  const primary = scan.bindings.primary === null
    ? null
    : await reader.readWorldbook(scan.bindings.primary);
  const enabledBuiltinEntryUids = primary?.entries
    .filter((entry) => entry.enabled).map((entry) => entry.uid) ?? [];
  const worldbookNames = [
    ...(primary === null ? [] : [primary.name]),
    ...(managed === null ? [] : [managed.name]),
  ];
  if (!managed) return { entities: [], enabledBuiltinEntryUids, worldbookNames };
  if (!managed.bound) {
    throw new WorkshopTavernRuntimeEntitiesInvalidError();
  }
  const worldbook = await reader.readWorldbook(managed.name);
  const inventoryIndex = inventoryMaps(managed.ledger);
  if (!validateWorldbookInventory(worldbook, inventoryIndex)) {
    throw new WorkshopTavernRuntimeEntitiesInvalidError();
  }

  const { entries, releases } = inventoryIndex;
  const entities: WorkshopRuntimeEntity[] = [];
  for (const entry of worldbook.entries) {
    if (!entry.enabled || isControlEntry(entry)) continue;
    const identity = managedIdentityForWorldbookEntry(entry, inventoryIndex);
    if (!identity) continue;
    const release = releases.get(identity.packageId);
    const inventory = entries.get(entryKey(identity.packageId, identity.entryId));
    if (
      release === undefined
      || inventory === undefined
      || inventory.kind === 'regex'
      || inventory.kind !== identity.kind
      || inventory.displayName === null
      || inventory.images === null
    ) {
      throw new WorkshopTavernRuntimeEntitiesInvalidError();
    }
    entities.push(Object.freeze({
      packageId: identity.packageId,
      packageDisplayName: release.displayName,
      version: identity.version,
      entryId: identity.entryId,
      kind: inventory.kind,
      displayName: inventory.displayName,
      primaryKeys: Object.freeze([...entry.strategy.keys]),
      images: Object.freeze([...inventory.images]),
    }));
  }
  entities.sort((left, right) => (
    left.packageId < right.packageId ? -1
      : left.packageId > right.packageId ? 1
        : left.version < right.version ? -1
          : left.version > right.version ? 1
            : left.entryId < right.entryId ? -1
              : left.entryId > right.entryId ? 1
                : 0
  ));
  return {
    entities: Object.freeze(entities), enabledBuiltinEntryUids, worldbookNames,
  };
}

function appendSource(
  sources: Map<string, Source>,
  createOpaqueId: () => string,
  source: Source,
): string {
  let id = createOpaqueId();
  while (sources.has(id)) id = createOpaqueId();
  sources.set(id, source);
  return id;
}

function createSnapshotProjection(
  state: CapturedWorkshopTavernState,
  managed: ManagedWorldbook | null,
  inventory: ReturnType<typeof inventoryMaps> | null,
  snapshotId: string,
  sources: Map<string, Source>,
  createOpaqueId: () => string,
  diagnostics: WorkshopTavernSnapshotV3['diagnostics'],
): WorkshopTavernSnapshotV3 {
  const worldbookEntries: WorkshopTavernSnapshotV3['worldbookEntries'][number][] = [];
  const primary = state.bindings.primary
    ? findWorldbook(state, state.bindings.primary)
    : undefined;
  if (primary) {
    for (const entry of primary.entries) {
      worldbookEntries.push({
        sourceId: appendSource(sources, createOpaqueId, {
          kind: 'worldbook',
          worldbookName: primary.name,
          uid: entry.uid,
          source: 'primary',
        }),
        source: 'primary',
        managed: null,
        entry: observedWorldbookEntry(entry),
      });
    }
  }

  if (managed && inventory) {
    const worldbook = findWorldbook(state, managed.name);
    if (worldbook) {
      for (const entry of worldbook.entries) {
        if (isControlEntry(entry)) continue;
        const identity = managedIdentityForWorldbookEntry(entry, inventory);
        worldbookEntries.push({
          sourceId: appendSource(sources, createOpaqueId, {
            kind: 'worldbook',
            worldbookName: worldbook.name,
            uid: entry.uid,
            source: 'managed-additional',
          }),
          source: 'managed-additional',
          managed: identity,
          entry: observedWorldbookEntry(entry),
        });
      }
    }
  }

  const regexes = state.regexes.map((regex) => {
    const managedIdentity = inventory
      ? managedIdentityForRegex(regex, inventory)
      : null;
    return {
      sourceId: appendSource(sources, createOpaqueId, {
        kind: 'regex',
        regexId: regex.id,
      }),
      managed: managedIdentity,
      regex,
    };
  });

  return {
    snapshotId,
    cardName: state.cardName,
    installation: managed
      ? toWorkshopTavernInstallationSummary(managed.ledger)
      : null,
    componentSelection: managed?.componentSelection ?? null,
    worldbookEntries,
    regexes,
    externalRegexes: [...state.externalRegexes],
    coverage: state.coverage,
    environment: state.environment,
    diagnostics,
  };
}

function assertPlanClosure(
  prepared: CaptureRecord,
  plan: WorkshopTavernApplyPlanV1,
): void {
  if (plan.snapshotId !== prepared.snapshot.snapshotId || prepared.blocked) {
    throw new TypeError('Plan is stale or local ownership is ambiguous');
  }
}

/** Index each captured physical entry once; null preserves ambiguous matches. */
function indexManagedSourceEntries(capture: CaptureRecord) {
  const worldbooks = new Map<string, WorkshopTavernHostWorldbookEntry | null>();
  const regexes = new Map<string, WorkshopTavernObservedRegexV1 | null>();
  const { managedWorldbook: managed, inventory } = capture;
  if (managed && inventory) {
    const worldbook = findWorldbook(capture.state, managed.name);
    for (const entry of worldbook?.entries ?? []) {
      if (isControlEntry(entry)) continue;
      const identity = managedIdentityForWorldbookEntry(entry, inventory);
      if (!identity) continue;
      const key = entryKey(identity.packageId, identity.entryId);
      worldbooks.set(key, worldbooks.has(key) ? null : entry);
    }
    for (const regex of capture.state.regexes) {
      const identity = managedIdentityForRegex(regex, inventory);
      if (!identity) continue;
      const key = entryKey(identity.packageId, identity.entryId);
      regexes.set(key, regexes.has(key) ? null : regex);
    }
  }
  return { worldbooks, regexes };
}

function exactReusableEntityMetadata(
  entry: WorkshopTavernInstallationLedger['packages'][number]['entries'][number],
): entry is Extract<typeof entry, { kind: 'worldbook' | 'character' }>
    & Readonly<{ displayName: string; images: readonly ImageV2[] }> {
  return entry.kind !== 'regex'
    && entry.displayName !== null
    && entry.images !== null;
}

function applyHashPayload(
  plan: WorkshopTavernApplyPlanV1,
  target: MaterializedApplyTarget,
) {
  return {
    plan,
    target: {
      managedName: target.managedName,
      packages: target.packages,
      worldbookEntries: target.worldbookEntries,
      regexes: target.regexes.map(({ expected: _expected, ...entry }) => entry),
    },
  };
}

async function applyHash(
  plan: WorkshopTavernApplyPlanV1,
  target: MaterializedApplyTarget,
): Promise<string> {
  return domainHash(
    SOURCE_TARGET_APPLY_HASH_DOMAIN,
    applyHashPayload(plan, target),
  );
}

function allocateManagedRegexId(
  preferredId: string,
  occupiedIds: Set<string>,
  createRegexId: () => string,
): string {
  if (!occupiedIds.has(preferredId)) {
    occupiedIds.add(preferredId);
    return preferredId;
  }
  for (let attempt = 0; attempt < 32; attempt += 1) {
    const candidate = createRegexId();
    if (!occupiedIds.has(candidate)) {
      occupiedIds.add(candidate);
      return candidate;
    }
  }
  return targetMaterializationFailure(
    'regexes',
    'regex-id-allocation-exhausted',
    'Managed Regex identity allocation is exhausted',
  );
}

function matchesSignedMarkerRegex(
  candidate: WorkshopTavernObservedRegexV1,
  marker: string,
  signed: Extract<WorkshopDymodVerifiedReleaseEntry, { kind: 'regex' }>,
): boolean {
  return canonicalJsonEquals(
    candidate,
    workshopTavernObservedRegexSchemaV1.parse({
      ...projectWorkshopDymodRegexToTavernV2(
        signed.content,
        marker,
        candidate.id,
        candidate.enabled,
      ),
    }),
  );
}

/**
 * Regex writes precede the Ledger write, so an interrupted apply can leave a
 * Ledger entry's recorded Regex absent while a replacement carries the entry's
 * exact marker under another ID. Like any orphan marker Regex, it stands in
 * for the entry only when it is unique, unowned and exactly signed.
 */
function unrecordedLedgerRegex(
  capture: CaptureRecord,
  release: WorkshopTavernPlanReleaseV1,
  entryId: string,
  verified: VerifiedEvidence | undefined,
): WorkshopTavernObservedRegexV1 | null {
  const inventory = capture.inventory;
  const recorded = inventory?.entries.get(entryKey(release.packageId, entryId));
  const signed = verified?.material.entries.find(
    (candidate) => candidate.entryId === entryId,
  );
  if (
    inventory === null
    || recorded?.kind !== 'regex'
    || capture.state.regexes.some(({ id }) => id === recorded.regexId)
    || verified === undefined
    || !planReleaseMatchesVerified(release, verified.release)
    || signed?.kind !== 'regex'
  ) {
    return null;
  }
  const marker = formatWorkshopManagedEntryMarkerV1({
    title: verified.material.package.displayName,
    packageType: verified.material.package.type,
    packageId: release.packageId,
    version: release.version,
    artifactSha256Prefix: release.artifactSha256.slice(0, 16),
    entryId,
  });
  const matches = capture.state.regexes.filter(
    ({ scriptName }) => scriptName === marker,
  );
  const candidate = matches.length === 1 ? matches[0]! : null;
  return candidate !== null
    && !inventory.regexesById.has(candidate.id)
    && matchesSignedMarkerRegex(candidate, marker, signed)
    ? candidate
    : null;
}

function planReleaseMatchesVerified(
  planRelease: WorkshopTavernPlanReleaseV1,
  verifiedRelease: WorkshopDymodVerifiedRegistryRelease,
): boolean {
  return planRelease.packageId === verifiedRelease.packageId
    && planRelease.version === verifiedRelease.version
    && planRelease.artifactSha256 === verifiedRelease.artifact.sha256
    && planRelease.releaseDocumentSha256
      === verifiedRelease.releaseDocumentSha256;
}

type VerifiedEvidence = Readonly<{
  release: WorkshopDymodVerifiedRegistryRelease;
  material: WorkshopDymodVerifiedReleaseMaterial;
}>;

function verifiedEvidenceLookup(
  plan: WorkshopTavernApplyPlanV1,
  verification: WorkshopDymodVerifiedTransport,
): ReadonlyMap<string, VerifiedEvidence> {
  if (!canonicalJsonEquals(plan.registry, verification.registry.identity)) {
    throw new TypeError('Verified Registry identity does not match the plan');
  }
  const releases = new Map<string, WorkshopDymodVerifiedRegistryRelease>();
  for (const release of verification.registry.releases) {
    const key = workshopTavernReleaseCoordinateKeyV1(
      release.packageId,
      release.version,
    );
    if (releases.has(key)) {
      throw new TypeError('Verified Registry release is duplicated');
    }
    releases.set(key, release);
  }
  const materials = new Map<string, WorkshopDymodVerifiedReleaseMaterial>();
  for (const material of verification.materials) {
    const key = workshopTavernReleaseCoordinateKeyV1(
      material.release.packageId,
      material.release.version,
    );
    if (materials.has(key)) {
      throw new TypeError('Verified release material is duplicated');
    }
    materials.set(key, material);
  }
  if (
    releases.size !== plan.evidence.length
    || materials.size !== plan.evidence.length
  ) {
    throw new TypeError('Verified evidence closure is not exact');
  }

  const result = new Map<string, VerifiedEvidence>();
  for (const evidence of plan.evidence) {
    const key = workshopTavernReleaseCoordinateKeyV1(
      evidence.packageId,
      evidence.version,
    );
    const release = releases.get(key);
    const material = materials.get(key);
    if (
      release === undefined
      || material === undefined
      || !canonicalJsonEquals(release, evidence)
      || !canonicalJsonEquals(material.release, release)
      || material.package.id !== release.packageId
      || material.package.version !== release.version
    ) {
      throw new TypeError('Verified evidence does not match the plan');
    }
    result.set(workshopTavernPlanReleaseKeyV1({
      packageId: release.packageId,
      version: release.version,
      artifactSha256: release.artifact.sha256,
      releaseDocumentSha256: release.releaseDocumentSha256,
    }), { release, material });
  }
  return result;
}

function componentSelectionIdentity(
  selection: WorkshopTavernApplyPlanV1['source']['componentSelection'],
) {
  return selection === null
    ? null
    : {
        coreVersion: selection.coreVersion,
        selectedComponentIds: [...selection.selectedComponentIds],
      };
}

function planIdentity(
  release: WorkshopTavernPlanReleaseV1,
  entry: Readonly<{
    entryId: string;
    kind: 'worldbook' | 'character' | 'regex';
  }>,
): PlanEntryIdentity {
  return {
    packageId: release.packageId,
    version: release.version,
    artifactSha256: release.artifactSha256,
    entryId: entry.entryId,
    kind: entry.kind,
  };
}

function materializeApplySource(
  capture: CaptureRecord,
  plan: WorkshopTavernApplyPlanV1,
  evidence: ReadonlyMap<string, VerifiedEvidence>,
): MaterializedApplySource {
  if (!canonicalJsonEquals(
    componentSelectionIdentity(capture.managedWorldbook?.componentSelection ?? null),
    componentSelectionIdentity(plan.source.componentSelection),
  )) {
    throw new TypeError('Plan source component selection is stale');
  }
  const currentPackages = new Map(
    capture.managedWorldbook?.ledger.packages.map((pkg) => [pkg.packageId, pkg])
      ?? [],
  );
  if (
    currentPackages.size
      !== (capture.managedWorldbook?.ledger.packages.length ?? 0)
  ) {
    throw new TypeError('Installed package inventory is ambiguous');
  }

  const managedEntries = indexManagedSourceEntries(capture);
  const selectedReleaseKeys = new Set<string>();
  const packages: MaterializedApplySource['packages'][number][] = [];
  const worldbookEntries: ResolvedWorldbookEntry[] = [];
  const regexes: MaterializedSourceRegexEntry[] = [];
  const claimedWorldbookEntries = new Set<string>();
  const claimedRegexIds = new Set<string>();

  for (const pkg of plan.source.packages) {
    const selectedReleaseKey = workshopTavernPlanReleaseKeyV1(pkg.release);
    if (selectedReleaseKeys.has(selectedReleaseKey)) {
      throw new TypeError('Plan source release inventory is duplicated');
    }
    selectedReleaseKeys.add(selectedReleaseKey);
    const installed = currentPackages.get(pkg.release.packageId);
    if (isWorkshopTavernPlanReleaseExactV1(installed, pkg.release)) {
      // The source describes captured physical entries, so it may be a subset
      // of the ledger after a partial apply or local deletion. The coverage
      // scan below rejects a source that omits a present managed entry.
      if (
        !isWorkshopTavernEntryInventoryContainedV1(pkg.entries, installed.entries)
      ) {
        throw new TypeError('Plan source does not match the captured ledger');
      }
      for (const entry of pkg.entries) {
        const identity = planIdentity(pkg.release, entry);
        if (entry.kind === 'regex') {
          const recorded = managedEntries.regexes.get(
            entryKey(pkg.release.packageId, entry.entryId),
          );
          const regex = recorded === undefined
            ? unrecordedLedgerRegex(
                capture,
                pkg.release,
                entry.entryId,
                evidence.get(selectedReleaseKey),
              )
            : recorded;
          if (regex === null && recorded === undefined) {
            targetMaterializationFailure(
              'regexes',
              'source-regex-ledger-id-absent',
              'Plan source Regex is absent at its captured ledger ID',
              { packageId: pkg.release.packageId, entryId: entry.entryId },
            );
          }
          if (
            regex === null
            || regex.enabled !== entry.enabled
            || claimedRegexIds.has(regex.id)
          ) {
            targetMaterializationFailure(
              'regexes',
              'source-regex-ledger-mismatch',
              'Plan source Regex does not match the captured ledger',
              { packageId: pkg.release.packageId, entryId: entry.entryId },
            );
          }
          claimedRegexIds.add(regex.id);
          regexes.push({ identity: { ...identity, kind: 'regex' }, regex });
          continue;
        }
        const current = managedEntries.worldbooks.get(
          entryKey(pkg.release.packageId, entry.entryId),
        ) ?? null;
        if (current === null || current.enabled !== entry.enabled) {
          targetMaterializationFailure(
            'worldbook',
            'source-worldbook-ledger-mismatch',
            'Plan source Worldbook does not match the captured ledger',
            { packageId: pkg.release.packageId, entryId: entry.entryId },
          );
        }
        const physicalKey = `${capture.managedWorldbook!.name}\u0000${current.uid}`;
        if (claimedWorldbookEntries.has(physicalKey)) {
          throw new TypeError('Plan source Worldbook identity is duplicated');
        }
        claimedWorldbookEntries.add(physicalKey);
        worldbookEntries.push({ identity, entry: current });
      }
      const installedEntries = new Map(installed.entries.map((entry) => (
        [entry.entryId, entry] as const
      )));
      packages.push({
        ...installed,
        entries: pkg.entries.map((entry) => installedEntries.get(entry.entryId)!),
      });
      continue;
    }

    const verified = evidence.get(workshopTavernPlanReleaseKeyV1(pkg.release));
    if (
      verified === undefined
      || !planReleaseMatchesVerified(pkg.release, verified.release)
      || !isWorkshopTavernEntryInventoryContainedV1(
        pkg.entries,
        verified.material.entries,
      )
    ) {
      targetMaterializationFailure(
        'regexes',
        'source-marker-package-unverified',
        'Plan source marker package is not exactly verified',
        { packageId: pkg.release.packageId },
      );
    }
    const materialEntries = new Map(verified.material.entries.map((entry) => (
      [entry.entryId, entry] as const
    )));
    const inventory: MaterializedApplySource[
      'packages'
    ][number]['entries'][number][] = [];
    for (const entry of pkg.entries) {
      const signed = materialEntries.get(entry.entryId);
      const marker = formatWorkshopManagedEntryMarkerV1({
        title: verified.material.package.displayName,
        packageType: verified.material.package.type,
        packageId: pkg.release.packageId,
        version: pkg.release.version,
        artifactSha256Prefix: pkg.release.artifactSha256.slice(0, 16),
        entryId: entry.entryId,
      });
      if (entry.kind === 'regex' && signed?.kind === 'regex') {
        const matches = capture.state.regexes.filter(
          ({ scriptName }) => scriptName === marker,
        );
        const current = matches[0];
        if (
          matches.length !== 1
          || current === undefined
          || current.enabled !== entry.enabled
          || claimedRegexIds.has(current.id)
          || !matchesSignedMarkerRegex(current, marker, signed)
        ) {
          targetMaterializationFailure(
            'regexes',
            'source-marker-regex-mismatch',
            'Plan source marker Regex is not exact',
            { packageId: pkg.release.packageId, entryId: entry.entryId },
          );
        }
        claimedRegexIds.add(current.id);
        regexes.push({
          identity: { ...planIdentity(pkg.release, entry), kind: 'regex' },
          regex: current,
        });
        inventory.push({
          entryId: entry.entryId,
          kind: 'regex',
          regexId: current.id,
        });
        continue;
      }
      if (entry.kind === 'regex' || signed?.kind !== entry.kind) {
        targetMaterializationFailure(
          entry.kind === 'regex' ? 'regexes' : 'worldbook',
          'source-marker-kind-mismatch',
          'Plan source marker entry has the wrong signed kind',
          { packageId: pkg.release.packageId, entryId: entry.entryId },
        );
      }
      const managedName = capture.managedWorldbook?.name;
      const matches = managedName === undefined
        ? []
        : findWorldbook(capture.state, managedName)?.entries.filter(
            (candidate) => candidate.name === marker,
          ) ?? [];
      const current = matches[0];
      const physicalKey = current === undefined
        ? ''
        : `${managedName}\u0000${current.uid}`;
      const projected = projectWorkshopDymodWorldbookToTavernV2(
        signed.content.worldbook,
        marker,
        entry.enabled,
      );
      const legacyProjection =
        projectWorkshopDymodWorldbookToLegacyTavernV1Observation(
          signed.content.worldbook,
          marker,
          entry.enabled,
        );
      const expected = current === undefined
        ? null
        : {
            ...projected,
            uid: current.uid,
          };
      const legacyExpected = current === undefined || legacyProjection === null
        ? null
        : { ...legacyProjection, uid: current.uid };
      if (
        matches.length !== 1
        || current === undefined
        || claimedWorldbookEntries.has(physicalKey)
        || (
          !canonicalJsonEquals(current, expected)
          && (
            legacyExpected === null
            || !canonicalJsonEquals(current, legacyExpected)
          )
        )
      ) {
        targetMaterializationFailure(
          'worldbook',
          'source-marker-worldbook-mismatch',
          'Plan source marker Worldbook is not exact',
          { packageId: pkg.release.packageId, entryId: entry.entryId },
        );
      }
      claimedWorldbookEntries.add(physicalKey);
      worldbookEntries.push({ identity: planIdentity(pkg.release, entry), entry: current });
      inventory.push({
        entryId: entry.entryId,
        kind: entry.kind,
        displayName: signed.content.displayName,
        images: signed.content.images,
      });
    }
    packages.push({
      packageId: pkg.release.packageId,
      displayName: verified.material.package.displayName,
      installationOwnership: 'manual',
      version: pkg.release.version,
      artifactSha256: pkg.release.artifactSha256,
      releaseDocumentSha256: pkg.release.releaseDocumentSha256,
      entries: inventory,
    });
  }

  if (capture.state.regexes.some((regex) => (
    (parseWorkshopManagedEntryMarkerV1(regex.scriptName) !== null
      || (capture.inventory !== null && managedIdentityForRegex(regex, capture.inventory) !== null))
    && !claimedRegexIds.has(regex.id)
  ))) {
    targetMaterializationFailure(
      'regexes',
      'source-marker-regex-uncovered',
      'Plan source does not cover every Workshop marker Regex',
    );
  }
  for (const worldbook of capture.state.worldbooks) {
    for (const entry of worldbook.entries) {
      if (
        (inspectWorkshopTavernEntryIdentity(entry).status !== 'missing'
          || parseWorkshopManagedEntryMarkerV1(entry.name) !== null)
        && !claimedWorldbookEntries.has(`${worldbook.name}\u0000${entry.uid}`)
      ) {
        targetMaterializationFailure(
          'worldbook',
          'source-marker-worldbook-uncovered',
          'Plan source does not cover every Workshop marker Worldbook entry',
        );
      }
    }
  }

  return Object.freeze({
    packages,
    worldbookEntries: Object.freeze(worldbookEntries),
    regexes: Object.freeze(regexes),
  });
}

function materializeApplyTarget(
  capture: CaptureRecord,
  plan: WorkshopTavernApplyPlanV1,
  source: MaterializedApplySource,
  evidence: ReadonlyMap<string, VerifiedEvidence>,
  createRegexId: () => string,
): MaterializedApplyTarget {
  const sourcePackages = new Map(source.packages.map((pkg) => (
    [workshopTavernPlanReleaseKeyV1({
      packageId: pkg.packageId,
      version: pkg.version,
      artifactSha256: pkg.artifactSha256,
      releaseDocumentSha256: pkg.releaseDocumentSha256,
    }), pkg] as const
  )));
  const sourceWorldbooks = new Map(source.worldbookEntries.map((entry) => (
    [entryKey(entry.identity.packageId, entry.identity.entryId), entry] as const
  )));
  const sourceRegexes = new Map(source.regexes.map((entry) => (
    [entryKey(entry.identity.packageId, entry.identity.entryId), entry] as const
  )));
  const existingWorldbook = capture.managedWorldbook
    ? findWorldbook(capture.state, capture.managedWorldbook.name)
    : undefined;
  const usedUids = new Set(existingWorldbook?.entries.map(({ uid }) => uid) ?? []);
  const occupiedRegexIds = new Set(capture.state.regexes.map(({ id }) => id));
  const ledgerPackages = new Map(
    capture.managedWorldbook?.ledger.packages.map((pkg) => [pkg.packageId, pkg])
      ?? [],
  );
  const packages: MaterializedApplyTarget['packages'][number][] = [];
  const worldbookEntries: ResolvedWorldbookEntry[] = [];
  const regexes: ResolvedRegexEntry[] = [];

  for (const pkg of plan.target.packages) {
    const releaseKey = workshopTavernPlanReleaseKeyV1(pkg.release);
    const sourcePackage = sourcePackages.get(releaseKey);
    const verified = evidence.get(releaseKey);
    const material = verified?.material;
    const packageDisplayName = material?.package.displayName
      ?? sourcePackage?.displayName;
    if (packageDisplayName === undefined) {
      throw new TypeError('Target package display name is unavailable');
    }
    if (
      verified !== undefined
      && (
        !planReleaseMatchesVerified(pkg.release, verified.release)
        || !isWorkshopTavernEntryInventoryExactV1(
          verified.material.entries,
          pkg.entries,
        )
      )
    ) {
      throw new TypeError('Verified target release does not match the plan');
    }
    if (verified === undefined) {
      // Without signed material the captured ledger is the only inventory
      // authority for this release, so keeping current content needs its
      // complete, ordered inventory. Workshop omits evidence only then.
      const installed = ledgerPackages.get(pkg.release.packageId);
      if (
        !isWorkshopTavernPlanReleaseExactV1(installed, pkg.release)
        || !isWorkshopTavernEntryInventoryExactV1(pkg.entries, installed.entries)
      ) {
        throw new TypeError('Unverified target does not match the captured ledger');
      }
    }
    if (pkg.entries.some(({ body }) => body.mode === 'restore-signed')) {
      if (material === undefined) {
        throw new TypeError('Signed target body is unavailable');
      }
    }
    if (
      sourcePackage === undefined
      && pkg.entries.some(({ body }) => body.mode === 'preserve-current')
    ) {
      throw new TypeError('Preserved target release is absent from source');
    }
    const sourceInventory = new Map(sourcePackage?.entries.map((entry) => (
      [entry.entryId, entry] as const
    )) ?? []);
    const materialEntries = new Map(material?.entries.map((entry) => (
      [entry.entryId, entry] as const
    )) ?? []);
    const inventory: MaterializedApplyTarget[
      'packages'
    ][number]['entries'][number][] = [];

    for (const entry of pkg.entries) {
      const identity = planIdentity(pkg.release, entry);
      const sourceKey = entryKey(pkg.release.packageId, entry.entryId);
      const sourceInventoryEntry = sourceInventory.get(entry.entryId);
      const signed = materialEntries.get(entry.entryId);
      const marker = material === undefined || entry.kind !== 'regex'
        ? null
        : formatWorkshopManagedEntryMarkerV1({
            title: material.package.displayName,
            packageType: material.package.type,
            packageId: pkg.release.packageId,
            version: pkg.release.version,
            artifactSha256Prefix: pkg.release.artifactSha256.slice(0, 16),
            entryId: entry.entryId,
          });

      if (entry.kind === 'regex') {
        const current = sourceRegexes.get(sourceKey)?.regex ?? null;
        const recorded = capture.inventory?.entries.get(sourceKey);
        const recordedRegexId = recorded?.kind === 'regex'
          && capture.inventory?.regexesById.get(recorded.regexId) === recorded
          ? recorded.regexId
          : null;
        if (
          entry.body.mode === 'preserve-current'
          && (current === null || sourceInventoryEntry?.kind !== 'regex')
        ) {
          targetMaterializationFailure(
            'regexes',
            'preserved-regex-unavailable',
            'Preserved target Regex is unavailable from source',
            { packageId: pkg.release.packageId, entryId: entry.entryId },
          );
        }
        if (
          entry.body.mode === 'preserve-current'
          && recordedRegexId !== null
          && current?.id !== recordedRegexId
          && isWorkshopTavernPlanReleaseExactV1(
            ledgerPackages.get(pkg.release.packageId),
            pkg.release,
          )
        ) {
          targetMaterializationFailure(
            'regexes',
            'preserved-regex-ledger-mismatch',
            'Preserved target Regex is not the captured ledger Regex',
            { packageId: pkg.release.packageId, entryId: entry.entryId },
          );
        }
        if (signed !== undefined && signed.kind !== 'regex') {
          throw new TypeError('Verified target Regex has the wrong kind');
        }
        // Reuse the absent ledger ID first, so an interrupted restore leaves
        // the Regex where the old Ledger already points.
        const regexId = current?.id ?? (signed?.kind === 'regex'
          ? allocateManagedRegexId(
              recordedRegexId !== null && !occupiedRegexIds.has(recordedRegexId)
                ? recordedRegexId
                : signed.content.id,
              occupiedRegexIds,
              createRegexId,
            )
          : targetMaterializationFailure(
              'regexes',
              'target-regex-id-unavailable',
              'Target Regex identity is unavailable',
              { packageId: pkg.release.packageId, entryId: entry.entryId },
            ));
        const target = entry.body.mode === 'preserve-current'
          ? workshopTavernObservedRegexSchemaV1.parse({
              ...current!,
              enabled: entry.enabled,
            })
          : signed?.kind === 'regex'
            ? workshopTavernObservedRegexSchemaV1.parse({
                ...projectWorkshopDymodRegexToTavernV2(
                  signed.content,
                  marker!,
                  regexId,
                  entry.enabled,
                ),
              })
            : targetMaterializationFailure(
                'regexes',
                'signed-regex-body-unavailable',
                'Signed target Regex body is unavailable',
                { packageId: pkg.release.packageId, entryId: entry.entryId },
              );
        const mutation: ResolvedRegexEntry['mutation'] =
          entry.body.mode === 'restore-signed'
            ? 'content-restoring-signed'
            : current?.scriptName !== target.scriptName
              ? 'content-preserving-unknown'
              : current?.enabled !== target.enabled
                ? 'enabled'
                : 'none';
        regexes.push({
          identity: { ...identity, kind: 'regex' },
          expected: current,
          regex: target,
          mutation,
        });
        inventory.push({
          entryId: entry.entryId,
          kind: 'regex',
          regexId,
        });
        continue;
      }

      const current = sourceWorldbooks.get(sourceKey)?.entry ?? null;
      if (
        entry.body.mode === 'preserve-current'
        && (current === null || sourceInventoryEntry?.kind !== entry.kind)
      ) {
        targetMaterializationFailure(
          'worldbook',
          'preserved-worldbook-unavailable',
          'Preserved target Worldbook is unavailable from source',
          { packageId: pkg.release.packageId, entryId: entry.entryId },
        );
      }
      if (signed !== undefined && signed.kind !== entry.kind) {
        throw new TypeError('Verified target Worldbook has the wrong kind');
      }
      const reusableMetadata = sourceInventoryEntry !== undefined
        && exactReusableEntityMetadata(sourceInventoryEntry)
        ? sourceInventoryEntry
        : null;
      if (signed === undefined && reusableMetadata === null) {
        throw new TypeError('Reusable target entity metadata is unavailable');
      }
      const displayName = signed !== undefined
        ? signed.content.displayName
        : reusableMetadata!.displayName;
      const images = (signed !== undefined
        ? signed.content.images
        : reusableMetadata!.images).map((image) => ({
          ...image,
          tags: [...image.tags],
        }));
      const uid = current?.uid ?? nextFreeUid(usedUids);
      const entryIdentity = workshopTavernEntryIdentityCodec.encode({
        ...identity,
        kind: entry.kind,
      });
      const name = formatWorkshopTavernWorldbookEntryName(
        entryIdentity.data,
        packageDisplayName,
        displayName,
      );
      const target = entry.body.mode === 'preserve-current'
        ? {
            ...current!,
            name,
            uid,
            enabled: entry.enabled,
          }
        : signed !== undefined
          ? {
              ...projectWorkshopDymodWorldbookToTavernV2(
                signed.content.worldbook,
                name,
                entry.enabled,
              ),
              uid,
            }
          : targetMaterializationFailure(
              'worldbook',
              'signed-worldbook-body-unavailable',
              'Signed target Worldbook body is unavailable',
              { packageId: pkg.release.packageId, entryId: entry.entryId },
            );
      const managedTarget = {
        ...target,
        extra: {
          ...target.extra,
          [WORKSHOP_TAVERN_ENTRY_EXTRA_KEY]: entryIdentity,
        },
      };
      assertWritableWorldbookTarget(managedTarget);
      worldbookEntries.push({ identity, entry: managedTarget });
      inventory.push({
        entryId: entry.entryId,
        kind: entry.kind,
        displayName,
        images,
      });
    }
    packages.push({
      packageId: pkg.release.packageId,
      displayName: packageDisplayName,
      installationOwnership: pkg.installationOwnership,
      version: pkg.release.version,
      artifactSha256: pkg.release.artifactSha256,
      releaseDocumentSha256: pkg.release.releaseDocumentSha256,
      entries: inventory,
    });
  }

  const desiredRegexIds = new Set<string>();
  for (const target of regexes) {
    if (
      desiredRegexIds.has(target.regex.id)
    ) {
      targetMaterializationFailure(
        'regexes',
        'target-regex-id-duplicate',
        'Target Regex identity is duplicated',
        { packageId: target.identity.packageId, entryId: target.identity.entryId },
      );
    }
    desiredRegexIds.add(target.regex.id);
    const collisions = capture.state.regexes.filter((candidate) => (
      candidate.id === target.regex.id
    ));
    if (
      collisions.length !== (target.expected === null ? 0 : 1)
      || (
        target.expected !== null
        && !canonicalJsonEquals(collisions[0], target.expected)
      )
    ) {
      targetMaterializationFailure(
        'regexes',
        'target-regex-local-collision',
        'Target Regex collides with local content',
        { packageId: target.identity.packageId, entryId: target.identity.entryId },
      );
    }
  }

  return Object.freeze({
    managedName: capture.managedWorldbook?.name
      ?? workshopTavernWorldbookName(capture.installationId),
    packages,
    worldbookEntries: Object.freeze(worldbookEntries),
    regexes: Object.freeze(regexes),
  });
}

function nextFreeUid(used: Set<number>): number {
  for (let uid = 0; uid <= 1_000_000; uid += 1) {
    if (!used.has(uid)) {
      used.add(uid);
      return uid;
    }
  }
  return targetMaterializationFailure(
    'worldbook',
    'worldbook-uid-exhausted',
    'Managed Worldbook has no available entry UID',
  );
}

function buildLedger(
  prepared: PreparedPlan,
  target: MaterializedApplyTarget = prepared.target,
): WorkshopTavernInstallationLedger {
  return {
    kind: 'installation-ledger',
    installationId: prepared.capture.installationId,
    revision: prepared.capture.expectedRevision + 1,
    registry: prepared.verification.registry.identity,
    planHash: prepared.planHash,
    packages: target.packages,
  };
}

function buildComponentSelection(
  prepared: PreparedPlan,
): WorkshopTavernComponentSelection | null {
  const target = prepared.plan.target.componentSelection;
  if (target === null) return null;
  return {
    kind: 'component-selection',
    installationId: prepared.capture.installationId,
    revision: prepared.capture.expectedRevision + 1,
    planHash: prepared.planHash,
    ...target,
  };
}

function buildManagedWorldbook(
  prepared: PreparedPlan,
  target: MaterializedApplyTarget = prepared.target,
): readonly WorkshopTavernHostWorldbookEntry[] {
  const existing = prepared.capture.managedWorldbook;
  const entries = target.worldbookEntries.map(({ entry }) => entry);
  const used = new Set(entries.map(({ uid }) => uid));
  for (const entry of findWorldbook(
    prepared.capture.state,
    target.managedName,
  )?.entries ?? []) used.add(entry.uid);
  const bindingUid = existing?.bindingEntry.uid ?? nextFreeUid(used);
  const ledgerUid = existing?.ledgerEntry.uid ?? nextFreeUid(used);
  const binding: WorkshopTavernCharacterBindingV1 = {
    kind: 'character-binding',
    installationId: prepared.capture.installationId,
    characterId: prepared.capture.characterId,
  };
  const componentSelection = buildComponentSelection(prepared);
  const ledgerEntry = componentSelection === null
    ? createWorkshopTavernControlEntry(
        'ledger',
        ledgerUid,
        buildLedger(prepared, target),
      )
    : createWorkshopTavernControlEntry(
        'ledger',
        ledgerUid,
        buildLedger(prepared, target),
        componentSelection,
      );
  return Object.freeze([
    ...entries,
    createWorkshopTavernControlEntry('binding', bindingUid, binding),
    ledgerEntry,
  ]);
}

function requireUniqueRegexLocator(
  regexes: readonly WorkshopTavernObservedRegexV1[],
  locator: Readonly<{ id: string; scriptName: string }>,
): WorkshopTavernObservedRegexV1 {
  const matches = regexes.filter((regex) => (
    regex.id === locator.id
  ));
  if (matches.length !== 1 || matches[0]!.scriptName !== locator.scriptName) {
    throw new TypeError('Regex target locator is ambiguous');
  }
  return matches[0]!;
}

function cardRegexObservable(
  state: WorkshopTavernCardRegexStateV1,
): WorkshopTavernObservedRegexV1 {
  return workshopTavernObservedRegexSchemaV1.parse({
    id: state.sourceIdentity.id,
    scriptName: state.sourceIdentity.scriptName,
    enabled: state.enabled,
    ...state.content,
  });
}

function createApplyReadbackScope(
  capture: CaptureRecord,
  plan: WorkshopTavernApplyPlanV1,
  source: MaterializedApplySource,
): ApplyReadbackScope {
  const packageRegexIds = new Set(source.regexes.map(({ regex }) => regex.id));
  const cardRegexes = plan.source.cardRegexes.map((state) => {
    const sourceRef = capture.sources.get(state.sourceId);
    const current = requireUniqueRegexLocator(
      capture.state.regexes,
      state.sourceIdentity,
    );
    if (
      sourceRef?.kind !== 'regex'
      || sourceRef.regexId !== state.sourceIdentity.id
      || packageRegexIds.has(current.id)
      || !canonicalJsonEquals(current, cardRegexObservable(state))
    ) {
      throw new TypeError('Card Regex source does not match the captured plan');
    }
    return Object.freeze({
      sourceId: state.sourceId,
      identity: state.sourceIdentity,
    });
  });
  const physicalPrimaryTargets = new Set<string>();
  const primaryWorldbooks = plan.source.primaryWorldbooks.map((state) => {
    const sourceRef = capture.sources.get(state.sourceId);
    if (
      sourceRef?.kind !== 'worldbook'
      || sourceRef.source !== 'primary'
    ) {
      throw new TypeError('Primary Worldbook source is not captured');
    }
    const key = `${sourceRef.worldbookName}\u0000${sourceRef.uid}`;
    const matches = findWorldbook(capture.state, sourceRef.worldbookName)
      ?.entries.filter(({ uid }) => uid === sourceRef.uid) ?? [];
    if (
      physicalPrimaryTargets.has(key)
      || matches.length !== 1
      || matches[0]!.enabled !== state.enabled
    ) {
      throw new TypeError('Primary Worldbook source does not match the plan');
    }
    physicalPrimaryTargets.add(key);
    return Object.freeze({
      sourceId: state.sourceId,
      worldbookName: sourceRef.worldbookName,
      uid: sourceRef.uid,
    });
  });
  return Object.freeze({
    managedName: capture.managedWorldbook?.name
      ?? workshopTavernWorldbookName(capture.installationId),
    cardRegexes: Object.freeze(cardRegexes),
    primaryWorldbooks: Object.freeze(primaryWorldbooks),
  });
}

function normalizeApplyState(
  capture: CaptureRecord,
  scope: ApplyReadbackScope,
): NormalizedApplyState {
  return Object.freeze({
    characterId: capture.characterId,
    blocked: finalReadbackSlotReaders.blocked(capture),
    bindings: finalReadbackSlotReaders.bindings(capture),
    managedWorldbook: finalReadbackSlotReaders.managedWorldbook(capture, scope),
    workshopRegexes: finalReadbackSlotReaders.workshopRegexes(capture),
    cardRegexes: finalReadbackSlotReaders.cardRegexes(capture, scope),
    primaryWorldbooks: finalReadbackSlotReaders.primaryWorldbooks(capture, scope),
  });
}

function normalizeApplyAdmissionState(
  capture: CaptureRecord,
  scope: ApplyReadbackScope,
): ApplyAdmissionState {
  return Object.freeze({
    applyState: normalizeApplyState(capture, scope),
    coverage: capture.state.coverage,
    environment: capture.state.environment,
    externalRegexes: capture.state.externalRegexes,
  });
}

function buildTargetState(
  prepared: PreparedPlan,
  scope: ApplyReadbackScope,
  sourceState: NormalizedApplyState,
): NormalizedApplyState {
  const sourcePrimary = new Map(sourceState.primaryWorldbooks.map((entry) => (
    [entry.sourceId, entry] as const
  )));
  const primaryWorldbooks = prepared.plan.target.primaryWorldbooks.map((state) => {
    const source = sourcePrimary.get(state.sourceId);
    if (source === undefined) {
      throw new TypeError('Primary Worldbook target has no source');
    }
    return Object.freeze({
      ...source,
      entry: Object.freeze({ ...source.entry, enabled: state.enabled }),
    });
  });
  const candidateBindings = prepared.capture.managedWorldbook?.bound === true
    ? prepared.capture.state.bindings
    : {
        ...prepared.capture.state.bindings,
        additional: [
          ...prepared.capture.state.bindings.additional.filter(
            (name) => name !== prepared.target.managedName,
          ),
          prepared.target.managedName,
        ],
      };
  const parsedBindings = workshopTavernCharacterBindingsSchema.safeParse(
    candidateBindings,
  );
  if (!parsedBindings.success) {
    targetMaterializationFailure(
      'worldbook-bindings',
      'target-bindings-not-writable',
      'Target character Worldbook bindings cannot be written exactly',
    );
  }
  const targetBindings = parsedBindings.data;
  return Object.freeze({
    characterId: prepared.capture.characterId,
    blocked: false,
    bindings: targetBindings,
    managedWorldbook: Object.freeze({
      name: prepared.target.managedName,
      entries: buildManagedWorldbook(prepared),
    }),
    workshopRegexes: Object.freeze(prepared.target.regexes.map(
      ({ regex }) => regex,
    )),
    cardRegexes: Object.freeze(prepared.plan.target.cardRegexes.map((state) => ({
      sourceId: state.sourceId,
      regex: cardRegexObservable(state),
    }))),
    primaryWorldbooks: Object.freeze(primaryWorldbooks),
  });
}

function buildRegexMutation(
  prepared: PreparedRecord,
  capture: CaptureRecord = prepared.capture,
): WorkshopTavernCharacterRegexMutation {
  const desiredPackageIds = new Set(
    prepared.target.regexes.map(({ regex }) => regex.id),
  );
  const removals = prepared.source.regexes
    .filter(({ regex }) => !desiredPackageIds.has(regex.id))
    .map(({ regex }) => requireUniqueRegexLocator(capture.state.regexes, regex));
  const updates: WorkshopTavernCharacterRegexMutation['updates'][number][] = [];
  const targetCardRegexes = new Map(prepared.plan.target.cardRegexes.map(
    (state) => [state.sourceId, state] as const,
  ));
  for (const source of prepared.plan.source.cardRegexes) {
    const target = targetCardRegexes.get(source.sourceId);
    if (target === undefined) {
      throw new TypeError('Card Regex target is unavailable');
    }
    const expected = requireUniqueRegexLocator(
      capture.state.regexes,
      source.sourceIdentity,
    );
    const desired = cardRegexObservable(target);
    if (canonicalJsonEquals(expected, desired)) continue;
    if (source.componentId === null) {
      updates.push({
        kind: 'enabled',
        expected,
        enabled: target.enabled,
      });
      continue;
    }
    updates.push({
      kind: 'content',
      expected,
      preserveUnknownFields: true,
      regex: desired,
    });
  }
  for (const target of prepared.target.regexes) {
    if (target.mutation === 'none') continue;
    if (target.mutation === 'enabled') {
      if (!target.expected) {
        throw new TypeError('Regex switch target is unavailable');
      }
      updates.push({
        kind: 'enabled',
        expected: target.expected,
        enabled: target.regex.enabled,
      });
      continue;
    }
    updates.push({
      kind: 'content',
      expected: target.expected,
      preserveUnknownFields:
        target.mutation === 'content-preserving-unknown',
      regex: target.regex,
    });
  }
  return Object.freeze({
    target: capture.characterRegexCapture.target,
    expectedRawRegexes: capture.characterRegexCapture.rawRegexes,
    removals: Object.freeze(removals.map((expected) => ({ expected }))),
    updates: Object.freeze(updates),
    managedOrderIds: Object.freeze(prepared.target.regexes.map(
      ({ regex }) => regex.id,
    )),
  });
}

function regexMutationChangesState(
  capture: CaptureRecord,
  mutation: WorkshopTavernCharacterRegexMutation,
): boolean {
  if (mutation.removals.length > 0 || mutation.updates.length > 0) return true;
  const desired = new Set(mutation.managedOrderIds);
  const currentOrder = capture.state.regexes
    .filter(({ id }) => desired.has(id))
    .map(({ id }) => id);
  return !canonicalJsonEquals(currentOrder, mutation.managedOrderIds);
}

function preflightMatches(
  prepared: PreparedRecord,
  preflight: CaptureRecord,
): boolean {
  if (
    preflight.installationId !== prepared.capture.installationId
    || preflight.expectedRevision !== prepared.capture.expectedRevision
  ) return false;
  try {
    return canonicalJsonEquals(
      normalizeApplyAdmissionState(preflight, prepared.scope),
      prepared.sourceAdmissionState,
    );
  } catch {
    return false;
  }
}

function primaryWorldbookChanges(
  prepared: PreparedRecord,
  fresh: CaptureRecord,
): ReadonlyMap<string, readonly WorkshopTavernWorldbookEnabledChange[]> {
  const byWorldbook = new Map<
    string,
    Map<number, boolean>
  >();
  const targetBySourceId = new Map(
    prepared.plan.target.primaryWorldbooks.map((state) => (
      [state.sourceId, state] as const
    )),
  );
  for (const source of prepared.scope.primaryWorldbooks) {
    const target = targetBySourceId.get(source.sourceId);
    if (target === undefined) {
      throw new TypeError('Primary Worldbook target disappeared');
    }
    const switches = byWorldbook.get(source.worldbookName)
      ?? new Map<number, boolean>();
    switches.set(source.uid, target.enabled);
    byWorldbook.set(source.worldbookName, switches);
  }
  return new Map([...byWorldbook].map(([name, switches]) => {
    const worldbook = findWorldbook(fresh.state, name);
    if (!worldbook) throw new TypeError('Primary Worldbook disappeared');
    return [
      name,
      [...switches].map(([uid, enabled]) => {
        const matches = worldbook.entries.filter((candidate) => candidate.uid === uid);
        if (matches.length !== 1) {
          throw new TypeError('Primary Worldbook target is ambiguous');
        }
        return { uid, expectedEnabled: matches[0]!.enabled, enabled };
      }),
    ] as const;
  }));
}

const finalReadbackSlotReaders = Object.freeze({
  blocked: (capture: CaptureRecord): boolean => capture.blocked,
  bindings: (capture: CaptureRecord) => capture.state.bindings,
  managedWorldbook: (capture: CaptureRecord, scope: ApplyReadbackScope) => {
    const managed = findWorldbook(capture.state, scope.managedName);
    return managed === undefined
      ? null
      : Object.freeze({ name: managed.name, entries: managed.entries });
  },
  workshopRegexes: (capture: CaptureRecord) => Object.freeze(
    capture.state.regexes.filter(
      (regex) => parseWorkshopManagedEntryMarkerV1(regex.scriptName) !== null
        || (
          capture.inventory !== null
          && managedIdentityForRegex(regex, capture.inventory) !== null
        ),
    ),
  ),
  cardRegexes: (capture: CaptureRecord, scope: ApplyReadbackScope) => Object.freeze(
    scope.cardRegexes.map(({ sourceId, identity }) => ({
      sourceId,
      regex: requireUniqueRegexLocator(capture.state.regexes, identity),
    })),
  ),
  primaryWorldbooks: (capture: CaptureRecord, scope: ApplyReadbackScope) => Object.freeze(
    scope.primaryWorldbooks.map((source) => {
      const matches = findWorldbook(capture.state, source.worldbookName)
        ?.entries.filter(({ uid }) => uid === source.uid) ?? [];
      if (matches.length !== 1) {
        throw new TypeError('Primary Worldbook readback is ambiguous');
      }
      return {
        ...source,
        entry: matches[0]!,
      };
    }),
  ),
});

const finalReadbackSlotComparisons: readonly Readonly<{
  slot: ApplyReadbackSlot;
  key: keyof typeof finalReadbackSlotReaders;
}>[] = [
  { slot: 'blocked', key: 'blocked' },
  { slot: 'bindings', key: 'bindings' },
  { slot: 'managed-worldbook', key: 'managedWorldbook' },
  { slot: 'workshop-regexes', key: 'workshopRegexes' },
  { slot: 'card-regexes', key: 'cardRegexes' },
  { slot: 'primary-worldbooks', key: 'primaryWorldbooks' },
];

const READBACK_DIFFERENCE_LIMIT = 8;
const READBACK_DIFFERENCE_DEPTH = 16;
// Normalized slots carry schema field names, except below a controlled `extra`
// key, whose value the host persists unchecked: every key there is masked.
const readbackPathKeyPattern = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/u;

function readbackValueShape(
  value: unknown,
  present: boolean,
): ApplyReadbackValueShape {
  if (!present) return 'missing';
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  switch (typeof value) {
    case 'boolean': return 'boolean';
    case 'number': return 'number';
    case 'string': return 'string';
    case 'object': return 'object';
    default: return 'other';
  }
}

function isReadbackRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Locates where final readback departs from the target for triage. It
 * reports bounded paths, value shapes and lengths, never compared values.
 */
function describeReadbackDifferences(
  observed: unknown,
  target: unknown,
): ApplyReadbackDifferences {
  const differences: ApplyReadbackDifference[] = [];
  let truncated = false;
  const record = (
    path: string,
    left: unknown,
    leftPresent: boolean,
    right: unknown,
    rightPresent: boolean,
  ): void => {
    if (differences.length >= READBACK_DIFFERENCE_LIMIT) {
      truncated = true;
      return;
    }
    const length = (value: unknown, present: boolean) => (
      present && (typeof value === 'string' || Array.isArray(value))
        ? value.length
        : undefined
    );
    const observedLength = length(left, leftPresent);
    const targetLength = length(right, rightPresent);
    differences.push(Object.freeze({
      path,
      observed: readbackValueShape(left, leftPresent),
      target: readbackValueShape(right, rightPresent),
      ...(observedLength === undefined ? {} : { observedLength }),
      ...(targetLength === undefined ? {} : { targetLength }),
    }));
  };
  const visit = (
    path: string,
    left: unknown,
    leftPresent: boolean,
    right: unknown,
    rightPresent: boolean,
    depth: number,
    key: string | null,
    opaque: boolean,
  ): void => {
    if (truncated) return;
    // `===` matches canonical JSON for leaves (-0 equals 0); NaN cannot be canonical.
    if (leftPresent && rightPresent && left === right) return;
    if (leftPresent && rightPresent && depth < READBACK_DIFFERENCE_DEPTH) {
      if (Array.isArray(left) && Array.isArray(right)) {
        if (left.length !== right.length) record(path, left, true, right, true);
        for (let index = 0; index < Math.min(left.length, right.length); index += 1) {
          visit(`${path}[${index}]`, left[index], true, right[index], true, depth + 1, null, opaque);
        }
        return;
      }
      if (isReadbackRecord(left) && isReadbackRecord(right)) {
        const childOpaque = opaque || key === 'extra';
        const keys = [...new Set([...Object.keys(left), ...Object.keys(right)])].sort();
        for (const childKey of keys) {
          visit(
            !opaque && readbackPathKeyPattern.test(childKey) ? `${path}.${childKey}` : `${path}[?]`,
            left[childKey],
            Object.hasOwn(left, childKey),
            right[childKey],
            Object.hasOwn(right, childKey),
            depth + 1,
            childKey,
            childOpaque,
          );
        }
        return;
      }
    }
    record(path, left, leftPresent, right, rightPresent);
  };
  try {
    visit('$', observed, true, target, true, 0, null, false);
  } catch {
    truncated = true;
  }
  return Object.freeze({ differences: Object.freeze(differences), truncated });
}

function assertFinalReadbackMatchesTarget(
  prepared: PreparedRecord,
  finalCapture: CaptureRecord,
): void {
  if (finalCapture.characterId !== prepared.targetState.characterId) {
    throw new WorkshopTavernApplyReadbackMismatchError(
      'character-id',
      'readback-mismatch',
      'Final installation verification failed at slot character-id',
    );
  }
  for (const { slot, key } of finalReadbackSlotComparisons) {
    let observed: unknown;
    try {
      observed = finalReadbackSlotReaders[key](finalCapture, prepared.scope);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new WorkshopTavernApplyReadbackMismatchError(
        slot,
        'readback-unreadable',
        `Final installation readback failed while reading slot ${slot}: ${message}`,
        { cause: error },
      );
    }
    const target: unknown = prepared.targetState[key];
    let equal = false;
    let comparisonFailure: unknown;
    let comparisonFailed = false;
    try {
      equal = canonicalJsonEquals(observed, target);
    } catch (error) {
      // Non-JSON on either side cannot verify the target; keep why for triage.
      comparisonFailed = true;
      comparisonFailure = error;
    }
    if (!equal) {
      const located = describeReadbackDifferences(observed, target);
      const first = located.differences[0];
      const location = first === undefined ? '' : ` (first difference at ${first.path})`;
      throw new WorkshopTavernApplyReadbackMismatchError(
        slot,
        comparisonFailed ? 'readback-uncomparable' : 'readback-mismatch',
        comparisonFailed
          ? `Final installation verification could not compare slot ${slot}${location}`
          : `Final installation verification failed at slot ${slot}${location}`,
        comparisonFailed ? { cause: comparisonFailure } : undefined,
        located,
      );
    }
  }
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
    this.#now = options.now ?? Date.now;
    this.#onApplySucceeded = options.onApplySucceeded ?? (async () => undefined);
  }

  invalidate(): void {
    this.#closed = true;
    this.#actionEpoch += 1;
    this.#capture = null;
    this.#prepared = null;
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
    this.#emitFailure(emit, message.actionId, 'cancelled', false);
  }

  #isActionCurrent(actionEpoch: number): boolean {
    return !this.#closed && this.#actionEpoch === actionEpoch;
  }

  async #captureCurrent(
    installationHint?: string,
  ): Promise<CaptureRecord> {
    const reader = this.#adapter.createReadScope();
    const scan = await reader.scanOwnership();
    if (
      this.#sessionCharacterId === null
      || scan.characterId !== this.#sessionCharacterId
    ) {
      throw new WorkshopTavernHostError('character-changed', 'Workshop Tavern session character changed');
    }
    const ownership = inspectManagedWorldbook(scan);
    const projectedWorldbookNames = new Set<string>();
    if (scan.bindings.primary !== null) {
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
    const [worldbooks, characterRegexCapture, optionalCaptures] = await Promise.all([
      Promise.all([...projectedWorldbookNames].map(
        (name) => reader.readWorldbook(name),
      )),
      reader.captureCharacterRegexes(),
      Promise.allSettled([
        reader.readGlobalRegexes(),
        reader.readPresetRegexes(),
        reader.readEnvironment(),
      ] as const),
    ]);
    const [globalRegexCapture, presetRegexCapture, environmentCapture] =
      optionalCaptures;
    if (characterRegexCapture.target.avatar !== scan.characterId) {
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
        });
    let state: CapturedWorkshopTavernState = Object.freeze({
      ...scan,
      worldbooks: Object.freeze(worldbooks),
      regexes: Object.freeze(regexes),
      externalRegexes: Object.freeze([]),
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
      }),
    });
    const diagnostics = [...ownership.diagnostics];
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
    const requiredEntryCount = snapshot.worldbookEntries.length + snapshot.regexes.length;
    if (requiredEntryCount > WORKSHOP_TAVERN_READ_LIMITS.entries) {
      throw new WorkshopTavernAdapterError({
        stage: 'snapshot-encoding',
        field: 'snapshot',
        reason: 'size-limit-exceeded',
      });
    }
    let snapshotBytes: Uint8Array;
    try {
      snapshotBytes = encodeWorkshopTavernSnapshotBytesV5(snapshot);
    } catch (error) {
      throw new WorkshopTavernAdapterError(
        { stage: 'snapshot-encoding', field: 'snapshot',
          ...(error instanceof WorkshopTavernSnapshotLimitError ? { reason: 'size-limit-exceeded' as const } : {}) },
        { cause: error },
      );
    }
    // Keep optional scopes complete and admit them only after required content.
    // The snapshot and CAS read set must describe the same captured coverage.
    for (const [scope, coverageKey, result] of [
      ['global', 'globalRegexes', globalRegexCapture],
      ['preset', 'presetRegexes', presetRegexCapture],
    ] as const) {
      if (result.status !== 'fulfilled') continue;
      if (
        requiredEntryCount + snapshot.externalRegexes.length + result.value.length
          > WORKSHOP_TAVERN_READ_LIMITS.entries
      ) continue;
      const candidate: WorkshopTavernSnapshotV3 = {
        ...snapshot,
        externalRegexes: [
          ...snapshot.externalRegexes,
          ...result.value.map((regex) => ({ scope, regex })),
        ],
        coverage: { ...snapshot.coverage, [coverageKey]: true },
      };
      try {
        snapshotBytes = encodeWorkshopTavernSnapshotBytesV5(candidate);
        snapshot = candidate;
      } catch (error) {
        if (!(error instanceof WorkshopTavernSnapshotLimitError)) throw error;
      }
    }
    state = Object.freeze({
      ...state,
      externalRegexes: Object.freeze(snapshot.externalRegexes),
      coverage: Object.freeze(snapshot.coverage),
    });
    return {
      state,
      characterRegexCapture,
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
      const capture = await this.#captureCurrent();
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
      reportWorkshopTavernFailure('snapshot capture', error, message.actionId, { diagnostic, partial: false });
      this.#emitFailure(
        emit,
        message.actionId,
        'host-incompatible',
        false,
        diagnostic,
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
      this.#prepared = {
        ...preparedPlan,
        scope,
        sourceAdmissionState: normalizeApplyAdmissionState(capture, scope),
        targetState: buildTargetState(preparedPlan, scope, sourceState),
      };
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
      reportWorkshopTavernFailure('apply preparation', error, message.actionId, { diagnostic, partial: false });
      this.#emitFailure(
        emit,
        message.actionId,
        error instanceof WorkshopDymodCryptoError
          ? 'host-incompatible'
          : 'verification-failed',
        false,
        diagnostic,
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
    const writeMutation = async (
      operation: () => Promise<void>,
    ): Promise<void> => {
      if (!this.#isActionCurrent(actionEpoch)) {
        throw new TypeError('Controller session was invalidated');
      }
      try {
        await operation();
        mutated = true;
      } catch (error) {
        if (
          !(error instanceof WorkshopTavernMutationConflictError)
          && !(error instanceof WorkshopTavernAdapterError && error.submission === 'not-submitted')
        ) {
          mutated = true;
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
        };
        this.#outcomes.set(message.actionId, outcome);
        this.#emitFailure(
          emit,
          message.actionId,
          outcome.code,
          outcome.partial,
          outcome.diagnostic,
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
        };
        this.#outcomes.set(message.actionId, outcome);
        this.#emitFailure(
          emit,
          message.actionId,
          outcome.code,
          outcome.partial,
          outcome.diagnostic,
        );
        return;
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

      const regexMutation = buildRegexMutation(prepared, preflight);
      if (regexMutationChangesState(preflight, regexMutation)) {
        failureDiagnostic = { stage: 'apply-write', field: 'regexes' };
        await writeMutation(
          () => this.#adapter.mutateCharacterRegexes(regexMutation),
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
      let finalCapture: CaptureRecord;
      try {
        finalCapture = await this.#captureCurrent(
          prepared.capture.installationId,
        );
      } catch (cause) {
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
      const diagnostic = safeFailureDiagnostic(
        error instanceof WorkshopTavernFinalCaptureError ? error.cause : error,
        !mutated
          && error instanceof WorkshopTavernAdapterError
          && error.submission === 'not-submitted'
          ? { ...failureDiagnostic, stage: 'apply-preflight' }
          : failureDiagnostic,
        false,
      );
      if (!conflict) {
        reportWorkshopTavernFailure('prepared apply', error, message.actionId, {
          diagnostic,
          partial: mutated,
          scope: {
            cardRegexCount: prepared.scope.cardRegexes.length,
            primaryWorldbookEntryCount: prepared.scope.primaryWorldbooks.length,
          },
          environment: prepared.capture.state.environment,
          coverage: prepared.capture.state.coverage,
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
                : 'write-failed',
        partial: mutated,
        diagnostic,
      };
      this.#outcomes.set(message.actionId, outcome);
      this.#capture = null;
      this.#emitFailure(
        emit,
        message.actionId,
        outcome.code,
        outcome.partial,
        outcome.diagnostic,
      );
    } finally {
      this.#activeApplyMutating = false;
    }
  }

  #emit(
    emit: Emit,
    message: HostMessageBody,
  ): void {
    emit(workshopTavernHostMessageDataSchemaV3.parse({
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
  ): void {
    this.#emit(emit, {
      type: 'failure',
      actionId,
      code,
      partial,
      ...(diagnostic === undefined ? {} : { diagnostic }),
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
