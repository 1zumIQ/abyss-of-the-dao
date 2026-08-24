import {
  WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
  WORKSHOP_TAVERN_PROTOCOL_LIMITS,
  encodeWorkshopTavernSnapshotBytesV1,
  projectWorkshopTavernRegexObservableV1,
  workshopTavernObservedRegexSchemaV1,
  workshopTavernApplyPlanSchemaV2,
  workshopTavernArtifactTransferSchemaV1,
  workshopTavernRegistrySnapshotTransferSchemaV1,
  workshopTavernFrameMessageDataSchemaV1,
  workshopTavernHostMessageDataSchemaV1,
  type WorkshopTavernApplyPlanV2,
  type WorkshopTavernPackageRemovalApplyPlanV2,
  type WorkshopTavernResolvedTargetApplyPlanV2,
  type WorkshopTavernArtifactTransferV1,
  type WorkshopTavernFailureDiagnosticV1,
  type WorkshopTavernFrameMessage,
  type WorkshopTavernHostMessage,
  type WorkshopTavernObservedRegexV1,
  type WorkshopTavernRegistrySnapshotTransferV1,
  type WorkshopTavernSnapshotV1,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import type { ImageV2 } from '@daoyuan/catalog/images';
import {
  projectWorkshopDymodRegexToTavernV1,
  projectWorkshopDymodWorldbookToTavernV1,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/tavern-projector';
import {
  WorkshopDymodVerificationError,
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
} from '../adapters';
import {
  WORKSHOP_TAVERN_BINDING_ENTRY_NAME,
  WORKSHOP_TAVERN_LEDGER_ENTRY_NAME,
  createWorkshopTavernControlEntry,
  decodeWorkshopTavernBindingEntry,
  decodeWorkshopTavernLedgerEntry,
  formatWorkshopManagedEntryMarker,
  inspectWorkshopTavernComponentSelectionEntry,
  parseWorkshopManagedEntryMarker,
  toWorkshopTavernInstallationSummary,
  workshopTavernWorldbookName,
  type WorkshopTavernCharacterBindingV1,
  type WorkshopTavernHostWorldbookEntryV1,
  type WorkshopTavernInstallationLedger,
  type WorkshopTavernComponentSelection,
} from '../domain';
import { reportWorkshopTavernFailure } from '../runtime/console-diagnostics';

const RESOLVED_APPLY_HASH_DOMAIN = 'daoyuan.workshop.tavern.resolved-apply.v1';

type Emit = (message: WorkshopTavernHostMessage) => void;
type WorkshopTavernHostMessageBody =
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

export type WorkshopTavernControllerOptions = Readonly<{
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
  binding: WorkshopTavernCharacterBindingV1;
  ledger: WorkshopTavernInstallationLedger;
  componentSelection: WorkshopTavernComponentSelection | null;
  bindingEntry: WorkshopTavernHostWorldbookEntryV1;
  ledgerEntry: WorkshopTavernHostWorldbookEntryV1;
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
  snapshot: WorkshopTavernSnapshotV1;
  characterId: string;
  installationId: string;
  expectedRevision: number;
  managedWorldbook: ManagedWorldbook | null;
  sources: ReadonlyMap<string, Source>;
  blocked: boolean;
}>;

type PreparedRecord = Readonly<{
  previewId: string;
  capture: CaptureRecord;
  plan: WorkshopTavernApplyPlanV2;
  verification: WorkshopDymodVerifiedTransport;
  resolved: ResolvedApplyTarget;
  planHash: string;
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
    diagnostic?: WorkshopTavernFailureDiagnosticV1;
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
  entry: WorkshopTavernHostWorldbookEntryV1;
}>;

type ResolvedRegexEntry = Readonly<{
  identity: PlanEntryIdentity & Readonly<{ kind: 'regex' }>;
  expected: WorkshopTavernObservedRegexV1 | null;
  regex: WorkshopTavernObservedRegexV1;
  mutation: 'none' | 'enabled' | 'content-preserving-unknown'
    | 'content-restoring-signed';
}>;

type ResolvedApplyTarget = Readonly<{
  managedName: string;
  packages: WorkshopTavernInstallationLedger['packages'];
  worldbookEntries: readonly ResolvedWorldbookEntry[];
  regexes: readonly ResolvedRegexEntry[];
  unmanagedRegexRemovals: readonly WorkshopTavernObservedRegexV1[];
}>;

type WorkshopTavernFailureField = NonNullable<
  WorkshopTavernFailureDiagnosticV1['field']
>;

class WorkshopTavernTargetMaterializationError extends TypeError {
  constructor(
    readonly field: Extract<
      WorkshopTavernFailureField,
      'plan' | 'regexes' | 'worldbook'
    >,
    message: string,
  ) {
    super(message);
    this.name = 'WorkshopTavernTargetMaterializationError';
  }
}

function targetMaterializationFailure(
  field: WorkshopTavernTargetMaterializationError['field'],
  message: string,
): never {
  throw new WorkshopTavernTargetMaterializationError(field, message);
}

function isControlEntry(entry: WorkshopTavernHostWorldbookEntryV1): boolean {
  return entry.name === WORKSHOP_TAVERN_BINDING_ENTRY_NAME
    || entry.name === WORKSHOP_TAVERN_LEDGER_ENTRY_NAME;
}

function sameJson(left: unknown, right: unknown): boolean {
  return requireCanonicalJson(left) === requireCanonicalJson(right);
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

function regexObservableContent(regex: WorkshopTavernObservedRegexV1) {
  const observable = projectWorkshopTavernRegexObservableV1(regex);
  if (observable.kind !== 'regex') {
    throw new TypeError('Expected a Regex observable projection');
  }
  return observable.content;
}

function observedWorldbookEntry(
  entry: WorkshopTavernHostWorldbookEntryV1,
): WorkshopTavernSnapshotV1['worldbookEntries'][number]['entry'] {
  const observed = { ...entry };
  delete observed.extra;
  return observed;
}

function bytesToHex(bytes: Uint8Array): string {
  return [...bytes].map((value) => value.toString(16).padStart(2, '0')).join('');
}

async function domainHash(domain: string, value: unknown): Promise<string> {
  const input = new TextEncoder().encode(requireCanonicalJson({ domain, value }));
  const digest = await globalThis.crypto.subtle.digest('SHA-256', input);
  return bytesToHex(new Uint8Array(digest));
}

function safeFailureDiagnostic(
  error: unknown,
  fallback: WorkshopTavernFailureDiagnosticV1,
  preserveAdapterStage = true,
): WorkshopTavernFailureDiagnosticV1 {
  if (error instanceof WorkshopTavernTargetMaterializationError) {
    return { stage: fallback.stage, field: error.field };
  }
  if (!(error instanceof WorkshopTavernAdapterError)) return fallback;
  const stage = preserveAdapterStage
    ? error.diagnostic.stage
    : fallback.stage;
  const field = error.diagnostic.field ?? fallback.field;
  const reason = error.diagnostic.reason;
  return {
    stage,
    ...(field === undefined ? {} : { field }),
    ...(reason === undefined ? {} : { reason }),
  };
}

function randomToken(): string {
  const bytes = new Uint8Array(18);
  globalThis.crypto.getRandomValues(bytes);
  return `id_${bytesToHex(bytes)}`;
}

function randomUuidV4(): string {
  if (typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID().toLowerCase();
  }
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytesToHex(bytes);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}`
    + `-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function releaseKey(packageId: string, version: string): string {
  return `${packageId}\u0000${version}`;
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
  diagnostics: WorkshopTavernSnapshotV1['diagnostics'];
  blocked: boolean;
}> {
  const diagnostics: Array<WorkshopTavernSnapshotV1['diagnostics'][number]> = [];
  const ownershipCandidates: ManagedWorldbook[] = [];
  let blocked = false;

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
        entry: WorkshopTavernHostWorldbookEntryV1;
        data: WorkshopTavernCharacterBindingV1;
      } => value.data !== null);
    const decodedLedgers = namedLedgers
      .filter((candidate) => candidate.status === 'valid')
      .map(({ entry }) => ({
        entry,
        data: decodeWorkshopTavernLedgerEntry(entry),
      }))
      .filter((value): value is {
        entry: WorkshopTavernHostWorldbookEntryV1;
        data: WorkshopTavernInstallationLedger;
      } => value.data !== null);

    const claimsCurrentCharacter = decodedBindings.some(
      ({ data }) => data.characterId === state.characterId,
    );
    if (
      claimsCurrentCharacter
      && !state.bindings.additional.includes(worldbook.name)
    ) {
      diagnostics.push({ code: 'orphan-binding-marker' });
    }
    if (!state.bindings.additional.includes(worldbook.name)) continue;

    if (
      namedBindings.length === 0
      && namedLedgers.length === 0
    ) {
      continue;
    }
    if (
      namedBindings.length !== 1
      || namedLedgers.length !== 1
      || decodedBindings.length !== 1
      || decodedLedgers.length !== 1
      || decodedBindings[0].data.characterId !== state.characterId
      || decodedBindings[0].data.installationId
        !== decodedLedgers[0].data.installationId
    ) {
      diagnostics.push({ code: 'ownership-ambiguous' });
      blocked = true;
      continue;
    }

    const componentSelection = inspectWorkshopTavernComponentSelectionEntry(
      decodedLedgers[0].entry,
    );
    if (componentSelection.status === 'invalid') {
      diagnostics.push({ code: 'component-selection-invalid' });
      blocked = true;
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
      blocked = true;
    }

    ownershipCandidates.push({
      name: worldbook.name,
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
    diagnostics.push({ code: 'ownership-ambiguous' });
    blocked = true;
  }

  return {
    managed: ownershipCandidates.length === 1 ? ownershipCandidates[0] : null,
    diagnostics,
    blocked,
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
  return { releases, entries, duplicate };
}

function managedIdentityForWorldbookEntry(
  entry: WorkshopTavernHostWorldbookEntryV1,
  ledger: WorkshopTavernInstallationLedger,
): PlanEntryIdentity | null {
  const marker = parseWorkshopManagedEntryMarker(entry.name);
  if (!marker) return null;
  const { releases, entries } = inventoryMaps(ledger);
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
  ledger: WorkshopTavernInstallationLedger,
): (PlanEntryIdentity & Readonly<{ regexId: string }>) | null {
  const marker = parseWorkshopManagedEntryMarker(regex.scriptName);
  if (!marker) return null;
  const { releases, entries } = inventoryMaps(ledger);
  const release = releases.get(marker.packageId);
  const inventory = entries.get(entryKey(marker.packageId, marker.entryId));
  if (
    !release
    || !inventory
    || inventory.kind !== 'regex'
    || inventory.regexId !== regex.id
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
    kind: 'regex',
    regexId: regex.id,
  };
}

function validateExistingInventory(
  state: CapturedWorkshopTavernState,
  managed: ManagedWorldbook,
): boolean {
  const { releases, entries, duplicate } = inventoryMaps(managed.ledger);
  if (duplicate) return false;
  const worldbook = findWorldbook(state, managed.name);
  if (!worldbook) return false;
  const observed = new Set<string>();

  for (const entry of worldbook.entries) {
    if (isControlEntry(entry)) continue;
    const identity = managedIdentityForWorldbookEntry(entry, managed.ledger);
    if (!identity) return false;
    const key = entryKey(identity.packageId, identity.entryId);
    if (observed.has(key)) return false;
    observed.add(key);
  }
  for (const regex of state.regexes) {
    const marker = parseWorkshopManagedEntryMarker(regex.scriptName);
    if (!marker) continue;
    const key = entryKey(marker.packageId, marker.entryId);
    const inventory = entries.get(key);
    if (inventory === undefined) continue;
    const release = releases.get(marker.packageId);
    if (
      !release
      || inventory.kind !== 'regex'
      || inventory.regexId !== regex.id
      || marker.version !== release.version
      || marker.artifactSha256Prefix !== release.artifactSha256.slice(0, 16)
    ) return false;
    const identity = managedIdentityForRegex(regex, managed.ledger);
    if (!identity) return false;
    if (observed.has(key)) return false;
    observed.add(key);
  }
  return observed.size === entries.size
    && [...entries.keys()].every((key) => observed.has(key));
}

export type WorkshopTavernRuntimeEntity = Readonly<{
  packageId: string;
  version: string;
  entryId: string;
  kind: 'worldbook' | 'character';
  displayName: string;
  images: readonly ImageV2[];
}>;

export async function readWorkshopTavernRuntimeEntities(
  adapter: WorkshopTavernAdapter,
): Promise<readonly WorkshopTavernRuntimeEntity[]> {
  const scan = await adapter.scanOwnership();
  const ownership = inspectManagedWorldbook(scan);
  const managed = ownership.blocked ? null : ownership.managed;
  if (!managed) return Object.freeze([]);
  const [worldbook, regexes] = await Promise.all([
    adapter.readWorldbook(managed.name),
    adapter.readCharacterRegexes(),
  ]);
  const state: CapturedWorkshopTavernState = Object.freeze({
    ...scan,
    worldbooks: Object.freeze([worldbook]),
    regexes: Object.freeze([...regexes]),
    externalRegexes: Object.freeze([]),
    environment: unavailableTavernEnvironment(),
    coverage: Object.freeze({
      primaryWorldbook: false,
      managedWorldbooks: true,
      characterRegexes: true,
      globalRegexes: false,
      presetRegexes: false,
      runtime: false,
      extensions: false,
      regexExecution: false,
    }),
  });
  if (!validateExistingInventory(state, managed)) return Object.freeze([]);

  const { entries } = inventoryMaps(managed.ledger);
  const entities: WorkshopTavernRuntimeEntity[] = [];
  for (const entry of worldbook.entries) {
    if (!entry.enabled || isControlEntry(entry)) continue;
    const identity = managedIdentityForWorldbookEntry(entry, managed.ledger);
    if (!identity) continue;
    const inventory = entries.get(entryKey(identity.packageId, identity.entryId));
    if (
      inventory === undefined
      || inventory.kind === 'regex'
      || inventory.kind !== identity.kind
      || inventory.displayName === null
      || inventory.images === null
    ) {
      throw new TypeError('Workshop entity image inventory is unavailable');
    }
    entities.push(Object.freeze({
      packageId: identity.packageId,
      version: identity.version,
      entryId: identity.entryId,
      kind: inventory.kind,
      displayName: inventory.displayName,
      images: Object.freeze([...inventory.images]),
    }));
  }
  return Object.freeze(entities.sort((left, right) => (
    left.packageId < right.packageId ? -1
      : left.packageId > right.packageId ? 1
        : left.version < right.version ? -1
          : left.version > right.version ? 1
            : left.entryId < right.entryId ? -1
              : left.entryId > right.entryId ? 1
                : 0
  )));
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
  snapshotId: string,
  sources: Map<string, Source>,
  createOpaqueId: () => string,
  diagnostics: WorkshopTavernSnapshotV1['diagnostics'],
): WorkshopTavernSnapshotV1 {
  const worldbookEntries: WorkshopTavernSnapshotV1['worldbookEntries'][number][] = [];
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

  if (managed) {
    const worldbook = findWorldbook(state, managed.name);
    if (worldbook) {
      for (const entry of worldbook.entries) {
        if (isControlEntry(entry)) continue;
        const identity = managedIdentityForWorldbookEntry(entry, managed.ledger);
        if (!identity) continue;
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
    const managedIdentity = managed
      ? managedIdentityForRegex(regex, managed.ledger)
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

function planEntryIdentities(
  plan: WorkshopTavernResolvedTargetApplyPlanV2,
): ReadonlyMap<string, PlanEntryIdentity> {
  const identities = new Map<string, PlanEntryIdentity>();
  for (const pkg of plan.packages) {
    for (const entry of pkg.entries) {
      const key = entryKey(pkg.release.packageId, entry.entryId);
      if (identities.has(key)) throw new TypeError('Plan entry inventory is duplicated');
      identities.set(key, {
        packageId: pkg.release.packageId,
        version: pkg.release.version,
        artifactSha256: pkg.release.artifact.sha256,
        entryId: entry.entryId,
        kind: entry.kind,
      });
    }
  }
  return identities;
}

function assertPlanClosure(
  prepared: CaptureRecord,
  plan: WorkshopTavernApplyPlanV2,
): void {
  if (plan.snapshotId !== prepared.snapshot.snapshotId || prepared.blocked) {
    throw new TypeError('Plan is stale or local ownership is ambiguous');
  }
  if (plan.kind === 'package-removal') {
    const managed = prepared.managedWorldbook;
    if (!managed || !validateExistingInventory(prepared.state, managed)) {
      throw new TypeError('Installed package inventory is unavailable');
    }
    const installedPackageIds = new Set(
      managed.ledger.packages.map(({ packageId }) => packageId),
    );
    if (
      plan.removePackageIds.length === 0
      || plan.removePackageIds.some((packageId) => (
        !installedPackageIds.has(packageId)
      ))
    ) {
      throw new TypeError('Removal plan is not bound to the captured ledger');
    }
    return;
  }
  const packageIds = new Set<string>();
  for (const pkg of plan.packages) {
    if (packageIds.has(pkg.release.packageId)) {
      throw new TypeError('Plan package inventory is duplicated');
    }
    packageIds.add(pkg.release.packageId);
  }
  planEntryIdentities(plan);

  const switched = new Set<string>();
  const switchedTargets = new Set<string>();
  for (const item of plan.primarySwitches) {
    const source = prepared.sources.get(item.sourceId);
    if (!source || source.kind !== 'worldbook' || source.source !== 'primary') {
      throw new TypeError('Primary switch references an invalid snapshot source');
    }
    if (switched.has(item.sourceId)) {
      throw new TypeError('Primary switch is duplicated');
    }
    switched.add(item.sourceId);
    const targetKey = `${source.worldbookName}\u0000${source.uid}`;
    if (switchedTargets.has(targetKey)) {
      throw new TypeError('Primary switch target is ambiguous');
    }
    switchedTargets.add(targetKey);
  }

  const installedPackageRegexIds = new Set(
    prepared.managedWorldbook?.ledger.packages.flatMap((pkg) => (
      pkg.entries.flatMap((entry) => (
        entry.kind === 'regex' && entry.regexId !== undefined
          ? [entry.regexId]
          : []
      ))
    )) ?? [],
  );
  for (const change of plan.builtinRegexChanges) {
      const source = prepared.sources.get(change.sourceId);
      const idMatches = prepared.state.regexes.filter(
        (regex) => regex.id === change.sourceIdentity.id,
      );
      const nameMatches = prepared.state.regexes.filter(
        (regex) => regex.scriptName === change.sourceIdentity.scriptName,
      );
      const match = idMatches[0];
      if (
        !source
        || source.kind !== 'regex'
        || source.regexId !== change.sourceIdentity.id
        || idMatches.length !== 1
        || nameMatches.length !== 1
        || match.scriptName !== change.sourceIdentity.scriptName
        || match.enabled !== change.initial.enabled
        || !sameJson(regexObservableContent(match), change.initial.content)
        || installedPackageRegexIds.has(change.sourceIdentity.id)
      ) {
        throw new TypeError(
          'Built-in Regex change does not match the captured source',
        );
      }
  }
}

function exactInstalledRelease(
  installed: WorkshopTavernInstallationLedger['packages'][number] | undefined,
  release: WorkshopDymodVerifiedRegistryRelease,
): boolean {
  return installed !== undefined
    && installed.packageId === release.packageId
    && installed.version === release.version
    && installed.artifactSha256 === release.artifact.sha256
    && installed.releaseDocumentSha256 === release.releaseDocumentSha256;
}

function exactEntryInventory(
  installed: WorkshopTavernInstallationLedger['packages'][number],
  entries: WorkshopTavernResolvedTargetApplyPlanV2[
    'packages'
  ][number]['entries'],
): boolean {
  return installed.entries.length === entries.length
    && installed.entries.every((entry, index) => {
      const desired = entries[index];
      return desired !== undefined
        && entry.entryId === desired.entryId
        && entry.kind === desired.kind;
    });
}

function currentWorldbookEntry(
  capture: CaptureRecord,
  packageId: string,
  entryId: string,
): WorkshopTavernHostWorldbookEntryV1 | null {
  const managed = capture.managedWorldbook;
  if (!managed) return null;
  const worldbook = findWorldbook(capture.state, managed.name);
  const matches = worldbook?.entries.filter((entry) => {
    if (isControlEntry(entry)) return false;
    const identity = managedIdentityForWorldbookEntry(entry, managed.ledger);
    return identity?.packageId === packageId && identity.entryId === entryId;
  }) ?? [];
  if (matches.length > 1) {
    targetMaterializationFailure(
      'worldbook',
      'Managed Worldbook target identity is ambiguous',
    );
  }
  return matches[0] ?? null;
}

function currentRegexEntry(
  capture: CaptureRecord,
  packageId: string,
  entryId: string,
): WorkshopTavernObservedRegexV1 | null {
  const managed = capture.managedWorldbook;
  if (!managed) return null;
  const matches = capture.state.regexes.filter((regex) => {
    const identity = managedIdentityForRegex(regex, managed.ledger);
    return identity?.packageId === packageId && identity.entryId === entryId;
  });
  if (matches.length > 1) {
    targetMaterializationFailure(
      'regexes',
      'Managed Regex target identity is ambiguous',
    );
  }
  return matches[0] ?? null;
}

function verifiedMaterialEntriesMatch(
  material: WorkshopDymodVerifiedReleaseMaterial,
  entries: readonly Readonly<{
    entryId: string;
    kind: 'worldbook' | 'character' | 'regex';
  }>[],
): boolean {
  return material.entries.length === entries.length
    && material.entries.every((entry, index) => {
      const desired = entries[index];
      return desired !== undefined
        && entry.entryId === desired.entryId
        && entry.kind === desired.kind;
    });
}

function exactReusableEntityMetadata(
  entry: WorkshopTavernInstallationLedger['packages'][number]['entries'][number],
): entry is Extract<typeof entry, { kind: 'worldbook' | 'character' }>
    & Readonly<{ displayName: string; images: readonly ImageV2[] }> {
  return entry.kind !== 'regex'
    && entry.displayName !== null
    && entry.images !== null;
}

function resolvedApplyHashPayload(
  plan: WorkshopTavernApplyPlanV2,
  resolved: ResolvedApplyTarget,
) {
  return {
    plan,
    target: {
      managedName: resolved.managedName,
      packages: resolved.packages,
      worldbookEntries: resolved.worldbookEntries,
      regexes: resolved.regexes.map(({ expected: _expected, ...target }) => target),
      unmanagedRegexRemovals: resolved.unmanagedRegexRemovals,
    },
  };
}

async function resolvedApplyHash(
  plan: WorkshopTavernApplyPlanV2,
  resolved: ResolvedApplyTarget,
): Promise<string> {
  return domainHash(
    RESOLVED_APPLY_HASH_DOMAIN,
    resolvedApplyHashPayload(plan, resolved),
  );
}

type MaterializeApplyTargetOptions = Readonly<{
  createRegexId: () => string;
  regexIdHints?: ReadonlyMap<string, string>;
}>;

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
    'Managed Regex identity allocation is exhausted',
  );
}

function matchesSignedMarkerRegex(
  candidate: WorkshopTavernObservedRegexV1,
  marker: string,
  signed: Extract<WorkshopDymodVerifiedReleaseEntry, { kind: 'regex' }>,
): boolean {
  return sameJson(
    candidate,
    workshopTavernObservedRegexSchemaV1.parse({
      ...projectWorkshopDymodRegexToTavernV1(
        signed.content,
        marker,
        candidate.id,
        candidate.enabled,
      ),
      substituteRegex: signed.content.substituteRegex,
    }),
  );
}

function materializeResolvedTarget(
  capture: CaptureRecord,
  plan: WorkshopTavernResolvedTargetApplyPlanV2,
  verification: WorkshopDymodVerifiedTransport,
  options: MaterializeApplyTargetOptions,
): ResolvedApplyTarget {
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

  const verifiedReleases = new Map<
    string,
    WorkshopDymodVerifiedRegistryRelease
  >();
  for (const release of verification.registry.releases) {
    const key = releaseKey(release.packageId, release.version);
    if (verifiedReleases.has(key)) {
      throw new TypeError('Verified Registry release is duplicated');
    }
    verifiedReleases.set(key, release);
  }

  const materials = new Map<string, WorkshopDymodVerifiedReleaseMaterial>();
  for (const material of verification.materials) {
    const key = releaseKey(material.release.packageId, material.release.version);
    if (materials.has(key)) {
      throw new TypeError('Verified release material is duplicated');
    }
    materials.set(key, material);
  }

  const existingWorldbook = capture.managedWorldbook
    ? findWorldbook(capture.state, capture.managedWorldbook.name)
    : undefined;
  const usedUids = new Set(existingWorldbook?.entries.map(({ uid }) => uid) ?? []);
  const worldbookEntries: ResolvedWorldbookEntry[] = [];
  const regexes: ResolvedRegexEntry[] = [];
  const unmanagedRegexRemovals: WorkshopTavernObservedRegexV1[] = [];
  const packages: ResolvedApplyTarget['packages'][number][] = [];
  const occupiedRegexIds = new Set(
    capture.state.regexes.map(({ id }) => id),
  );

  for (const pkg of plan.packages) {
    const releaseKeyValue = releaseKey(
      pkg.release.packageId,
      pkg.release.version,
    );
    const verifiedRelease = verifiedReleases.get(releaseKeyValue);
    if (!verifiedRelease) {
      throw new TypeError('Verified Registry release is unavailable');
    }
    const material = materials.get(releaseKeyValue);
    const installed = currentPackages.get(verifiedRelease.packageId);
    const hasPreserveIntent = pkg.entries.some(
      (entry) => entry.body.mode === 'preserve-current',
    );
    if (hasPreserveIntent && (
      !exactInstalledRelease(installed, verifiedRelease)
      || !installed
      || !exactEntryInventory(installed, pkg.entries)
    )) {
      throw new TypeError('Preserve intent does not match the installed release');
    }
    if (!material && pkg.entries.some(
      (entry) => entry.body.mode === 'restore-signed',
    )) {
      throw new TypeError('Signed restore is missing verified release material');
    }
    if (material && (
      !sameJson(material.release, verifiedRelease)
      || material.package.id !== verifiedRelease.packageId
      || material.package.version !== verifiedRelease.version
      || !verifiedMaterialEntriesMatch(material, pkg.entries)
    )) {
      throw new TypeError('Verified release material does not match the plan');
    }
    if (!material && (!installed || !exactEntryInventory(installed, pkg.entries))) {
      throw new TypeError('Reusable signed release metadata is unavailable');
    }

    const installedEntries = new Map(installed?.entries.map((entry) => [
      entry.entryId,
      entry,
    ]) ?? []);
    const materialEntries = new Map(material?.entries.map((entry) => [
      entry.entryId,
      entry,
    ]) ?? []);
    const resolvedInventory: ResolvedApplyTarget[
      'packages'
    ][number]['entries'][number][] = [];

    for (const entry of pkg.entries) {
      const identity: PlanEntryIdentity = {
        packageId: verifiedRelease.packageId,
        version: verifiedRelease.version,
        artifactSha256: verifiedRelease.artifact.sha256,
        entryId: entry.entryId,
        kind: entry.kind,
      };
      const currentInventory = installedEntries.get(entry.entryId);
      const signed = materialEntries.get(entry.entryId);
      const marker = material
        ? formatWorkshopManagedEntryMarker({
            title: material.package.displayName,
            packageType: material.package.type,
            packageId: verifiedRelease.packageId,
            version: verifiedRelease.version,
            artifactSha256Prefix: verifiedRelease.artifact.sha256.slice(0, 16),
            entryId: entry.entryId,
          })
        : null;

      if (entry.kind === 'regex') {
        const current = currentRegexEntry(
          capture,
          verifiedRelease.packageId,
          entry.entryId,
        );
        if (entry.body.mode === 'preserve-current' && !current) {
          targetMaterializationFailure(
            'regexes',
            'Managed Regex body is unavailable for preservation',
          );
        }
        if (signed && signed.kind !== 'regex') {
          throw new TypeError('Verified Regex material has the wrong kind');
        }
        if (!signed && currentInventory?.kind !== 'regex') {
          targetMaterializationFailure(
            'regexes',
            'Reusable Regex identity is unavailable',
          );
        }
        const markerMatches = marker === null || current !== null
          ? []
          : capture.state.regexes.filter(
              ({ scriptName }) => scriptName === marker,
            );
        if (markerMatches.length > 1) {
          targetMaterializationFailure(
            'regexes',
            'Managed Regex marker identity is ambiguous',
          );
        }
        const markerCandidate = markerMatches[0] ?? null;
        const adoptable = markerCandidate !== null && signed?.kind === 'regex'
          && matchesSignedMarkerRegex(markerCandidate, marker!, signed)
          ? markerCandidate
          : null;
        const hintedRegexId = options.regexIdHints?.get(entryKey(
          verifiedRelease.packageId,
          entry.entryId,
        ));
        const preferredRegexId = hintedRegexId
          ?? (signed?.kind === 'regex' ? signed.content.id : null);
        const regexId = current?.id ?? adoptable?.id
          ?? (preferredRegexId === null
            ? targetMaterializationFailure(
                'regexes',
                'Managed Regex identity is unavailable',
              )
            : allocateManagedRegexId(
                preferredRegexId,
                occupiedRegexIds,
                options.createRegexId,
              ));
        const target = entry.body.mode === 'preserve-current'
          ? workshopTavernObservedRegexSchemaV1.parse({
              ...current!,
              ...(marker === null ? {} : { scriptName: marker }),
              enabled: entry.enabled,
            })
          : signed?.kind === 'regex'
            ? workshopTavernObservedRegexSchemaV1.parse({
                ...projectWorkshopDymodRegexToTavernV1(
                  signed.content,
                  marker!,
                  regexId,
                  entry.enabled,
                ),
                substituteRegex: signed.content.substituteRegex,
              })
            : (() => {
                return targetMaterializationFailure(
                  'regexes',
                  'Signed Regex body is unavailable',
                );
              })();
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
          expected: current ?? adoptable,
          regex: target,
          mutation,
        });
        resolvedInventory.push({
          entryId: entry.entryId,
          kind: 'regex',
          regexId,
        });
        continue;
      }

      const current = currentWorldbookEntry(
        capture,
        verifiedRelease.packageId,
        entry.entryId,
      );
      if (entry.body.mode === 'preserve-current' && !current) {
        targetMaterializationFailure(
          'worldbook',
          'Managed Worldbook body is unavailable for preservation',
        );
      }
      if (signed && signed.kind !== entry.kind) {
        throw new TypeError('Verified Worldbook material has the wrong kind');
      }
      const signedEntity = signed;
      const reusableMetadata = currentInventory
        && exactReusableEntityMetadata(currentInventory)
        ? currentInventory
        : null;
      if (!signed && !reusableMetadata) {
        throw new TypeError('Reusable entity metadata is unavailable');
      }
      const displayName = signedEntity
        ? signedEntity.content.displayName
        : reusableMetadata!.displayName;
      const images = signedEntity
        ? signedEntity.content.images.map((image) => ({
            ...image,
            tags: [...image.tags],
          }))
        : reusableMetadata!.images.map((image) => ({
            ...image,
            tags: [...image.tags],
          }));
      const uid = current?.uid ?? nextFreeUid(usedUids);
      const target = entry.body.mode === 'preserve-current'
        ? {
            ...current!,
            ...(marker === null ? {} : { name: marker }),
            uid,
            enabled: entry.enabled,
          }
        : signedEntity
          ? {
              ...projectWorkshopDymodWorldbookToTavernV1(
                signedEntity.content.worldbook,
                marker!,
                entry.enabled,
              ),
              uid,
            }
          : (() => {
              return targetMaterializationFailure(
                'worldbook',
                'Signed Worldbook body is unavailable',
              );
            })();
      worldbookEntries.push({ identity, entry: target });
      resolvedInventory.push({
        entryId: entry.entryId,
        kind: entry.kind,
        displayName,
        images,
      });
    }
    packages.push({
      packageId: verifiedRelease.packageId,
      version: verifiedRelease.version,
      artifactSha256: verifiedRelease.artifact.sha256,
      releaseDocumentSha256: verifiedRelease.releaseDocumentSha256,
      entries: resolvedInventory,
    });
    verifiedReleases.delete(releaseKeyValue);
    materials.delete(releaseKeyValue);
  }

  const previousManagedRegexIds = managedRegexIds(capture);
  const removalRegexIds = new Set<string>();
  for (const pkg of plan.unmanagedRegexRemovals) {
    const releaseKeyValue = releaseKey(
      pkg.release.packageId,
      pkg.release.version,
    );
    const verifiedRelease = verifiedReleases.get(releaseKeyValue);
    const material = materials.get(releaseKeyValue);
    if (
      !verifiedRelease
      || !material
      || currentPackages.has(pkg.release.packageId)
      || !sameJson(material.release, verifiedRelease)
      || material.package.id !== verifiedRelease.packageId
      || material.package.version !== verifiedRelease.version
      || !verifiedMaterialEntriesMatch(material, pkg.entries)
    ) {
      targetMaterializationFailure(
        'regexes',
        'Unmanaged Regex removal is not backed by signed material',
      );
    }
    const materialEntries = new Map(material.entries.map((entry) => (
      [entry.entryId, entry] as const
    )));
    for (const entry of pkg.entries) {
      const signed = materialEntries.get(entry.entryId);
      if (signed?.kind !== 'regex') {
        targetMaterializationFailure(
          'regexes',
          'Unmanaged Regex removal has the wrong signed kind',
        );
      }
      const marker = formatWorkshopManagedEntryMarker({
        title: material.package.displayName,
        packageType: material.package.type,
        packageId: verifiedRelease.packageId,
        version: verifiedRelease.version,
        artifactSha256Prefix: verifiedRelease.artifact.sha256.slice(0, 16),
        entryId: entry.entryId,
      });
      const matches = capture.state.regexes.filter(
        ({ scriptName }) => scriptName === marker,
      );
      const candidate = matches[0];
      if (
        matches.length !== 1
        || candidate === undefined
        || previousManagedRegexIds.has(candidate.id)
        || removalRegexIds.has(candidate.id)
        || !matchesSignedMarkerRegex(candidate, marker, signed)
      ) {
        targetMaterializationFailure(
          'regexes',
          'Unmanaged Regex removal target is not exact',
        );
      }
      removalRegexIds.add(candidate.id);
      unmanagedRegexRemovals.push(candidate);
    }
    verifiedReleases.delete(releaseKeyValue);
    materials.delete(releaseKeyValue);
  }

  if (verifiedReleases.size !== 0) {
    throw new TypeError('Verified Registry release is not selected by the plan');
  }
  if (materials.size !== 0) {
    throw new TypeError('Verified release material is not selected by the plan');
  }

  const desiredRegexIds = new Set<string>();
  const desiredRegexNames = new Set<string>();
  for (const target of regexes) {
    if (
      desiredRegexIds.has(target.regex.id)
      || desiredRegexNames.has(target.regex.scriptName)
    ) {
      targetMaterializationFailure(
        'regexes',
        'Managed Regex target identity is duplicated',
      );
    }
    desiredRegexIds.add(target.regex.id);
    desiredRegexNames.add(target.regex.scriptName);
    const collisions = capture.state.regexes.filter((candidate) => (
      candidate.id === target.regex.id
      || candidate.scriptName === target.regex.scriptName
    ));
    if (
      collisions.length !== (target.expected === null ? 0 : 1)
      || (
        target.expected !== null
        && !sameJson(collisions[0], target.expected)
      )
    ) {
      targetMaterializationFailure(
        'regexes',
        'Managed Regex target collides with local content',
      );
    }
  }

  const claimedRegexIds = new Set([
    ...previousManagedRegexIds,
    ...regexes.flatMap(({ expected }) => expected === null ? [] : [expected.id]),
    ...unmanagedRegexRemovals.map(({ id }) => id),
  ]);
  if (capture.state.regexes.some((regex) => (
    parseWorkshopManagedEntryMarker(regex.scriptName) !== null
    && !claimedRegexIds.has(regex.id)
  ))) {
    targetMaterializationFailure(
      'regexes',
      'Unmanaged Regex marker is not covered by the apply target',
    );
  }

  return Object.freeze({
    managedName: capture.managedWorldbook?.name
      ?? workshopTavernWorldbookName(capture.installationId),
    packages,
    worldbookEntries: Object.freeze(worldbookEntries),
    regexes: Object.freeze(regexes),
    unmanagedRegexRemovals: Object.freeze(unmanagedRegexRemovals),
  });
}

function materializePackageRemovalTarget(
  capture: CaptureRecord,
  plan: WorkshopTavernPackageRemovalApplyPlanV2,
  verification: WorkshopDymodVerifiedTransport,
): ResolvedApplyTarget {
  const managed = capture.managedWorldbook;
  if (!managed || !validateExistingInventory(capture.state, managed)) {
    targetMaterializationFailure(
      'worldbook',
      'Removal target is not backed by the captured ledger',
    );
  }
  if (
    verification.registry.releases.length !== 0
    || verification.materials.length !== 0
  ) {
    targetMaterializationFailure(
      'plan',
      'Removal target carries unexpected verified material',
    );
  }
  const removals = new Set(plan.removePackageIds);
  const installedPackageIds = new Set(
    managed.ledger.packages.map(({ packageId }) => packageId),
  );
  if (
    removals.size !== plan.removePackageIds.length
    || [...removals].some((packageId) => !installedPackageIds.has(packageId))
  ) {
    throw new TypeError('Removal target package inventory is invalid');
  }

  const packages = managed.ledger.packages.filter(
    ({ packageId }) => !removals.has(packageId),
  );
  const retainedEntryKeys = new Set(packages.flatMap((pkg) => (
    pkg.entries.map((entry) => entryKey(pkg.packageId, entry.entryId))
  )));
  const observedEntryKeys = new Set<string>();
  const worldbookEntries: ResolvedWorldbookEntry[] = [];
  const regexes: ResolvedRegexEntry[] = [];
  const worldbook = findWorldbook(capture.state, managed.name);
  if (worldbook === undefined) {
    targetMaterializationFailure('worldbook', 'Managed Worldbook is unavailable');
  }
  for (const entry of worldbook.entries) {
    if (isControlEntry(entry)) continue;
    const identity = managedIdentityForWorldbookEntry(entry, managed.ledger);
    if (identity === null) {
      targetMaterializationFailure(
        'worldbook',
        'Managed Worldbook inventory is invalid',
      );
    }
    const key = entryKey(identity.packageId, identity.entryId);
    if (!retainedEntryKeys.has(key)) continue;
    if (observedEntryKeys.has(key)) {
      throw new TypeError('Retained managed entry is duplicated');
    }
    observedEntryKeys.add(key);
    worldbookEntries.push({ identity, entry });
  }
  for (const regex of capture.state.regexes) {
    const identity = managedIdentityForRegex(regex, managed.ledger);
    if (identity === null) continue;
    const key = entryKey(identity.packageId, identity.entryId);
    if (!retainedEntryKeys.has(key)) continue;
    if (observedEntryKeys.has(key)) {
      throw new TypeError('Retained managed entry is duplicated');
    }
    observedEntryKeys.add(key);
    regexes.push({
      identity: { ...identity, kind: 'regex' },
      expected: regex,
      regex,
      mutation: 'none',
    });
  }
  if (observedEntryKeys.size !== retainedEntryKeys.size) {
    throw new TypeError('Retained managed inventory is incomplete');
  }

  return Object.freeze({
    managedName: managed.name,
    packages,
    worldbookEntries: Object.freeze(worldbookEntries),
    regexes: Object.freeze(regexes),
    unmanagedRegexRemovals: Object.freeze([]),
  });
}

function materializeApplyTarget(
  capture: CaptureRecord,
  plan: WorkshopTavernApplyPlanV2,
  verification: WorkshopDymodVerifiedTransport,
  options: MaterializeApplyTargetOptions,
): ResolvedApplyTarget {
  return plan.kind === 'resolved-target'
    ? materializeResolvedTarget(capture, plan, verification, options)
    : materializePackageRemovalTarget(capture, plan, verification);
}

function resolvedRegexIdHints(
  resolved: ResolvedApplyTarget,
): ReadonlyMap<string, string> {
  return new Map(resolved.regexes.map(({ identity, regex }) => [
    entryKey(identity.packageId, identity.entryId),
    regex.id,
  ]));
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
    'Managed Worldbook has no available entry UID',
  );
}

function buildLedger(
  prepared: PreparedRecord,
  resolved: ResolvedApplyTarget = prepared.resolved,
): WorkshopTavernInstallationLedger {
  const registry = prepared.plan.kind === 'resolved-target'
    ? prepared.verification.registry.identity
    : prepared.capture.managedWorldbook?.ledger.registry;
  if (registry === undefined) {
    throw new TypeError('Removal ledger provenance is unavailable');
  }
  return {
    kind: 'installation-ledger',
    installationId: prepared.capture.installationId,
    revision: prepared.capture.expectedRevision + 1,
    registry,
    planHash: prepared.planHash,
    packages: resolved.packages,
  };
}

function buildComponentSelection(
  prepared: PreparedRecord,
): WorkshopTavernComponentSelection | null {
  if (prepared.plan.kind === 'package-removal') {
    const captured = prepared.capture.managedWorldbook?.componentSelection;
    return captured === null || captured === undefined
      ? null
      : {
          ...captured,
          revision: prepared.capture.expectedRevision + 1,
          planHash: prepared.planHash,
        };
  }
  return {
    kind: 'component-selection',
    installationId: prepared.capture.installationId,
    revision: prepared.capture.expectedRevision + 1,
    planHash: prepared.planHash,
    ...prepared.plan.componentSelection,
  };
}

function buildManagedWorldbook(
  prepared: PreparedRecord,
  resolved: ResolvedApplyTarget = prepared.resolved,
): readonly WorkshopTavernHostWorldbookEntryV1[] {
  const existing = prepared.capture.managedWorldbook;
  const entries = resolved.worldbookEntries.map(({ entry }) => entry);
  const used = new Set(entries.map(({ uid }) => uid));
  for (const entry of findWorldbook(
    prepared.capture.state,
    resolved.managedName,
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
        buildLedger(prepared, resolved),
      )
    : createWorkshopTavernControlEntry(
        'ledger',
        ledgerUid,
        buildLedger(prepared, resolved),
        componentSelection,
      );
  return Object.freeze([
    ...entries,
    createWorkshopTavernControlEntry('binding', bindingUid, binding),
    ledgerEntry,
  ]);
}

function managedRegexIds(
  capture: CaptureRecord,
): ReadonlySet<string> {
  return new Set(
    capture.managedWorldbook?.ledger.packages.flatMap(
      (pkg) => pkg.entries
        .filter((entry) => entry.kind === 'regex')
        .map((entry) => entry.regexId!),
    ) ?? [],
  );
}

function requireUniqueRegexById(
  regexes: readonly WorkshopTavernObservedRegexV1[],
  id: string,
): WorkshopTavernObservedRegexV1 {
  const matches = regexes.filter((regex) => regex.id === id);
  if (matches.length !== 1) {
    throw new TypeError('Regex target identity is ambiguous');
  }
  return matches[0]!;
}

function requireUniqueRegexLocator(
  regexes: readonly WorkshopTavernObservedRegexV1[],
  locator: Readonly<{ id: string; scriptName: string }>,
): WorkshopTavernObservedRegexV1 {
  const matches = regexes.filter((regex) => (
    regex.id === locator.id || regex.scriptName === locator.scriptName
  ));
  if (
    matches.length !== 1
    || matches[0]!.id !== locator.id
    || matches[0]!.scriptName !== locator.scriptName
  ) {
    throw new TypeError('Regex target locator is ambiguous');
  }
  return matches[0]!;
}

function buildRegexMutation(
  prepared: PreparedRecord,
  resolved: ResolvedApplyTarget = prepared.resolved,
  capture: CaptureRecord = prepared.capture,
): WorkshopTavernCharacterRegexMutation {
  const previousManagedIds = managedRegexIds(capture);
  const desiredManagedIds = new Set(
    resolved.regexes.map(({ regex }) => regex.id),
  );
  const removals = [
    ...[...previousManagedIds]
      .filter((id) => !desiredManagedIds.has(id))
      .map((id) => requireUniqueRegexById(capture.state.regexes, id)),
    ...resolved.unmanagedRegexRemovals,
  ];
  if (new Set(removals.map(({ id }) => id)).size !== removals.length) {
    throw new TypeError('Regex removal target is duplicated');
  }
  const updates: WorkshopTavernCharacterRegexMutation['updates'][number][] = [];
  const builtinRegexChanges = prepared.plan.kind === 'resolved-target'
    ? prepared.plan.builtinRegexChanges
    : [];
  for (const change of builtinRegexChanges) {
    const expected = requireUniqueRegexLocator(
      capture.state.regexes,
      change.sourceIdentity,
    );
    if (change.implementation === null) {
      updates.push({
        kind: 'enabled',
        expected,
        enabled: change.target.enabled,
      });
      continue;
    }
    updates.push({
      kind: 'content',
      expected,
      preserveUnknownFields: true,
      regex: workshopTavernObservedRegexSchemaV1.parse({
        id: change.sourceIdentity.id,
        scriptName: change.sourceIdentity.scriptName,
        enabled: change.target.enabled,
        ...change.target.content,
      }),
    });
  }
  for (const target of resolved.regexes) {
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
    managedOrderIds: Object.freeze(resolved.regexes.map(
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
  return !sameJson(currentOrder, mutation.managedOrderIds);
}

function exactRegexByIdentity(
  regexes: readonly WorkshopTavernObservedRegexV1[],
  identity: Readonly<{ id: string; scriptName: string }>,
): WorkshopTavernObservedRegexV1 | null {
  const matches = regexes.filter((regex) => (
    regex.id === identity.id || regex.scriptName === identity.scriptName
  ));
  return matches.length === 1
    && matches[0]!.id === identity.id
    && matches[0]!.scriptName === identity.scriptName
    ? matches[0]!
    : null;
}

function preflightMatches(
  prepared: PreparedRecord,
  preflight: CaptureRecord,
): boolean {
  if (
    preflight.blocked
    || preflight.installationId !== prepared.capture.installationId
    || !sameJson(
      preflight.managedWorldbook,
      prepared.capture.managedWorldbook,
    )
  ) return false;

  const managedName = prepared.capture.managedWorldbook?.name;
  if (managedName !== undefined && !sameJson(
    findWorldbook(preflight.state, managedName),
    findWorldbook(prepared.capture.state, managedName),
  )) return false;

  const previousManagedIds = managedRegexIds(prepared.capture);
  const capturedManagedRegexes = prepared.capture.state.regexes.filter(
    (regex) => previousManagedIds.has(regex.id),
  );
  const freshManagedRegexes = preflight.state.regexes.filter(
    (regex) => previousManagedIds.has(regex.id),
  );
  if (!sameJson(freshManagedRegexes, capturedManagedRegexes)) return false;

  for (const { regex, expected } of prepared.resolved.regexes) {
    if (expected !== null) {
      if (previousManagedIds.has(regex.id)) continue;
      const captured = exactRegexByIdentity(
        prepared.capture.state.regexes,
        expected,
      );
      const fresh = exactRegexByIdentity(preflight.state.regexes, expected);
      if (
        captured === null
        || fresh === null
        || !sameJson(captured, expected)
        || !sameJson(fresh, captured)
      ) return false;
      continue;
    }
    if (previousManagedIds.has(regex.id)) continue;
    if (
      prepared.capture.state.regexes.some((candidate) => (
        candidate.id === regex.id || candidate.scriptName === regex.scriptName
      ))
      || preflight.state.regexes.some((candidate) => (
        candidate.id === regex.id || candidate.scriptName === regex.scriptName
      ))
    ) return false;
  }

  const builtinRegexChanges = prepared.plan.kind === 'resolved-target'
    ? prepared.plan.builtinRegexChanges
    : [];
  for (const change of builtinRegexChanges) {
    const captured = exactRegexByIdentity(
      prepared.capture.state.regexes,
      change.sourceIdentity,
    );
    const fresh = exactRegexByIdentity(
      preflight.state.regexes,
      change.sourceIdentity,
    );
    if (
      captured === null
      || fresh === null
      || !sameJson(fresh, captured)
    ) return false;
  }

  const primarySwitches = prepared.plan.kind === 'resolved-target'
    ? prepared.plan.primarySwitches
    : [];
  for (const item of primarySwitches) {
    const source = prepared.capture.sources.get(item.sourceId);
    if (!source || source.kind !== 'worldbook') return false;
    const captured = findWorldbook(prepared.capture.state, source.worldbookName)
      ?.entries.filter((entry) => entry.uid === source.uid) ?? [];
    const fresh = findWorldbook(preflight.state, source.worldbookName)
      ?.entries.filter((entry) => entry.uid === source.uid) ?? [];
    if (
      captured.length !== 1
      || fresh.length !== 1
      || !sameJson(fresh[0], captured[0])
    ) return false;
  }
  return true;
}

function primaryWorldbookChanges(
  prepared: PreparedRecord,
  fresh: CaptureRecord,
): ReadonlyMap<string, readonly WorkshopTavernWorldbookEnabledChange[]> {
  const byWorldbook = new Map<
    string,
    Map<number, boolean>
  >();
  const targets = new Set<string>();
  const primarySwitches = prepared.plan.kind === 'resolved-target'
    ? prepared.plan.primarySwitches
    : [];
  for (const item of primarySwitches) {
    const source = prepared.capture.sources.get(item.sourceId);
    if (!source || source.kind !== 'worldbook') {
      throw new TypeError('Primary source disappeared');
    }
    const targetKey = `${source.worldbookName}\u0000${source.uid}`;
    if (targets.has(targetKey)) {
      throw new TypeError('Primary Worldbook target is ambiguous');
    }
    targets.add(targetKey);
    const switches = byWorldbook.get(source.worldbookName)
      ?? new Map<number, boolean>();
    switches.set(source.uid, item.enabled);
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

function finalInstallationIntegrityMismatch(
  prepared: PreparedRecord,
  finalCapture: CaptureRecord,
  finalManaged: ManagedWorldbook | null,
): WorkshopTavernFailureField | null {
  const desiredRegexIds = new Set(
    prepared.resolved.regexes.map(({ regex }) => regex.id),
  );
  const previousManagedRegexIds = managedRegexIds(prepared.capture);
  const removedRegexes = [
    ...prepared.capture.state.regexes.filter(({ id }) => (
      previousManagedRegexIds.has(id)
      && !desiredRegexIds.has(id)
    )),
    ...prepared.resolved.unmanagedRegexRemovals,
  ];
  if (removedRegexes.some((removed) => (
    finalCapture.state.regexes.some((candidate) => (
      candidate.id === removed.id
      || candidate.scriptName === removed.scriptName
    ))
  ))) {
    return 'regexes';
  }
  if (
    finalCapture.blocked
    || !finalManaged
    || finalManaged.ledger.revision !== prepared.capture.expectedRevision + 1
    || finalManaged.ledger.planHash !== prepared.planHash
    || !sameJson(
      finalManaged.componentSelection,
      buildComponentSelection(prepared),
    )
    || !validateExistingInventory(finalCapture.state, finalManaged)
  ) {
    return 'worldbook';
  }
  return null;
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
  #pendingSessionInvalidation: Extract<
    WorkshopTavernHostMessage,
    { type: 'session-invalidated' }
  >['reason'] | null = null;
  readonly #outcomes = new Map<string, ApplyOutcome>();

  constructor(options: WorkshopTavernControllerOptions) {
    this.#adapter = options.adapter;
    this.#artifactVerifier = options.artifactVerifier;
    this.#channelId = options.channelId;
    this.#sessionNonce = options.sessionNonce;
    this.#releaseId = options.releaseId;
    this.#generation = options.generation;
    this.#createOpaqueId = options.createOpaqueId ?? randomToken;
    this.#createInstallationId = options.createInstallationId ?? randomUuidV4;
    this.#createRegexId = options.createRegexId ?? randomUuidV4;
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

  async handle(input: unknown, emit: Emit): Promise<void> {
    const decoded = workshopTavernFrameMessageDataSchemaV1.safeParse(input);
    if (!decoded.success) return;
    const message = decoded.data;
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
    const scan = await this.#adapter.scanOwnership();
    if (
      this.#sessionCharacterId === null
      || scan.characterId !== this.#sessionCharacterId
    ) {
      throw new TypeError('Workshop Tavern session character changed');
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
        });
      }
    }
    const [worldbooks, characterRegexCapture, optionalCaptures] = await Promise.all([
      Promise.all([...projectedWorldbookNames].map(
        (name) => this.#adapter.readWorldbook(name),
      )),
      this.#adapter.captureCharacterRegexes(),
      Promise.allSettled([
        this.#adapter.readGlobalRegexes(),
        this.#adapter.readPresetRegexes(),
        this.#adapter.readEnvironment(),
      ] as const),
    ]);
    const [globalRegexCapture, presetRegexCapture, environmentCapture] =
      optionalCaptures;
    if (characterRegexCapture.target.avatar !== scan.characterId) {
      throw new TypeError('Workshop Tavern session character changed');
    }
    const regexes = characterRegexCapture.regexes;
    const globalRegexes = globalRegexCapture.status === 'fulfilled'
      ? globalRegexCapture.value
      : Object.freeze([]);
    const presetRegexes = presetRegexCapture.status === 'fulfilled'
      ? presetRegexCapture.value
      : Object.freeze([]);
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
    const externalRegexes = Object.freeze([
      ...globalRegexes.map((regex) => Object.freeze({
        scope: 'global' as const,
        regex,
      })),
      ...presetRegexes.map((regex) => Object.freeze({
        scope: 'preset' as const,
        regex,
      })),
    ]);
    const projectedEntryCount = worldbooks.reduce(
      (count, worldbook) => count + worldbook.entries.length,
      regexes.length + externalRegexes.length,
    );
    if (projectedEntryCount > WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries) {
      throw new WorkshopTavernAdapterError({
        stage: 'content-projection',
        field: 'snapshot',
      });
    }
    const state: CapturedWorkshopTavernState = Object.freeze({
      ...scan,
      worldbooks: Object.freeze(worldbooks),
      regexes: Object.freeze(regexes),
      externalRegexes,
      environment,
      coverage: Object.freeze({
        primaryWorldbook: true,
        managedWorldbooks: true,
        characterRegexes: true,
        globalRegexes: globalRegexCapture.status === 'fulfilled',
        presetRegexes: presetRegexCapture.status === 'fulfilled',
        runtime: environmentCoverage.runtime,
        extensions: environmentCoverage.extensions,
        regexExecution: environmentCoverage.regexExecution,
      }),
    });
    const diagnostics = [...ownership.diagnostics];
    let blocked = ownership.blocked;
    if (
      ownership.managed
      && !validateExistingInventory(state, ownership.managed)
    ) {
      diagnostics.push({ code: 'installation-drift' });
      blocked = true;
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
    const snapshot = createSnapshotProjection(
      state,
      ownership.managed,
      snapshotId,
      sources,
      this.#createOpaqueId,
      diagnostics,
    );
    return {
      state,
      characterRegexCapture,
      snapshot,
      characterId: state.characterId,
      installationId,
      expectedRevision,
      managedWorldbook: ownership.managed,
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
        snapshotBytes: encodeWorkshopTavernSnapshotBytesV1(capture.snapshot),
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
      reportWorkshopTavernFailure('snapshot capture', error);
      this.#emitFailure(
        emit,
        message.actionId,
        'host-incompatible',
        false,
        safeFailureDiagnostic(error, { stage: 'content-projection' }),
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
    let failureDiagnostic: WorkshopTavernFailureDiagnosticV1 = {
      stage: 'action-input',
      field: 'plan',
    };
    try {
      const capture = this.#capture;
      if (!capture) throw new TypeError('Snapshot is unavailable');
      const plan = workshopTavernApplyPlanSchemaV2.parse(message.plan);
      failureDiagnostic = {
        stage: 'action-input',
        field: 'registry-snapshot',
      };
      const registrySnapshot =
        workshopTavernRegistrySnapshotTransferSchemaV1.parse(
          message.registrySnapshot,
        );
      failureDiagnostic = { stage: 'action-input', field: 'artifacts' };
      const artifacts = message.artifacts.map((artifact) => (
        workshopTavernArtifactTransferSchemaV1.parse(artifact)
      ));
      failureDiagnostic = { stage: 'action-input', field: 'plan' };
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
        stage: 'apply-preflight',
        field: 'plan',
      };
      const resolved = materializeApplyTarget(
        capture,
        plan,
        verification,
        { createRegexId: this.#createRegexId },
      );
      const planHash = await resolvedApplyHash(plan, resolved);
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
      this.#prepared = {
        previewId,
        capture,
        plan,
        verification,
        resolved,
        planHash,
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
      reportWorkshopTavernFailure('apply preparation', error);
      this.#prepared = null;
      const diagnostic: WorkshopTavernFailureDiagnosticV1 =
        error instanceof WorkshopDymodVerificationError
          ? {
              stage: 'artifact-verification',
              field: error.stage,
            }
          : failureDiagnostic;
      this.#emitFailure(
        emit,
        message.actionId,
        'verification-failed',
        false,
        safeFailureDiagnostic(error, diagnostic),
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
      dismissible: true,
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
        if (!(error instanceof WorkshopTavernMutationConflictError)) {
          mutated = true;
        }
        throw error;
      }
    };
    let failureDiagnostic: WorkshopTavernFailureDiagnosticV1 = {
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
        || preflight.expectedRevision !== prepared.capture.expectedRevision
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
      const resolved = materializeApplyTarget(
        preflight,
        prepared.plan,
        prepared.verification,
        {
          createRegexId: this.#createRegexId,
          regexIdHints: resolvedRegexIdHints(prepared.resolved),
        },
      );
      if (await resolvedApplyHash(prepared.plan, resolved) !== prepared.planHash) {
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
        const diagnostic: WorkshopTavernFailureDiagnosticV1 = {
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
        dismissible: false,
      });
      if (!this.#isActionCurrent(actionEpoch)) {
        throw new TypeError('Controller session was invalidated');
      }

      const regexMutation = buildRegexMutation(prepared, resolved, preflight);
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

      const managedEntries = buildManagedWorldbook(prepared, resolved);
      const managedName = resolved.managedName;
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

      if (prepared.capture.managedWorldbook === null) {
        const additional = [
          ...preflight.state.bindings.additional.filter((name) => name !== managedName),
          managedName,
        ];
        const targetBindings = {
          ...preflight.state.bindings,
          additional,
        };
        failureDiagnostic = {
          stage: 'apply-write',
          field: 'worldbook-bindings',
        };
        await writeMutation(
          () => this.#adapter.rebindCurrentCharacter(
            prepared.capture.characterId,
            preflight.state.bindings,
            targetBindings,
          ),
        );
        if (this.#closed) throw new TypeError('Controller session was invalidated');
      }

      this.#emit(emit, {
        type: 'apply-state',
        actionId: message.actionId,
        state: 'verifying',
        dismissible: false,
      });
      failureDiagnostic = {
        stage: 'apply-final-verification',
        field: 'snapshot',
      };
      const finalCapture = await this.#captureCurrent(
        prepared.capture.installationId,
      );
      if (!this.#isActionCurrent(actionEpoch)) {
        throw new TypeError('Controller session was invalidated');
      }
      const finalManaged = finalCapture.managedWorldbook?.binding.installationId
        === prepared.capture.installationId
        ? finalCapture.managedWorldbook
        : null;
      const finalMismatch = finalInstallationIntegrityMismatch(
        prepared,
        finalCapture,
        finalManaged,
      );
      if (finalMismatch !== null) {
        failureDiagnostic = {
          stage: 'apply-final-verification',
          field: finalMismatch,
        };
        throw new TypeError('Final installation verification failed');
      }
      this.#capture = finalCapture;
      const outcome: ApplyOutcome = {
        kind: 'result',
        sourceSnapshotId: prepared.capture.snapshot.snapshotId,
        snapshotId: finalCapture.snapshot.snapshotId,
        snapshotBytes: encodeWorkshopTavernSnapshotBytesV1(finalCapture.snapshot),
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
      if (!conflict) {
        reportWorkshopTavernFailure('prepared apply', error);
      }
      const diagnostic = safeFailureDiagnostic(
        error,
        failureDiagnostic,
        false,
      );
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
    message: WorkshopTavernHostMessageBody,
  ): void {
    emit(workshopTavernHostMessageDataSchemaV1.parse({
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
    diagnostic?: WorkshopTavernFailureDiagnosticV1,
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
