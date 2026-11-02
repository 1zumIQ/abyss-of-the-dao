import {
  parseWorkshopManagedEntryMarkerV1,
  type WorkshopTavernObservedRegexV1,
  type WorkshopTavernSnapshotKnownNoticeV1,
  type WorkshopTavernSnapshotV4,
  type WorkshopTavernOwnershipEvidence,
} from '@daoyuan/domain/tavern';

import type { WorkshopTavernObservedScriptV1 } from '@daoyuan/domain/tavern/helper-script';

import type {
  CapturedWorkshopTavernState,
  WorkshopTavernAdapter,
  WorkshopTavernCharacterRegexCapture,
  WorkshopTavernCharacterScriptCapture,
  WorkshopTavernOwnershipScan,
  WorkshopTavernWorldbookProjection,
} from '../adapters';
import {
  decodeWorkshopTavernBindingEntry,
  decodeWorkshopTavernLedgerEntry,
  inspectWorkshopTavernEntryIdentity,
  inspectWorkshopTavernComponentSelectionEntry,
  toWorkshopTavernInstallationSummary,
  workshopTavernWorldbookName,
  type WorkshopTavernCharacterBindingV1,
  type WorkshopTavernHostWorldbookEntry,
  type WorkshopTavernInstallationLedger,
  type WorkshopTavernComponentSelection,
} from '../domain';
import type { WorkshopRuntimeEntity } from '../runtime/content';

import {
  isControlEntry,
  entryKey,
  type PlanEntryIdentity,
} from './support';
import { ledgerRegexEntry, ledgerScriptEntry, ledgerWorldbookEntry } from './kinds';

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

type ScriptSource = Readonly<{
  kind: 'script';
  scriptId: string;
}>;

export type Source = WorldbookSource | RegexSource | ScriptSource;

export type CaptureRecord = Readonly<{
  state: CapturedWorkshopTavernState;
  characterRegexCapture: WorkshopTavernCharacterRegexCapture;
  /** Null when the host cannot read and install Tavern Helper scripts. */
  characterScriptCapture: WorkshopTavernCharacterScriptCapture | null;
  snapshot: WorkshopTavernSnapshotV4;
  snapshotBytes: Uint8Array;
  characterId: string;
  installationId: string;
  expectedRevision: number;
  managedWorldbook: ManagedWorldbook | null;
  inventory: ReturnType<typeof inventoryMaps> | null;
  sources: ReadonlyMap<string, Source>;
  blocked: boolean;
}>;

function observedWorldbookEntry(
  entry: WorkshopTavernHostWorldbookEntry,
): WorkshopTavernSnapshotV4['worldbookEntries'][number]['entry'] {
  const observed = { ...entry };
  delete observed.extra;
  return observed;
}

export function findWorldbook<Worldbook extends Readonly<{ name: string }>>(
  state: Readonly<{ worldbooks: readonly Worldbook[] }>,
  name: string,
): Worldbook | undefined {
  return state.worldbooks.find((worldbook) => worldbook.name === name);
}

/** SillyTavern treats a deleted primary book as none; only the managed book is required. */
export function isPrimaryWorldbookMissing(
  scan: WorkshopTavernOwnershipScan,
  managedName: string | undefined,
): boolean {
  const { primary } = scan.bindings;
  return primary !== null && primary !== managedName && !scan.worldbookNames.includes(primary);
}

/**
 * Reads a book the character uses. Only a book Workshop does not manage may
 * leave out entries it cannot represent: every managed entry is part of the
 * installation.
 */
export function readCharacterWorldbook(
  reader: ReturnType<WorkshopTavernAdapter['createReadScope']>,
  name: string,
  managedName: string | undefined,
): Promise<WorkshopTavernWorldbookProjection> {
  return reader.readWorldbook(name, { skipUnusableEntries: name !== managedName });
}

