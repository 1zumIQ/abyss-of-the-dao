import {
  WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
  WORKSHOP_TAVERN_PROTOCOL_LIMITS,
  encodeWorkshopTavernSnapshotBytesV1,
  projectWorkshopTavernRegexObservableV1,
  workshopTavernObservedRegexSchemaV1,
  workshopTavernApplyPlanSchemaV1,
  workshopTavernArtifactTransferSchemaV1,
  workshopTavernFrameMessageDataSchemaV1,
  workshopTavernHostMessageDataSchemaV1,
  type WorkshopTavernApplyPlanV1,
  type WorkshopTavernArtifactTransferV1,
  type WorkshopTavernFailureDiagnosticV1,
  type WorkshopTavernFrameMessage,
  type WorkshopTavernHostMessage,
  type WorkshopTavernObservedRegexV1,
  type WorkshopTavernSnapshotV1,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import type { ImageV2 } from '@daoyuan/catalog/images';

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

const PLAN_HASH_DOMAIN = 'daoyuan.workshop.tavern.plan.v1';

type Emit = (message: WorkshopTavernHostMessage) => void;
type WorkshopTavernHostMessageBody =
  WorkshopTavernHostMessage extends infer Message
    ? Message extends WorkshopTavernHostMessage
      ? Omit<Message, 'source' | 'channelId' | 'sessionNonce'>
      : never
    : never;

export type WorkshopTavernArtifactVerifier = Readonly<{
  verify(input: Readonly<{
    plan: WorkshopTavernApplyPlanV1;
    artifacts: readonly WorkshopTavernArtifactTransferV1[];
  }>): Promise<void>;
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
  plan: WorkshopTavernApplyPlanV1;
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

function isControlEntry(entry: WorkshopTavernHostWorldbookEntryV1): boolean {
  return entry.name === WORKSHOP_TAVERN_BINDING_ENTRY_NAME
    || entry.name === WORKSHOP_TAVERN_LEDGER_ENTRY_NAME;
}

function sameJson(left: unknown, right: unknown): boolean {
  return requireCanonicalJson(left) === requireCanonicalJson(right);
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

function markerMatchesIdentity(
  name: string,
  identity: PlanEntryIdentity,
): boolean {
  const marker = parseWorkshopManagedEntryMarker(name);
  return marker !== null
    && marker.packageId === identity.packageId
    && marker.version === identity.version
    && marker.artifactSha256Prefix === identity.artifactSha256.slice(0, 16)
    && marker.entryId === identity.entryId;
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
  const { entries, duplicate } = inventoryMaps(managed.ledger);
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
    const identity = managedIdentityForRegex(regex, managed.ledger);
    if (!identity) return false;
    const key = entryKey(identity.packageId, identity.entryId);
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
    environment: Object.freeze({ runtime: null, extensions: [] }),
    coverage: Object.freeze({
      primaryWorldbook: false,
      managedWorldbooks: true,
      characterRegexes: true,
      globalRegexes: false,
      presetRegexes: false,
      runtime: false,
      extensions: false,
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
  plan: WorkshopTavernApplyPlanV1,
): ReadonlyMap<string, PlanEntryIdentity & Readonly<{ regexId?: string }>> {
  const identities = new Map<
    string,
    PlanEntryIdentity & Readonly<{ regexId?: string }>
  >();
  for (const pkg of plan.packages) {
    for (const entry of pkg.entries) {
      const key = entryKey(pkg.release.packageId, entry.entryId);
      if (identities.has(key)) throw new TypeError('Plan entry inventory is duplicated');
      const identity = {
        packageId: pkg.release.packageId,
        version: pkg.release.version,
        artifactSha256: pkg.release.artifact.sha256,
        entryId: entry.entryId,
        kind: entry.kind,
      };
      identities.set(key, entry.kind === 'regex'
        ? { ...identity, regexId: entry.regexId }
        : identity);
    }
  }
  return identities;
}

function assertPlanClosure(
  prepared: CaptureRecord,
  plan: WorkshopTavernApplyPlanV1,
): void {
  if (plan.snapshotId !== prepared.snapshot.snapshotId || prepared.blocked) {
    throw new TypeError('Plan is stale or local ownership is ambiguous');
  }
  const identities = planEntryIdentities(plan);
  const observed = new Set<string>();

  for (const target of plan.worldbookEntries) {
    const key = entryKey(target.identity.packageId, target.identity.entryId);
    const inventory = identities.get(key);
    if (
      !inventory
      || inventory.kind === 'regex'
      || !sameJson(inventory, target.identity)
      || !markerMatchesIdentity(target.entry.name, target.identity)
      || observed.has(key)
    ) {
      throw new TypeError('Worldbook target does not match package inventory');
    }
    observed.add(key);
  }
  for (const target of plan.regexes) {
    const key = entryKey(target.identity.packageId, target.identity.entryId);
    const inventory = identities.get(key);
    if (
      !inventory
      || inventory.kind !== 'regex'
      || inventory.regexId !== target.regex.id
      || !sameJson(
        {
          packageId: inventory.packageId,
          version: inventory.version,
          artifactSha256: inventory.artifactSha256,
          entryId: inventory.entryId,
          kind: inventory.kind,
        },
        target.identity,
      )
      || !markerMatchesIdentity(target.regex.scriptName, target.identity)
      || observed.has(key)
    ) {
      throw new TypeError('Regex target does not match package inventory');
    }
    observed.add(key);
  }
  if (
    observed.size !== identities.size
    || [...identities.keys()].some((key) => !observed.has(key))
  ) {
    throw new TypeError('Plan content is not an exact package inventory');
  }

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

  const packageRegexIds = new Set(plan.regexes.map(({ regex }) => regex.id));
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
        || packageRegexIds.has(change.sourceIdentity.id)
        || installedPackageRegexIds.has(change.sourceIdentity.id)
      ) {
        throw new TypeError(
          'Built-in Regex change does not match the captured source',
        );
      }
  }
}

function sameRelease(
  left: WorkshopTavernArtifactTransferV1['release'],
  right: WorkshopTavernApplyPlanV1['packages'][number]['release'],
): boolean {
  return sameJson({
    packageId: left.packageId,
    version: left.version,
    artifact: left.artifact,
    releaseDocumentSha256: left.releaseDocumentSha256,
  }, right);
}

function assertArtifactSet(
  capture: CaptureRecord,
  plan: WorkshopTavernApplyPlanV1,
  artifacts: readonly WorkshopTavernArtifactTransferV1[],
): void {
  const existing = new Map(
    capture.managedWorldbook?.ledger.packages.map((pkg) => [
      releaseKey(pkg.packageId, pkg.version),
      pkg,
    ]) ?? [],
  );
  const transfers = new Map<string, WorkshopTavernArtifactTransferV1>();
  for (const artifact of artifacts) {
    const key = releaseKey(artifact.release.packageId, artifact.release.version);
    if (transfers.has(key)) throw new TypeError('Artifact transfer is duplicated');
    transfers.set(key, artifact);
  }
  for (const pkg of plan.packages) {
    const key = releaseKey(pkg.release.packageId, pkg.release.version);
    const installed = existing.get(key);
    const installedEntries = new Map(installed?.entries.map((entry) => [
      entry.entryId,
      entry,
    ]) ?? []);
    const entryInventoryReusable = pkg.entries.every((entry) => {
      const existing = installedEntries.get(entry.entryId);
      if (existing?.kind !== entry.kind) return false;
      if (entry.kind === 'regex') {
        return existing.kind === 'regex' && existing.regexId === entry.regexId;
      }
      return existing.kind !== 'regex'
        && existing.displayName === entry.displayName
        && sameJson(existing.images, entry.images);
    });
    const unchanged = installed !== undefined
      && installed.artifactSha256 === pkg.release.artifact.sha256
      && installed.releaseDocumentSha256 === pkg.release.releaseDocumentSha256
      && entryInventoryReusable;
    const transfer = transfers.get(key);
    if (!unchanged && (!transfer || !sameRelease(transfer.release, pkg.release))) {
      throw new TypeError('Changed release is missing verified artifact bytes');
    }
    if (transfer && !sameRelease(transfer.release, pkg.release)) {
      throw new TypeError('Artifact transfer identity mismatch');
    }
  }
  if (
    [...transfers.keys()].some(
      (key) => !plan.packages.some(
        ({ release }) => key === releaseKey(release.packageId, release.version),
      ),
    )
  ) {
    throw new TypeError('Artifact transfer is not selected by the plan');
  }
}

function nextFreeUid(used: Set<number>): number {
  for (let uid = 0; uid <= 1_000_000; uid += 1) {
    if (!used.has(uid)) {
      used.add(uid);
      return uid;
    }
  }
  throw new TypeError('Managed Worldbook has no available entry UID');
}

function buildLedger(
  prepared: PreparedRecord,
): WorkshopTavernInstallationLedger {
  return {
    kind: 'installation-ledger',
    installationId: prepared.capture.installationId,
    revision: prepared.capture.expectedRevision + 1,
    registry: prepared.plan.registry,
    planHash: prepared.planHash,
    packages: prepared.plan.packages.map((pkg) => ({
      packageId: pkg.release.packageId,
      version: pkg.release.version,
      artifactSha256: pkg.release.artifact.sha256,
      releaseDocumentSha256: pkg.release.releaseDocumentSha256,
      entries: pkg.entries.map((entry) => entry.kind === 'regex'
        ? {
            entryId: entry.entryId,
            kind: entry.kind,
            regexId: entry.regexId,
          }
        : {
            entryId: entry.entryId,
            kind: entry.kind,
            displayName: entry.displayName,
            images: entry.images,
          }),
    })),
  };
}

function buildComponentSelection(
  prepared: PreparedRecord,
): WorkshopTavernComponentSelection {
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
): readonly WorkshopTavernHostWorldbookEntryV1[] {
  const existing = prepared.capture.managedWorldbook;
  const existingWorldbook = existing
    ? findWorldbook(prepared.capture.state, existing.name)
    : undefined;
  const existingUid = new Map<string, number>();
  const used = new Set<number>();
  for (const entry of existingWorldbook?.entries ?? []) {
    used.add(entry.uid);
    const identity = existing
      ? managedIdentityForWorldbookEntry(entry, existing.ledger)
      : null;
    if (identity) {
      existingUid.set(entryKey(identity.packageId, identity.entryId), entry.uid);
    }
  }

  const entries = prepared.plan.worldbookEntries.map((target) => ({
    ...target.entry,
    uid: existingUid.get(
      entryKey(target.identity.packageId, target.identity.entryId),
    ) ?? nextFreeUid(used),
  }));
  const bindingUid = existing?.bindingEntry.uid ?? nextFreeUid(used);
  const ledgerUid = existing?.ledgerEntry.uid ?? nextFreeUid(used);
  const binding: WorkshopTavernCharacterBindingV1 = {
    kind: 'character-binding',
    installationId: prepared.capture.installationId,
    characterId: prepared.capture.characterId,
  };
  return Object.freeze([
    ...entries,
    createWorkshopTavernControlEntry('binding', bindingUid, binding),
    createWorkshopTavernControlEntry(
      'ledger',
      ledgerUid,
      buildLedger(prepared),
      buildComponentSelection(prepared),
    ),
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
): WorkshopTavernCharacterRegexMutation {
  const previousManagedIds = managedRegexIds(prepared.capture);
  const desiredManagedIds = new Set(
    prepared.plan.regexes.map(({ regex }) => regex.id),
  );
  const updates: WorkshopTavernCharacterRegexMutation['updates'][number][] = [];
  for (const change of prepared.plan.builtinRegexChanges) {
    const expected = requireUniqueRegexLocator(
      prepared.capture.state.regexes,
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
  for (const { regex } of prepared.plan.regexes) {
    const parsed = workshopTavernObservedRegexSchemaV1.parse(regex);
    updates.push({
      kind: 'content',
      expected: previousManagedIds.has(parsed.id)
        ? requireUniqueRegexById(prepared.capture.state.regexes, parsed.id)
        : null,
      preserveUnknownFields: false,
      regex: parsed,
    });
  }
  return Object.freeze({
    target: prepared.capture.characterRegexCapture.target,
    expectedRawRegexes: prepared.capture.characterRegexCapture.rawRegexes,
    removals: Object.freeze([...previousManagedIds]
      .filter((id) => !desiredManagedIds.has(id))
      .map((id) => ({
        expected: requireUniqueRegexById(prepared.capture.state.regexes, id),
      }))),
    updates: Object.freeze(updates),
    managedOrderIds: Object.freeze(prepared.plan.regexes.map(
      ({ regex }) => regex.id,
    )),
  });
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

  for (const { regex } of prepared.plan.regexes) {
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

  for (const change of prepared.plan.builtinRegexChanges) {
    const captured = prepared.capture.state.regexes.filter((regex) => (
      regex.id === change.sourceIdentity.id
      || regex.scriptName === change.sourceIdentity.scriptName
    ));
    const fresh = preflight.state.regexes.filter((regex) => (
      regex.id === change.sourceIdentity.id
      || regex.scriptName === change.sourceIdentity.scriptName
    ));
    if (
      captured.length !== 1
      || fresh.length !== 1
      || captured[0]!.id !== change.sourceIdentity.id
      || captured[0]!.scriptName !== change.sourceIdentity.scriptName
      || fresh[0]!.id !== change.sourceIdentity.id
      || fresh[0]!.scriptName !== change.sourceIdentity.scriptName
      || !sameJson(fresh[0], captured[0])
    ) return false;
  }

  for (const item of prepared.plan.primarySwitches) {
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

function builtinRegexTargetsMatch(
  regexes: readonly WorkshopTavernObservedRegexV1[],
  plan: WorkshopTavernApplyPlanV1,
): boolean {
  return plan.builtinRegexChanges.every((change) => {
    const matches = regexes.filter((regex) => (
      regex.id === change.sourceIdentity.id
      || regex.scriptName === change.sourceIdentity.scriptName
    ));
    const match = matches[0];
    return matches.length === 1
      && match.id === change.sourceIdentity.id
      && match.scriptName === change.sourceIdentity.scriptName
      && match.enabled === change.target.enabled
      && sameJson(regexObservableContent(match), change.target.content);
  });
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
  for (const item of prepared.plan.primarySwitches) {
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

function primaryWorldbookChangesMatch(
  state: CapturedWorkshopTavernState,
  changes: ReadonlyMap<string, readonly WorkshopTavernWorldbookEnabledChange[]>,
): boolean {
  return [...changes].every(([name, targets]) => {
    const worldbook = findWorldbook(state, name);
    return worldbook !== undefined && targets.every((target) => (
      worldbook.entries.filter((entry) => entry.uid === target.uid).length === 1
      && worldbook.entries.find((entry) => entry.uid === target.uid)?.enabled
          === target.enabled
    ));
  });
}

function managedRegexTargetsMatch(
  regexes: readonly WorkshopTavernObservedRegexV1[],
  prepared: PreparedRecord,
): boolean {
  const previousIds = managedRegexIds(prepared.capture);
  const desired = prepared.plan.regexes.map(({ regex }) => (
    workshopTavernObservedRegexSchemaV1.parse(regex)
  ));
  const desiredIds = new Set(desired.map((regex) => regex.id));
  const observed = regexes.filter((regex) => (
    previousIds.has(regex.id) || desiredIds.has(regex.id)
  ));
  return observed.length === desired.length
    && observed.map(({ id }) => id).every((id, index) => id === desired[index]?.id)
    && desired.every((target) => {
    const matches = observed.filter((regex) => regex.id === target.id);
    return matches.length === 1 && sameJson(matches[0], target);
  });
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
  readonly #onApplySucceeded: () => Promise<void>;
  #capture: CaptureRecord | null = null;
  #prepared: PreparedRecord | null = null;
  #applyingInstallationId: string | null = null;
  #sessionCharacterId: string | null = null;
  #closed = false;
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
    this.#onApplySucceeded = options.onApplySucceeded ?? (async () => undefined);
  }

  invalidate(): void {
    this.#closed = true;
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
    if (this.#closed) {
      this.#emitFailure(emit, message.actionId, 'session-invalid', false);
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
        await this.#captureSnapshot(message, emit);
        return;
      case 'prepare-apply':
        await this.#prepare(message, emit);
        return;
      case 'apply-prepared':
        await this.#apply(message, emit);
        return;
      case 'cancel':
        this.#prepared = null;
        this.#emitFailure(emit, message.actionId, 'cancelled', false);
        return;
      case 'dismiss-modal':
        return;
    }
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
      : Object.freeze({ runtime: null, extensions: [] });
    const environmentCoverage = environmentCapture.status === 'fulfilled'
      ? environmentCapture.value.coverage
      : Object.freeze({ runtime: false, extensions: false });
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
  ): Promise<void> {
    try {
      await this.pinCurrentCharacter(emit);
      if (this.#closed) return;
      const capture = await this.#captureCurrent();
      this.#capture = capture;
      this.#prepared = null;
      this.#emit(emit, {
        type: 'snapshot',
        actionId: message.actionId,
        snapshotId: capture.snapshot.snapshotId,
        snapshotBytes: encodeWorkshopTavernSnapshotBytesV1(capture.snapshot),
      });
    } catch (error) {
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
  ): Promise<void> {
    let failureDiagnostic: WorkshopTavernFailureDiagnosticV1 = {
      stage: 'action-input',
      field: 'plan',
    };
    try {
      const capture = this.#capture;
      if (!capture) throw new TypeError('Snapshot is unavailable');
      const plan = workshopTavernApplyPlanSchemaV1.parse(message.plan);
      failureDiagnostic = { stage: 'action-input', field: 'artifacts' };
      const artifacts = message.artifacts.map((artifact) => (
        workshopTavernArtifactTransferSchemaV1.parse(artifact)
      ));
      failureDiagnostic = { stage: 'action-input', field: 'plan' };
      assertPlanClosure(capture, plan);
      assertArtifactSet(capture, plan, artifacts);
      failureDiagnostic = {
        stage: 'artifact-verification',
        field: 'artifacts',
      };
      await this.#artifactVerifier.verify({ plan, artifacts });
      const planHash = await domainHash(PLAN_HASH_DOMAIN, plan);
      const previewId = this.#createOpaqueId();
      this.#prepared = {
        previewId,
        capture,
        plan,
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
      reportWorkshopTavernFailure('apply preparation', error);
      this.#prepared = null;
      this.#emitFailure(
        emit,
        message.actionId,
        'verification-failed',
        false,
        safeFailureDiagnostic(error, failureDiagnostic),
      );
    }
  }

  async #apply(
    message: Extract<WorkshopTavernFrameMessage, {
      type: 'apply-prepared';
    }>,
    emit: Emit,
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
    if (this.#applyingInstallationId === prepared.capture.installationId) {
      this.#emitFailure(emit, message.actionId, 'busy', false);
      return;
    }
    this.#applyingInstallationId = prepared.capture.installationId;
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

      this.#emit(emit, {
        type: 'apply-state',
        actionId: message.actionId,
        state: 'mutating',
        dismissible: false,
      });
      if (this.#closed) throw new TypeError('Controller session was invalidated');

      const regexMutation = buildRegexMutation(prepared);
      if (
        regexMutation.removals.length > 0
        || regexMutation.updates.length > 0
      ) {
        failureDiagnostic = { stage: 'apply-write', field: 'regexes' };
        await writeMutation(
          () => this.#adapter.mutateCharacterRegexes(regexMutation),
        );
        if (this.#closed) throw new TypeError('Controller session was invalidated');
        failureDiagnostic = { stage: 'apply-readback', field: 'regexes' };
        const readback = await this.#adapter.readCharacterRegexes();
        if (
          !builtinRegexTargetsMatch(readback, prepared.plan)
          || !managedRegexTargetsMatch(readback, prepared)
        ) {
          throw new TypeError('Regex readback mismatch');
        }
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
        failureDiagnostic = { stage: 'apply-readback', field: 'worldbook' };
        const readback = await this.#adapter.readWorldbook(name);
        if (!primaryWorldbookChangesMatch(
          { ...preflight.state, worldbooks: [readback] },
          new Map([[name, changes]]),
        )) {
          throw new TypeError('Primary Worldbook readback mismatch');
        }
      }

      const managedEntries = buildManagedWorldbook(prepared);
      const managedName = prepared.capture.managedWorldbook?.name
        ?? workshopTavernWorldbookName(prepared.capture.installationId);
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
      failureDiagnostic = { stage: 'apply-readback', field: 'worldbook' };
      const readbackWorldbook = await this.#adapter.readWorldbook(managedName);
      if (!sameJson(readbackWorldbook.entries, managedEntries)) {
        throw new TypeError('Managed Worldbook readback mismatch');
      }

      if (prepared.capture.managedWorldbook === null) {
        failureDiagnostic = {
          stage: 'apply-readback',
          field: 'worldbook-bindings',
        };
        let readbackBindings = await this.#adapter.readCurrentCharacterBindings();
        const additional = [
          ...readbackBindings.additional.filter((name) => name !== managedName),
          managedName,
        ];
        failureDiagnostic = {
          stage: 'apply-write',
          field: 'worldbook-bindings',
        };
        await writeMutation(
          () => this.#adapter.rebindCurrentCharacter(
            prepared.capture.characterId,
            readbackBindings,
            {
              ...readbackBindings,
              additional,
            },
          ),
        );
        if (this.#closed) throw new TypeError('Controller session was invalidated');
        failureDiagnostic = {
          stage: 'apply-readback',
          field: 'worldbook-bindings',
        };
        readbackBindings = await this.#adapter.readCurrentCharacterBindings();
        if (!readbackBindings.additional.includes(managedName)) {
          throw new TypeError('Character binding readback mismatch');
        }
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
      const finalManaged = finalCapture.managedWorldbook?.binding.installationId
        === prepared.capture.installationId
        ? finalCapture.managedWorldbook
        : null;
      if (
        !finalManaged
        || finalManaged.ledger.revision !== prepared.capture.expectedRevision + 1
        || finalManaged.ledger.planHash !== prepared.planHash
        || !sameJson(
          finalManaged.componentSelection,
          buildComponentSelection(prepared),
        )
        || !validateExistingInventory(finalCapture.state, finalManaged)
        || !builtinRegexTargetsMatch(finalCapture.state.regexes, prepared.plan)
      ) {
        throw new TypeError('Final installation verification failed');
      }
      this.#capture = finalCapture;
      try {
        await this.#onApplySucceeded();
      } catch (error) {
        reportWorkshopTavernFailure('post-apply runtime refresh', error);
        // The durable apply is authoritative; runtime refresh fails closed
        // independently and must not turn a verified installation into partial.
      }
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
        code: conflict ? 'stale' : mutated ? 'partial-apply' : 'write-failed',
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
      this.#applyingInstallationId = null;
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

  #invalidateForCharacterChange(emit: Emit): void {
    if (this.#closed) return;
    this.invalidate();
    this.#emit(emit, {
      type: 'session-invalidated',
      actionId: this.#createOpaqueId(),
      reason: 'character-changed',
    });
  }
}
