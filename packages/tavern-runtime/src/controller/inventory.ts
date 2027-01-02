import { registeredCardByName } from '@daoyuan/content/versioning/cards';
import { effectiveBuiltinDlcs } from '@daoyuan/content/workshop-identity';
import { cardBundles, bundleUid } from '@daoyuan/card-data/bundles';
import { assessDirectoryInjection, type DirectoryState } from '@daoyuan/card-data/directory-injection';
import type { DirectoryInjectionStatus } from '@daoyuan/card-data/directory-injection/contract';
import { workshopDirectoryController, type WorkshopDirectory } from '@daoyuan/domain/tavern/directory-contract';
import { indexWorldbookEntries } from '@daoyuan/domain/tavern/worldbook';
import {
  workshopWorldbookTitle,
  parseWorkshopManagedEntryMarkerV1,
  type WorkshopTavernObservedRegexV1,
  type WorkshopTavernSnapshot,
  type WorkshopTavernSnapshotKnownNoticeV1,
  type WorkshopTavernOwnershipEvidence,
  WORKSHOP_TAVERN_NOTICE_ITEM_LIMIT,
  workshopMarkerArtifactPrefix,
  workshopTavernLocatorName,
} from '@daoyuan/domain/tavern';

import { indexWorkshopTavernMarkers } from '@daoyuan/rules/tavern-apply';
import type { WorkshopTavernObservedScriptV1 } from '@daoyuan/domain/tavern/helper-script';
import type { WorkshopEntityEntryKind } from '@daoyuan/domain/entry-content/facts';
import * as Effect from 'effect/Effect';

import type {
  CapturedWorkshopTavernState,
  WorkshopTavernAdapter,
  WorkshopTavernCharacterRegexCapture,
  WorkshopTavernCharacterScriptCapture,
  WorkshopTavernOwnershipScan,
  WorkshopTavernWorldbookProjection,
} from '../adapters';
import {
  inspectWorkshopTavernEntryIdentity,
  toWorkshopTavernInstallationSummary,
  type WorkshopTavernCharacterBindingV1,
  type WorkshopTavernHostWorldbookEntry,
  type WorkshopTavernInstallationLedger,
} from '../domain';
import { compareWorkshopEntryIdentity } from '@daoyuan/domain/entry-index';
import type { BuiltinCharacter, WorkshopRuntimeEntity } from '../runtime/content';
import { thrownAsFailure } from '../shared/host-effect';

import {
  isControlEntry,
  entryKey,
  planIdentity,
  type PlanEntryIdentity,
  type LocatedLedgerEntry,
} from './support';
import { ledgerRegexEntry, ledgerScriptEntry, ledgerWorldbookEntry } from './kinds';
import {
  evaluateWorkshopWorldbookControls,
  workshopWorldbookOwnershipEvidence,
  workshopWorldbookOwnershipReasons,
} from './ownership';

type ManagedWorldbook = Readonly<{
  name: string;
  bound: boolean;
  binding: WorkshopTavernCharacterBindingV1;
  ledger: WorkshopTavernInstallationLedger;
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
  locators: ReturnType<typeof captureLocators>;
  characterRegexCapture: WorkshopTavernCharacterRegexCapture;
  /** Null when the host cannot read and install Tavern Helper scripts. */
  characterScriptCapture: WorkshopTavernCharacterScriptCapture | null;
  snapshot: Pick<WorkshopTavernSnapshot, 'snapshotId' | 'installation' | 'diagnostics'>;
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
): WorkshopTavernSnapshot['worldbookEntries'][number]['entry'] {
  const { extra: _extra, ...observed } = entry;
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
  writeTarget = false,
): Effect.Effect<WorkshopTavernWorldbookProjection, unknown> {
  return reader.readWorldbook(name, { skipUnusableEntries: name !== managedName, observationOnly: !writeTarget });
}