export function inspectManagedWorldbook(
  state: WorkshopTavernOwnershipScan,
): Readonly<{
  managed: ManagedWorldbook | null;
  diagnostics: readonly WorkshopTavernSnapshotKnownNoticeV1[];
  ownershipBlocked: boolean;
  writeBlocked: boolean;
}> {
  const diagnostics: WorkshopTavernSnapshotKnownNoticeV1[] = [];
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

export function inventoryMaps(ledger: WorkshopTavernInstallationLedger) {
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
  const scriptsById = new Map<string, LocatedInventoryEntry | null>();
  for (const entry of entries.values()) {
    const regex = ledgerRegexEntry(entry);
    const script = ledgerScriptEntry(entry);
    if (regex) {
      regexesById.set(regex.regexId, regexesById.has(regex.regexId) ? null : entry);
    } else if (script) {
      scriptsById.set(script.scriptId, scriptsById.has(script.scriptId) ? null : entry);
    }
  }
  return { releases, entries, regexesById, scriptsById, duplicate };
}

/** The captured top-level scripts, which are the only scripts Workshop installs. */
export function capturedTopLevelScripts(
  state: Pick<CapturedWorkshopTavernState, 'scriptTrees'>,
): readonly WorkshopTavernObservedScriptV1[] {
  return state.scriptTrees.flatMap((item) => item.kind === 'script' ? [item.script] : []);
}

/** How often each ID occurs anywhere in the captured character collection. */
export function capturedScriptIdCounts(
  state: Pick<CapturedWorkshopTavernState, 'scriptTrees'>,
): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const item of state.scriptTrees) {
    const ids = item.kind === 'script' ? [item.script.id] : [item.id, ...item.scriptIds];
    for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

/**
 * The Ledger's recorded script ID is the only ownership evidence: Helper
 * drops unknown fields, so a script carries no marker, and its name, code or
 * an imported ID prove nothing. The ID must also be unambiguous in the whole
 * collection, folders included, to locate one top-level script.
 */
export function managedIdentityForScript(
  script: WorkshopTavernObservedScriptV1,
  index: ReturnType<typeof inventoryMaps>,
  idCounts: ReadonlyMap<string, number>,
): (PlanEntryIdentity & Readonly<{ kind: 'script'; scriptId: string }>) | null {
  const inventory = ledgerScriptEntry(index.scriptsById.get(script.id));
  if (!inventory || idCounts.get(script.id) !== 1) return null;
  return {
    packageId: inventory.packageId,
    version: inventory.version,
    artifactSha256: inventory.artifactSha256,
    entryId: inventory.entryId,
    kind: 'script',
    scriptId: script.id,
  };
}

/**
 * Whether every recorded script is absent or one top-level script. A recorded
 * ID that also occurs elsewhere, or only inside a folder, is not a locator and
 * cannot be recovered automatically.
 */
function recordedScriptsAreLocatable(
  state: CapturedWorkshopTavernState,
  index: ReturnType<typeof inventoryMaps>,
): boolean {
  const counts = capturedScriptIdCounts(state);
  const topLevel = new Set(capturedTopLevelScripts(state).map(({ id }) => id));
  return [...index.scriptsById.keys()].every((scriptId) => {
    const count = counts.get(scriptId) ?? 0;
    return count === 0 || (count === 1 && topLevel.has(scriptId));
  });
}

export function managedIdentityForWorldbookEntry(
  entry: WorkshopTavernHostWorldbookEntry,
  index: ReturnType<typeof inventoryMaps>,
): (PlanEntryIdentity & Readonly<{ kind: 'worldbook' | 'character' }>) | null {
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
  const inventory = ledgerWorldbookEntry(entries.get(entryKey(marker.packageId, marker.entryId)));
  if (
    !release
    || !inventory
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

export function managedIdentityForRegex(
  regex: WorkshopTavernObservedRegexV1,
  index: ReturnType<typeof inventoryMaps>,
): (PlanEntryIdentity & Readonly<{ kind: 'regex'; regexId: string }>) | null {
  const inventory = ledgerRegexEntry(index.regexesById.get(regex.id));
  if (!inventory) return null;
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
  const expected = [...entries.values()].filter((entry) => ledgerWorldbookEntry(entry) !== null);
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

/**
 * Whether the captured physical entries are exactly the Ledger inventory.
 * Local Preview has no copy: it reads the resulting snapshot diagnostics.
 * Its installedReleaseInventoryMatchesDocument (Workshop
 * local-preview/worker/tavern-apply-plan.ts) compares the Ledger with the
 * signed ReleaseDocument instead, which is a different rule.
 */
export function validateExistingInventory(
  state: CapturedWorkshopTavernState,
  managed: ManagedWorldbook,
  inventory: ReturnType<typeof inventoryMaps>,
): boolean {
  const worldbook = findWorldbook(state, managed.name);
  if (!worldbook || !validateWorldbookInventory(worldbook, inventory)) return false;
  const { entries } = inventory;
  const expected = [...entries.values()].flatMap((entry) => {
    const regex = ledgerRegexEntry(entry);
    return regex ? [regex] : [];
  });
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
  if (
    observed.size !== expected.length
    || !expected.every(({ packageId, entryId }) => observed.has(entryKey(packageId, entryId)))
  ) return false;
  return validateScriptInventory(state, inventory, 'exact');
}

/**
 * Exact: every recorded script is one top-level script. Recoverable: a
 * recorded script may be absent, for example after Helper rewrote a
 * conflicting ID, and restoring it never adopts the replacement.
 */
function validateScriptInventory(
  state: CapturedWorkshopTavernState,
  index: ReturnType<typeof inventoryMaps>,
  mode: 'exact' | 'recoverable',
): boolean {
  if (index.scriptsById.size === 0) return true;
  // Unknown script coverage cannot prove anything about a recorded script.
  if (!state.coverage.characterScripts) return false;
  if (!recordedScriptsAreLocatable(state, index)) return false;
  if (mode === 'recoverable') return true;
  const topLevel = new Set(capturedTopLevelScripts(state).map(({ id }) => id));
  return [...index.scriptsById.keys()].every((scriptId) => topLevel.has(scriptId));
}

/**
 * Decides at capture whether an inexact installation can be recovered and
 * reports it as the installation-recovery-required snapshot diagnostic.
 * Local Preview's physical-inventory-not-recoverable check (Workshop
 * local-preview/worker/tavern-apply-plan.ts) reads that verdict instead of
 * deriving its own.
 */
export function validateRecoverableInventory(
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
    if (inventory !== undefined && !ledgerWorldbookEntry(inventory)) return false;
  }
  for (const regex of state.regexes) {
    const marker = parseWorkshopManagedEntryMarkerV1(regex.scriptName);
    if (!marker) continue;
    if (!claim(marker.packageId, marker.entryId)) return false;
    const inventory = entries.get(entryKey(marker.packageId, marker.entryId));
    if (inventory !== undefined && !ledgerRegexEntry(inventory)) return false;
  }
  return validateScriptInventory(state, index, 'recoverable');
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
  /** Authored primary keys of the enabled built-in entries, by entry UID. */
  builtinPrimaryKeys: ReadonlyMap<number, readonly string[]>;
  worldbookNames: readonly string[];
}>;

function cancelledRuntimeContentRead(): Error {
  return new TypeError('Workshop runtime content read was cancelled');
}

function throwIfCancelled(signal: AbortSignal | undefined): void {
  if (signal?.aborted === true) throw cancelledRuntimeContentRead();
}

export async function readWorkshopTavernRuntimeContent(
  adapter: WorkshopTavernAdapter,
  signal?: AbortSignal,
): Promise<WorkshopTavernRuntimeContent> {
  throwIfCancelled(signal);
  // Runtime content describes what this Tavern session uses, not durable proof.
  const reader = adapter.createReadScope({ freshness: 'session' });
  let closed = false;
  const close = (): void => {
    if (closed) return;
    closed = true;
    reader.close();
  };
  let cancel = close;
  const cancelled = signal === undefined ? undefined : new Promise<never>((_resolve, reject) => {
    cancel = () => {
      close();
      reject(cancelledRuntimeContentRead());
    };
  });
  // Close HTTP reads immediately. Legacy bridges cannot abort their pending call,
  // so also end this wait and check cancellation before each subsequent stage.
  signal?.addEventListener('abort', cancel);
  try {
    // The signal may have aborted while the scope was being created.
    throwIfCancelled(signal);
    const read = readRuntimeContent(reader, signal);
    return await (cancelled === undefined ? read : Promise.race([read, cancelled]));
  } finally {
    signal?.removeEventListener('abort', cancel);
    close();
  }
}

async function readRuntimeContent(
  reader: ReturnType<WorkshopTavernAdapter['createReadScope']>,
  signal?: AbortSignal,
): Promise<WorkshopTavernRuntimeContent> {
  const scan = await reader.scanOwnership();
  throwIfCancelled(signal);
  const ownership = inspectManagedWorldbook(scan);
  if (ownership.ownershipBlocked) {
    throw new WorkshopTavernRuntimeEntitiesInvalidError();
  }
  const managed = ownership.managed;
  const primary = scan.bindings.primary === null || isPrimaryWorldbookMissing(scan, managed?.name)
    ? null
    : await readCharacterWorldbook(reader, scan.bindings.primary, managed?.name);
  throwIfCancelled(signal);
  if (managed !== null && !managed.bound) {
    throw new WorkshopTavernRuntimeEntitiesInvalidError();
  }
  const worldbook = managed === null ? null : await reader.readWorldbook(managed.name);
  throwIfCancelled(signal);
  const inventory = managed === null ? null : inventoryMaps(managed.ledger);
  if (worldbook !== null && inventory !== null && !validateWorldbookInventory(worldbook, inventory)) {
    throw new WorkshopTavernRuntimeEntitiesInvalidError();
  }
  return projectRuntimeContent(primary, managed, worldbook, inventory);
}

/** Projects verified captured bytes without opening another host read scope. */
export function projectWorkshopTavernRuntimeContent(
  { state, managedWorldbook: managed, inventory }: Pick<CaptureRecord, 'state' | 'managedWorldbook' | 'inventory'>,
): WorkshopTavernRuntimeContent {
  const primaryName = state.bindings.primary;
  const primary = primaryName === null || isPrimaryWorldbookMissing(state, managed?.name)
    ? null : findWorldbook(state, primaryName);
  const worldbook = managed === null ? null : findWorldbook(state, managed.name);
  return projectRuntimeContent(primary ?? null, managed, worldbook ?? null, inventory);
}

function projectRuntimeContent(
  primary: WorkshopTavernWorldbookProjection | null,
  managed: ManagedWorldbook | null,
  worldbook: WorkshopTavernWorldbookProjection | null,
  inventoryIndex: ReturnType<typeof inventoryMaps> | null,
): WorkshopTavernRuntimeContent {
  const enabledBuiltinEntries = primary?.entries.filter((entry) => entry.enabled) ?? [];
  const enabledBuiltinEntryUids = enabledBuiltinEntries.map((entry) => entry.uid);
  const builtinPrimaryKeys = new Map(enabledBuiltinEntries.map((entry) => [
    entry.uid,
    entry.strategy.keys,
  ]));
  const worldbookNames = [
    ...(primary === null ? [] : [primary.name]),
    ...(managed === null ? [] : [managed.name]),
  ];
  if (!managed) {
    return { entities: [], enabledBuiltinEntryUids, builtinPrimaryKeys, worldbookNames };
  }
  // The runtime reader validates these; successful apply already verified its capture.
  const { entries, releases } = inventoryIndex!;
  const entities: WorkshopRuntimeEntity[] = [];
  for (const entry of worldbook!.entries) {
    if (!entry.enabled || isControlEntry(entry)) continue;
    const identity = managedIdentityForWorldbookEntry(entry, inventoryIndex!);
    if (!identity) continue;
    const release = releases.get(identity.packageId);
    const inventory = ledgerWorldbookEntry(entries.get(entryKey(identity.packageId, identity.entryId)));
    if (
      release === undefined
      || inventory === null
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
      primaryKeys: entry.strategy.keys,
      images: inventory.images,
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
    entities: Object.freeze(entities),
    enabledBuiltinEntryUids,
    builtinPrimaryKeys,
    worldbookNames,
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

/** Observed and prospective snapshots share the same content projection. */
type SnapshotProjectionState = Pick<CapturedWorkshopTavernState,
  'bindings' | 'cardName' | 'regexes' | 'scriptTrees' | 'externalRegexes'
  | 'unusableItems' | 'coverage' | 'environment'
> & Readonly<{
  worldbooks: readonly Pick<WorkshopTavernWorldbookProjection, 'name' | 'entries'>[];
}>;

export function createSnapshotProjection(
  state: SnapshotProjectionState,
  managed: Pick<ManagedWorldbook, 'name' | 'ledger' | 'componentSelection'> | null,
  inventory: ReturnType<typeof inventoryMaps> | null,
  snapshotId: string,
  sources: Map<string, Source>,
  createOpaqueId: () => string,
  diagnostics: readonly WorkshopTavernSnapshotV4['diagnostics'][number][],
): WorkshopTavernSnapshotV4 {
  const worldbookEntries: WorkshopTavernSnapshotV4['worldbookEntries'][number][] = [];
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

  const scriptIdCounts = capturedScriptIdCounts(state);
  const scripts = capturedTopLevelScripts(state).map((script) => ({
    sourceId: appendSource(sources, createOpaqueId, {
      kind: 'script',
      scriptId: script.id,
    }),
    managed: inventory
      ? managedIdentityForScript(script, inventory, scriptIdCounts)
      : null,
    script,
  }));

  return {
    snapshotId,
    cardName: state.cardName,
    installation: managed
      ? toWorkshopTavernInstallationSummary(managed.ledger)
      : null,
    componentSelection: managed?.componentSelection ?? null,
    worldbookEntries,
    regexes,
    scripts,
    externalRegexes: [...state.externalRegexes],
    unusableItems: [...state.unusableItems],
    coverage: state.coverage,
    environment: state.environment,
    diagnostics: [...diagnostics],
  };
}