export function inspectManagedWorldbook(
  state: WorkshopTavernOwnershipScan,
  readControls = (book: WorkshopTavernOwnershipScan['ownershipWorldbooks'][number]) => (
    evaluateWorkshopWorldbookControls(book, state.characterId)
  ),
): Readonly<{
  managed: ManagedWorldbook | null;
  diagnostics: readonly WorkshopTavernSnapshotKnownNoticeV1[];
  ownershipBlocked: boolean;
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
    if (evidence.candidates.length < WORKSHOP_TAVERN_NOTICE_ITEM_LIMIT) evidence.candidates.push(candidate);
    else evidence.omittedCandidateCount += 1;
  };

  const linked = new Set(state.bindings.additional);
  for (const worldbook of state.ownershipWorldbooks) {
    const controls = readControls(worldbook);
    const bound = linked.has(worldbook.name);
    if (!bound && !controls.claimsCharacter) continue;
    const evidence = workshopWorldbookOwnershipEvidence(controls, bound);
    if (controls.claimsCharacter && !bound) {
      addOwnershipDiagnostic('orphan-binding-marker', { ...evidence, reasons: ['unbound'] });
    }

    if (controls.bindingCount === 0 && controls.ledgerCount === 0) continue;
    evidence.reasons.push(...workshopWorldbookOwnershipReasons(controls, bound));
    if (evidence.reasons.length > 0) {
      addOwnershipDiagnostic('ownership-ambiguous', evidence);
      ownershipBlocked = true;
      continue;
    }
    const decodedBindings = controls.bindings;
    const decodedLedgers = controls.ledgers;

    // A selection sidecar an earlier runtime left on the Ledger entry is not
    // read: the card is one core, and only the native switches are state.
    const ledger = decodedLedgers[0].data;
    candidateEvidence.push(evidence);
    ownershipCandidates.push({
      name: worldbook.name,
      bound,
      binding: decodedBindings[0].data,
      ledger,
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
  };
}

/** What a book that already has an installation's name says about its owner. */
export function nameHolderEvidence(
  book: WorkshopTavernOwnershipScan['ownershipWorldbooks'][number],
  { characterId, bindings }: Pick<WorkshopTavernOwnershipScan, 'characterId' | 'bindings'>,
): WorkshopTavernOwnershipEvidence['candidates'][number] {
  const controls = evaluateWorkshopWorldbookControls(book, characterId);
  const bound = bindings.additional.includes(book.name);
  return { ...workshopWorldbookOwnershipEvidence(controls, bound), reasons: workshopWorldbookOwnershipReasons(controls, bound) };
}

export function inventoryMaps(ledger: WorkshopTavernInstallationLedger) {
  const releases = new Map(ledger.packages.map((pkg) => [
    pkg.packageId,
    pkg,
  ]));
  const entries = new Map<string, LocatedLedgerEntry>();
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
  let worldbookCount = 0;
  let regexCount = 0;
  const regexesById = new Map<string, LocatedLedgerEntry | null>();
  const scriptsById = new Map<string, LocatedLedgerEntry | null>();
  for (const entry of entries.values()) {
    const regex = ledgerRegexEntry(entry);
    const script = ledgerScriptEntry(entry);
    if (regex) {
      regexCount++;
      regexesById.set(regex.regexId, regexesById.has(regex.regexId) ? null : entry);
    } else if (script) {
      scriptsById.set(script.scriptId, scriptsById.has(script.scriptId) ? null : entry);
    } else if (ledgerWorldbookEntry(entry)) worldbookCount++;
  }
  return {
    releases, entries, regexesById, scriptsById, duplicate, worldbookCount, regexCount,
    worldbookIdentities: new Map<WorkshopTavernHostWorldbookEntry, WorldbookIdentity | null>(),
    regexIdentities: new Map<WorkshopTavernObservedRegexV1, RegexIdentity | null>(),
    worldbookClaims: new Map<string, WorkshopTavernHostWorldbookEntry | null>(),
    observedRegexes: new Map<string, WorkshopTavernObservedRegexV1 | null>(),
    workshopRegexes: [] as WorkshopTavernObservedRegexV1[],
    managedScripts: new Map<string, WorkshopTavernObservedScriptV1>(),
  };
}

/** The raw collection includes folders. Only unique top-level scripts are addressable. */
export function indexScripts(
  state: Pick<CapturedWorkshopTavernState, 'scriptIds' | 'scriptTrees'>,
  inventory: Inventory | null,
) {
  const counts = new Map<string, number>();
  for (const id of state.scriptIds) counts.set(id, (counts.get(id) ?? 0) + 1);
  const byId = new Map<string, WorkshopTavernObservedScriptV1 | null>();
  const topLevel = state.scriptTrees.flatMap((item) => {
    if (item.kind !== 'script') return [];
    const { script } = item;
    byId.set(script.id, counts.get(script.id) === 1 && !byId.has(script.id) ? script : null);
    const managed = inventory && managedIdentityForScript(script, inventory, counts);
    if (managed) inventory.managedScripts.set(script.id, script);
    return [{ script, managed }];
  });
  return { topLevel, counts, byId };
}

/** Scoped to one read, including a separate index for preflight and final verification. */
export function captureLocators(
  state: CapturedWorkshopTavernState,
  primary: WorkshopTavernWorldbookProjection | undefined,
  managed: WorkshopTavernWorldbookProjection | undefined,
  inventory: Inventory | null,
) {
  let markerRegexes: readonly WorkshopTavernObservedRegexV1[] | undefined;
  let byUid: ReadonlyMap<number, WorkshopTavernHostWorldbookEntry | null> | undefined;
  return {
    scripts: indexScripts(state, inventory),
    get workshopRegexes() {
      if (managed && inventory) return inventory.workshopRegexes;
      return markerRegexes ??= state.regexes.filter(regex => parseWorkshopManagedEntryMarkerV1(regex.scriptName) !== null);
    },
    markers: indexWorkshopTavernMarkers(state.regexes, managed?.entries ?? []),
    primaryEntry(name: string, uid: number) {
      if (primary?.name !== name) return undefined;
      byUid ??= indexWorldbookEntries(primary);
      return byUid.get(uid);
    },
  };
}

/**
 * The Ledger's recorded script ID is the only evidence that a script is
 * installed: Helper drops unknown fields, so a script carries no marker, and
 * its name, code or an imported ID prove nothing. The ID must also be
 * unambiguous in the whole collection, folders included, to locate one
 * top-level script.
 */
function managedIdentityForScript(
  script: WorkshopTavernObservedScriptV1,
  index: ReturnType<typeof inventoryMaps>,
  idCounts: ReadonlyMap<string, number>,
): (PlanEntryIdentity & Readonly<{ kind: 'script'; scriptId: string }>) | null {
  const inventory = ledgerScriptEntry(index.scriptsById.get(script.id));
  if (!inventory || idCounts.get(script.id) !== 1) return null;
  return { ...planIdentity(inventory, inventory), kind: 'script', scriptId: script.id };
}

type WorldbookIdentity = PlanEntryIdentity & Readonly<{ kind: WorkshopEntityEntryKind }>;
type RegexIdentity = PlanEntryIdentity & Readonly<{ kind: 'regex'; regexId: string }>;
type Inventory = ReturnType<typeof inventoryMaps>;

function worldbookIdentity(
  index: Inventory,
  metadata: ReturnType<typeof inspectWorkshopTavernEntryIdentity>,
  marker: ReturnType<typeof parseWorkshopManagedEntryMarkerV1>,
): WorldbookIdentity | null {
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
  if (!marker) return null;
  const { releases, entries } = index;
  const release = releases.get(marker.packageId);
  const inventory = ledgerWorldbookEntry(entries.get(entryKey(marker.packageId, marker.entryId)));
  if (
    !release
    || !inventory
    || marker.version !== release.version
    || marker.artifactSha256Prefix !== workshopMarkerArtifactPrefix(release.artifactSha256)
  ) {
    return null;
  }
  return { ...planIdentity({ ...release, packageId: marker.packageId }, inventory), kind: inventory.kind };
}

function regexIdentity(
  regex: WorkshopTavernObservedRegexV1,
  index: Inventory,
  marker: ReturnType<typeof parseWorkshopManagedEntryMarkerV1>,
): RegexIdentity | null {
  const inventory = ledgerRegexEntry(index.regexesById.get(regex.id));
  if (!inventory) return null;
  // A readable label may replace the old marker. An explicit contradictory
  // marker is still conflicting evidence, never a reason to reassign ownership.
  if (marker && (marker.packageId !== inventory.packageId || marker.entryId !== inventory.entryId
    || marker.version !== inventory.version
    || marker.artifactSha256Prefix !== workshopMarkerArtifactPrefix(inventory.artifactSha256))) return null;
  return { ...planIdentity(inventory, inventory), kind: 'regex', regexId: regex.id };
}

/** A prospective snapshot has no preceding capture scan. */
function projectedWorldbookIdentity(entry: WorkshopTavernHostWorldbookEntry, index: Inventory) {
  const observed = index.worldbookIdentities.get(entry);
  if (observed !== undefined) return observed;
  const metadata = inspectWorkshopTavernEntryIdentity(entry);
  return worldbookIdentity(index, metadata, metadata.status === 'missing' ? parseWorkshopManagedEntryMarkerV1(entry.name) : null);
}

function projectedRegexIdentity(regex: WorkshopTavernObservedRegexV1, index: Inventory) {
  const observed = index.regexIdentities.get(regex);
  return observed === undefined ? regexIdentity(regex, index, parseWorkshopManagedEntryMarkerV1(regex.scriptName)) : observed;
}

/** Missing entries can be restored. Duplicate claims and damaged identity metadata cannot. */
function inspectWorldbookInventory(
  worldbook: WorkshopTavernWorldbookProjection,
  index: Inventory,
) {
  const claims = index.worldbookClaims;
  const names: { uid: number; name: string }[] = [];
  let unclaimed = 0;
  let recoverable = !index.duplicate;
  let exact = !index.duplicate;
  for (const entry of worldbook.entries) {
    if (isControlEntry(entry)) continue;
    const metadata = inspectWorkshopTavernEntryIdentity(entry);
    const marker = metadata.status === 'missing' ? parseWorkshopManagedEntryMarkerV1(entry.name) : null;
    const identity = worldbookIdentity(index, metadata, marker);
    index.worldbookIdentities.set(entry, identity);
    if (!identity) exact = false;
    const claim = identity ?? marker;
    if (!claim) {
      recoverable = false;
      if (metadata.status === 'missing') {
        unclaimed++;
        if (names.length < WORKSHOP_TAVERN_NOTICE_ITEM_LIMIT) names.push({
          uid: entry.uid,
          name: workshopTavernLocatorName(workshopWorldbookTitle(entry.name)) ?? '',
        });
      }
      continue;
    }
    const key = entryKey(claim.packageId, claim.entryId);
    if (claims.has(key)) {
      exact = false;
      recoverable = false;
      claims.set(key, null);
      continue;
    }
    claims.set(key, identity ? entry : null);
    if (!identity) {
      const recorded = index.entries.get(key);
      if (recorded && !ledgerWorldbookEntry(recorded)) recoverable = false;
    }
  }
  return {
    claims, recoverable,
    exact: exact && claims.size === index.worldbookCount,
    unmanaged: unclaimed ? { entries: names, omittedCount: unclaimed - names.length } : undefined,
  };
}

/**
 * Assess both outcomes from one capture. Exact ownership follows recorded IDs.
 * Recovery also checks unrecorded markers across kinds, including interrupted writes.
 */
export function inspectInstallationInventory(
  state: CapturedWorkshopTavernState,
  book: WorkshopTavernWorldbookProjection | undefined,
  index: Inventory,
  scripts: ReturnType<typeof indexScripts>,
  bound: boolean,
): WorkshopTavernSnapshotKnownNoticeV1 | null {
  if (!book) return { code: 'installation-drift' };
  const worldbook = inspectWorldbookInventory(book, index);
  let exact = bound && worldbook.exact;
  let recoverable = worldbook.recoverable;
  const observed = index.observedRegexes;
  for (const regex of state.regexes) {
    const marker = parseWorkshopManagedEntryMarkerV1(regex.scriptName);
    const identity = regexIdentity(regex, index, marker);
    index.regexIdentities.set(regex, identity);
    if (marker || identity) index.workshopRegexes.push(regex);
    if (identity) {
      const key = entryKey(identity.packageId, identity.entryId);
      if (observed.has(key)) {
        exact = false;
        observed.set(key, null);
      } else observed.set(key, regex);
    } else if (index.regexesById.has(regex.id)) exact = false;
    if (!marker) continue;
    const key = entryKey(marker.packageId, marker.entryId);
    const recorded = index.entries.get(key);
    if (!identity && recorded) exact = false;
    if (worldbook.claims.has(key) || (recorded && !ledgerRegexEntry(recorded))) recoverable = false;
    // Reserve the logical key across kinds without claiming a physical Worldbook entry.
    worldbook.claims.set(key, null);
  }
  // A missing script can be restored. A nested or ambiguous ID cannot be adopted.
  for (const id of index.scriptsById.keys()) {
    if (!state.coverage.characterScripts || (scripts.counts.has(id) && !scripts.byId.get(id))) {
      exact = false;
      recoverable = false;
      break;
    }
    if (!scripts.byId.has(id)) exact = false;
  }
  if (exact && observed.size === index.regexCount) return null;
  if (recoverable) return { code: 'installation-recovery-required' };
  return { code: 'installation-drift', ...(worldbook.unmanaged && { unmanagedWorldbookEntries: worldbook.unmanaged }) };
}

type RuntimeEntitiesInvalidReason =
  /** More than one book, or none exactly, proves it belongs to this card. */
  | 'ownership-ambiguous'
  /** This card's Workshop book is not linked to it. */
  | 'managed-worldbook-unbound'
  /** The Workshop book does not hold exactly what its Ledger records. */
  | 'worldbook-inventory-mismatch'
  /** A stored entry has no matching release, kind, name or images in the Ledger. */
  | 'entity-inventory-mismatch';

/** Ownership facts without the books' names. */
type OwnershipFacts = Readonly<{ candidates: number; reasons: readonly string[] }>;

function ownershipFacts(notices: readonly WorkshopTavernSnapshotKnownNoticeV1[]): OwnershipFacts {
  const evidence = notices.flatMap(({ ownership }) => ownership ?? []);
  return {
    candidates: evidence.reduce((total, item) => total + item.candidates.length + item.omittedCandidateCount, 0),
    reasons: [...new Set(evidence.flatMap(({ candidates }) => candidates.flatMap(({ reasons }) => reasons)))],
  };
}

export class WorkshopTavernRuntimeEntitiesInvalidError extends Error {
  readonly _tag = 'WorkshopTavernRuntimeEntitiesInvalidError';

  constructor(
    readonly reason: RuntimeEntitiesInvalidReason,
    readonly ownership?: OwnershipFacts,
    /** Set when the book this reason rejects is the one the card's directories are filtered with. */
    readonly directories?: WorkshopDirectories,
    options?: ErrorOptions,
  ) {
    super('Workshop Tavern runtime entities are invalid', options);
    this.name = 'WorkshopTavernRuntimeEntitiesInvalidError';
  }
}

/** The shared assessment of a card whose controllers read this runtime, with the text it filters. */
export type WorkshopDirectories = DirectoryInjectionStatus & Readonly<{
  resolutions: Readonly<Record<WorkshopDirectory, DirectoryState<{ text: string }>>>;
  /**
   * The unfiltered entries a read can answer with as they are. The signed controllers show their own notice, in the
   * browser's language, whenever a read returns nothing, so an explained failure must return the text they would read.
   */
  originals: Readonly<Partial<Record<WorkshopDirectory, string>>>;
}>;

export type WorkshopTavernRuntimeContent = Readonly<{
  binding: Readonly<{ characterId: string; primary: string | null; additional: readonly string[] }>;
  entities: readonly WorkshopRuntimeEntity[];
  /** Only enabled entries supply candidates or World Info scan keys. */
  builtins: ReadonlyMap<number, BuiltinCharacter>;
  /** Absent for a card without the signed controllers, which reads its own directories. */
  directories?: WorkshopDirectories;
  worldbookNames: readonly string[];
}>;

/**
 * What this Tavern session uses, read through one session scope. Interrupting
 * the read closes the scope, which aborts its HTTP reads; a legacy bridge that
 * cannot abort a pending call is no longer waited for, and no later read starts.
 */
export function readWorkshopTavernRuntimeContent(
  adapter: WorkshopTavernAdapter,
): Effect.Effect<WorkshopTavernRuntimeContent, unknown> {
  return Effect.acquireUseRelease(
    // Runtime content describes what this Tavern session uses, not durable proof.
    Effect.try({ try: () => adapter.createReadScope({ freshness: 'session' }), catch: (error) => error }),
    readRuntimeContent,
    (reader) => Effect.sync(() => reader.close()),
  );
}

const readRuntimeContent = Effect.fn('tavern.runtime-content.read')(function* (
  reader: ReturnType<WorkshopTavernAdapter['createReadScope']>,
): Effect.fn.Return<WorkshopTavernRuntimeContent, unknown> {
  const scan = yield* reader.scanOwnership();
  const ownership = inspectManagedWorldbook(scan);
  const { managed } = ownership;
  const primary = scan.bindings.primary === null || isPrimaryWorldbookMissing(scan, managed?.name)
    ? null
    : yield* readCharacterWorldbook(reader, scan.bindings.primary, managed?.name);
  const unusable = ownership.ownershipBlocked ? 'ownership-ambiguous'
    : managed !== null && !managed.bound ? 'managed-worldbook-unbound' : null;
  if (unusable !== null) {
    return yield* Effect.fail(new WorkshopTavernRuntimeEntitiesInvalidError(
      unusable,
      ownershipFacts(ownership.diagnostics),
      resolveDirectories(registeredCardByName(scan.cardName)?.coreVersion, primary, ownership),
    ));
  }
  const worldbook = managed === null ? null : yield* reader.readWorldbook(managed.name, { observationOnly: true });
  const inventory = managed === null ? null : inventoryMaps(managed.ledger);
  if (worldbook !== null && inventory !== null && !inspectWorldbookInventory(worldbook, inventory).exact) {
    return yield* Effect.fail(new WorkshopTavernRuntimeEntitiesInvalidError('worldbook-inventory-mismatch'));
  }
  return projectRuntimeContent(scan, primary, managed, worldbook, inventory);
}, thrownAsFailure);

function capturedPrimary(state: CapturedWorkshopTavernState, managed: ManagedWorldbook | null) {
  const name = state.bindings.primary;
  return name === null || isPrimaryWorldbookMissing(state, managed?.name) ? null : findWorldbook(state, name) ?? null;
}

/** Evidence for a fresh session read only. The page may have read durable books instead of the live session. */
export function capturedContentStatus(
  { state, managedWorldbook: managed, blocked, snapshot }: Pick<CaptureRecord, 'state' | 'managedWorldbook' | 'blocked' | 'snapshot'>,
) {
  const passesChecks = !blocked && !snapshot.diagnostics.some(({ code }) => code === 'installation-recovery-required');
  return {
    passesChecks,
    worldbookNames: state.worldbooks.map(({ name }) => name),
    directories: passesChecks
      ? resolveDirectories(registeredCardByName(state.cardName)?.coreVersion, capturedPrimary(state, managed), { managed, ownershipBlocked: false })
      : undefined,
  };
}

/** Projects verified captured bytes without opening another host read scope. */
export function projectWorkshopTavernRuntimeContent(
  { state, managedWorldbook: managed, inventory }: Pick<CaptureRecord, 'state' | 'managedWorldbook' | 'inventory'>,
): WorkshopTavernRuntimeContent {
  const worldbook = managed === null ? null : findWorldbook(state, managed.name);
  return projectRuntimeContent(state, capturedPrimary(state, managed), managed, worldbook ?? null, inventory);
}

/** Directory filters need only membership. Chat also needs the enabled entries' scan keys. */
function collectEnabledBuiltins(
  enabled: Map<number, BuiltinCharacter> | Set<number>,
  coreVersion: string | undefined,
  primary: WorkshopTavernWorldbookProjection | null,
  managed: ManagedWorldbook | null,
): void {
  for (const entry of primary?.entries ?? []) {
    if (!entry.enabled) continue;
    if (enabled instanceof Set) enabled.add(entry.uid);
    else enabled.set(entry.uid, { primaryKeys: entry.strategy.keys });
  }
  if (coreVersion === undefined) return;
  const installed = new Set(effectiveBuiltinDlcs(coreVersion, managed?.ledger));
  for (const bundle of cardBundles(coreVersion)) {
    if (!installed.has(bundle.packageId)) for (const uid of bundle.uids) enabled.delete(uid);
  }
}

function projectRuntimeContent(
  { characterId, bindings, cardName }: Pick<WorkshopTavernOwnershipScan, 'characterId' | 'bindings' | 'cardName'>,
  primary: WorkshopTavernWorldbookProjection | null,
  managed: ManagedWorldbook | null,
  worldbook: WorkshopTavernWorldbookProjection | null,
  inventoryIndex: ReturnType<typeof inventoryMaps> | null,
): WorkshopTavernRuntimeContent {
  const binding = { characterId, ...bindings };
  const coreVersion = registeredCardByName(cardName)?.coreVersion;
  const builtins = new Map<number, BuiltinCharacter>();
  collectEnabledBuiltins(builtins, coreVersion, primary, managed);
  const directories = resolveDirectories(coreVersion, primary, { managed, ownershipBlocked: false }, builtins);
  const worldbookNames = [
    ...(primary === null ? [] : [primary.name]),
    ...(managed === null ? [] : [managed.name]),
  ];
  if (!managed) {
    return { binding, entities: [], ...(directories && { directories }), builtins, worldbookNames };
  }
  for (const { builtinCharacter, target, kind, images } of managed.ledger.replacements ?? []) {
    const uid = builtinCharacter?.uid ?? bundleUid(target.packageId, target.entryId);
    if (uid === undefined) continue;
    const enabled = builtins.get(uid);
    if (!enabled) continue;
    const displayName = images?.length && primary?.entries.find(entry => entry.uid === uid)?.name;
    builtins.set(uid, {
      ...enabled,
      ...(builtinCharacter?.injection && { injection: builtinCharacter.injection }),
      ...(displayName && images && (kind === 'worldbook' || kind === 'character')
        && { replacementImages: { kind, displayName: workshopWorldbookTitle(displayName), images } }),
    });
  }
  // The runtime reader validates these; successful apply already verified its capture.
  const { entries, releases } = inventoryIndex!;
  const entities: WorkshopRuntimeEntity[] = [];
  for (const entry of worldbook!.entries) {
    if (!entry.enabled || isControlEntry(entry)) continue;
    const identity = projectedWorldbookIdentity(entry, inventoryIndex!);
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
      throw new WorkshopTavernRuntimeEntitiesInvalidError('entity-inventory-mismatch');
    }
    entities.push(Object.freeze({
      packageId: identity.packageId,
      packageDisplayName: release.displayName,
      version: identity.version,
      entryId: identity.entryId,
      kind: inventory.kind,
      displayName: inventory.displayName,
      primaryKeys: entry.strategy.keys,
      worldbookName: worldbook!.name,
      uid: entry.uid,
      images: inventory.images,
      ...(inventory.kind === 'character' && inventory.injection !== undefined && { injection: inventory.injection }),
    }));
  }
  entities.sort(compareWorkshopEntryIdentity);
  return {
    binding,
    entities: Object.freeze(entities),
    ...(directories && { directories }),
    builtins,
    worldbookNames,
  };
}

/**
 * The text a controller's own fallback read would put in the prompt. That read finds the entry by its title alone, so
 * an entry reused under the directory's UID is not it. Undefined when the book has no single such entry, or when its
 * text needs the template engine, macros or decorators: only the controller can evaluate those.
 */
function originalDirectory(kind: WorkshopDirectory, primary: WorkshopTavernWorldbookProjection | null): string | undefined {
  const title = workshopDirectoryController.names[kind];
  const entries = primary?.entries.filter(({ name }) => name.includes(title)) ?? [];
  const content = entries.length === 1 ? entries[0]!.content : undefined;
  return content === undefined || /<%|\{\{|^@@/u.test(content) ? undefined : content;
}

/** What the signed controllers' directory reads return, by the assessment Preview shares. */
function resolveDirectories(
  coreVersion: string | undefined,
  primary: WorkshopTavernWorldbookProjection | null,
  { managed, ownershipBlocked }: Pick<ReturnType<typeof inspectManagedWorldbook>, 'managed' | 'ownershipBlocked'>,
  builtins?: ReadonlyMap<number, BuiltinCharacter>,
): WorkshopDirectories | undefined {
  const injection = assessDirectoryInjection({
    coreVersion, primary,
    workshopBook: ownershipBlocked ? 'ambiguous' : !managed ? 'missing' : managed.bound ? 'linked' : 'unlinked',
    replacements: managed?.ledger.replacements ?? [],
  });
  if (!injection) return undefined;
  const { directories, ...status } = injection;
  const originals: Partial<Record<WorkshopDirectory, string>> = {};
  let enabled: ReadonlyMap<number, BuiltinCharacter> | Set<number> | undefined = builtins;
  const resolve = (kind: WorkshopDirectory) => {
    const directory = directories[kind];
    if (!('filter' in directory)) {
      const original = originalDirectory(kind, primary);
      if (original !== undefined) originals[kind] = original;
      return directory;
    }
    if (!enabled) {
      enabled = new Set<number>();
      collectEnabledBuiltins(enabled, coreVersion, primary, managed);
    }
    const { filter, ...state } = directory;
    return { ...state, text: filter(enabled) };
  };
  return { ...status, originals, resolutions: {
    factions: resolve('factions'), characters: resolve('characters'), immortalCharacters: resolve('immortalCharacters'),
  } };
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
  'bindings' | 'cardName' | 'regexes' | 'scriptTrees' | 'scriptIds' | 'externalRegexes'
  | 'unusableItems' | 'coverage' | 'environment'
> & Readonly<{
  worldbooks: readonly Pick<WorkshopTavernWorldbookProjection, 'name' | 'entries'>[];
}>;

export function createSnapshotProjection(
  state: SnapshotProjectionState,
  managed: Pick<ManagedWorldbook, 'name' | 'ledger'> | null,
  inventory: ReturnType<typeof inventoryMaps> | null,
  snapshotId: string,
  sources: Map<string, Source>,
  createOpaqueId: () => string,
  diagnostics: readonly WorkshopTavernSnapshot['diagnostics'][number][],
  scriptIndex = indexScripts(state, inventory),
): WorkshopTavernSnapshot {
  const worldbookEntries: WorkshopTavernSnapshot['worldbookEntries'][number][] = [];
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
        const identity = projectedWorldbookIdentity(entry, inventory);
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
      ? projectedRegexIdentity(regex, inventory)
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

  const scripts = scriptIndex.topLevel.map(({ script, managed }) => ({
    sourceId: appendSource(sources, createOpaqueId, {
      kind: 'script',
      scriptId: script.id,
    }),
    managed,
    script,
  }));

  return {
    snapshotId,
    cardName: state.cardName,
    installation: managed
      ? toWorkshopTavernInstallationSummary(managed.ledger)
      : null,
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
