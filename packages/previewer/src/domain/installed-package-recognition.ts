import { workshopEntryPatchTargetKey } from '@daoyuan/domain/entry-patch';
import { workshopTavernReleaseCoordinateKeyV1 } from '@daoyuan/domain/tavern';
import type { WorkshopInstallableEntryKind } from '@daoyuan/domain/entry-content/facts';
import { compareUtf16CodeUnits } from '@daoyuan/schema/text';

import { isRecord } from './bounded-json';
import {
  PREVIEWER_ENTRY_SOURCES,
  ledgerRegexEntry,
  previewerEntryKind,
  previewerEntrySource,
  type PreviewerEntrySource,
} from './kinds';
import type { LocalSnapshotV1 } from './local-snapshot';
import {
  safeParsePackageReleaseMarker,
  type PackageReleaseMarkerIdentity,
} from './package-release-marker';
import { pinnedRegistryLookupV1, type VerifiedPinnedRegistryIndexV1 } from './pinned-registry';

export type InstalledPackageReleaseRecognitionStatus =
  | 'available'
  | 'yanked'
  | 'withdrawn'
  | 'not-in-snapshot'
  | 'artifact-mismatch';

export const installedPackageReleaseRecognitionDiagnosticCodes = [
  'PACKAGE_RELEASE_NOT_IN_SNAPSHOT',
  'PACKAGE_RELEASE_ARTIFACT_MISMATCH',
  'PACKAGE_RELEASE_PACKAGE_CONTRADICTION',
  'PACKAGE_RELEASE_ENTRY_CONTRADICTION',
  'PACKAGE_RELEASE_ENTRY_DUPLICATE',
  'PACKAGE_RELEASE_ENTRY_SOURCE_CONTRADICTION',
] as const;

export type InstalledPackageReleaseRecognitionDiagnosticCode =
  typeof installedPackageReleaseRecognitionDiagnosticCodes[number];

type InstalledPackageReleaseRecognitionDiagnostic = Readonly<{
  code: InstalledPackageReleaseRecognitionDiagnosticCode;
  effect: 'blocking' | 'no-verdict';
}>;

/**
 * Where an installed entry was observed. Worldbook and Regex entries carry a
 * marker; a script carries none, so only a captured Ledger records one.
 */
export type InstalledPackageMarkerSourceV1 = Readonly<{
  kind: PreviewerEntrySource['kind'];
  sourceIndex: number;
}>;

type InstalledPackageEntryClaimV1 = Readonly<{
  entryId: string;
  sources: readonly InstalledPackageMarkerSourceV1[];
}>;

type InstalledPackageReleaseRecognitionBaseV1 = Readonly<{
  packageId: string;
  version: string;
  artifactSha256Prefix: string;
  entries: readonly InstalledPackageEntryClaimV1[];
  diagnostics: readonly InstalledPackageReleaseRecognitionDiagnostic[];
}>;

type KnownInstalledPackageReleaseRecognitionV1 =
  | Readonly<{
    status: 'available';
    artifactSha256: string;
    analysisMode: 'full';
    entryVerification: 'release-document-required';
  }>
  | Readonly<{
    status: 'yanked';
    artifactSha256: string;
    analysisMode: 'history-diagnostic-only';
    entryVerification: 'release-document-required';
  }>
  | Readonly<{
    status: 'withdrawn';
    artifactSha256: string;
    analysisMode: 'history-diagnostic-only';
    entryVerification: 'unverified-withdrawn';
  }>;

type UnverifiedInstalledPackageReleaseRecognitionV1 = Readonly<{
  status: 'not-in-snapshot' | 'artifact-mismatch';
  artifactSha256: null;
  analysisMode: 'unavailable';
  entryVerification: 'unavailable';
}>;

export type InstalledPackageReleaseRecognitionV1 =
  InstalledPackageReleaseRecognitionBaseV1
  & (
    | KnownInstalledPackageReleaseRecognitionV1
    | UnverifiedInstalledPackageReleaseRecognitionV1
  );

export type InstalledPackageRecognitionV1 = Readonly<{
  markerCount: number;
  releases: readonly InstalledPackageReleaseRecognitionV1[];
}>;

type CapturedInstalledPackageV1 = NonNullable<
  NonNullable<LocalSnapshotV1['tavern']>['installation']
>['packages'][number];

type IndexedPackage = {
  installed: CapturedInstalledPackageV1;
  duplicate: boolean;
  /** A null value records more than one claim to the same entry. */
  entries: ReadonlyMap<string, CapturedInstalledPackageV1['entries'][number] | null>;
};
type PhysicalEntryIndex = Readonly<{
  claims: ReadonlyMap<string, InstalledPackageEntryClaimV1>;
  split: ReadonlyMap<string, string>;
}>;

type InstallationIndex = Readonly<{
  packages: ReadonlyMap<string, Readonly<IndexedPackage>>;
  replacementOwnerVersions: ReadonlyMap<string, string>;
  replacementProviders: ReadonlySet<string>;
  regexIds: ReadonlySet<string>;
  observedRegexIds: ReadonlySet<string>;
  physicalEntries(recognition: InstalledPackageReleaseRecognitionV1): PhysicalEntryIndex;
}>;

const installations = new WeakMap<LocalSnapshotV1, InstallationIndex>();

/** Recognition, recovery and planning all read the same immutable capture. */
export function capturedInstallationIndex(snapshot: LocalSnapshotV1): InstallationIndex {
  const cached = installations.get(snapshot);
  if (cached) return cached;
  const packages = new Map<string, IndexedPackage>();
  const regexIds = new Set<string>();
  for (const installed of snapshot.tavern?.installation?.packages ?? []) {
    const prior = packages.get(installed.packageId);
    if (prior) prior.duplicate = true;
    const entries = new Map<string, CapturedInstalledPackageV1['entries'][number] | null>();
    for (const entry of installed.entries) {
      entries.set(entry.entryId, entries.has(entry.entryId) ? null : entry);
      const regex = ledgerRegexEntry(entry);
      if (regex) regexIds.add(regex.regexId);
    }
    if (!prior) packages.set(installed.packageId, { installed, duplicate: false, entries });
  }
  const observedRegexIds = new Set<string>();
  if (regexIds.size > 0) {
    // An occupied ID cannot be replaced, regardless of its switch or body.
    for (const { locator } of snapshot.projection.regexes) {
      if (locator) observedRegexIds.add(locator.sourceId);
    }
  }
  const physical = new Map<InstalledPackageReleaseRecognitionV1, PhysicalEntryIndex>();
  function physicalEntries(recognition: InstalledPackageReleaseRecognitionV1) {
    const prior = physical.get(recognition);
    if (prior) return prior;
    const claims = new Map<string, InstalledPackageEntryClaimV1>();
    const split = new Map<string, string>();
    const pkg = packages.get(recognition.packageId);
    const recorded = pkg && matchesInstalledRelease(pkg.installed, recognition) ? pkg.entries : undefined;
    for (const claim of recognition.entries) {
      claims.set(claim.entryId, claim);
      const source = claim.sources.length === 1 ? claim.sources[0] : undefined;
      if (!recorded || source?.kind !== 'regex' || !snapshot.projection.regexes[source.sourceIndex]?.locator) continue;
      // Only an absent Ledger ID can have an unrecorded replacement after an interrupted apply.
      const entry = ledgerRegexEntry(recorded.get(claim.entryId));
      if (entry && !observedRegexIds.has(entry.regexId)) split.set(claim.entryId, entry.regexId);
    }
    const result = { claims, split };
    physical.set(recognition, result);
    return result;
  }
  const replacementOwnerVersions = new Map<string, string>();
  const replacementProviders = new Set<string>();
  for (const { target, ownerVersion, declarations } of snapshot.tavern?.installation?.replacements ?? []) {
    replacementOwnerVersions.set(workshopEntryPatchTargetKey(target), ownerVersion);
    for (const { packageId, version } of declarations) {
      replacementProviders.add(workshopTavernReleaseCoordinateKeyV1(packageId, version));
    }
  }
  const index = { packages, regexIds, observedRegexIds, physicalEntries, replacementOwnerVersions, replacementProviders };
  installations.set(snapshot, index);
  return index;
}

type PhysicalReleases = ReadonlyMap<string, readonly InstalledPackageReleaseRecognitionV1[]>;
const physicalReleases = new WeakMap<InstalledPackageRecognitionV1, PhysicalReleases>();

/** Interrupted upgrades can leave several physical releases of one package. */
export function recognizedReleasesByPackage(recognition: InstalledPackageRecognitionV1): PhysicalReleases {
  const cached = physicalReleases.get(recognition);
  if (cached) return cached;
  const groups = new Map<string, InstalledPackageReleaseRecognitionV1[]>();
  for (const release of recognition.releases) {
    const group = groups.get(release.packageId);
    if (group) group.push(release);
    else groups.set(release.packageId, [release]);
  }
  physicalReleases.set(recognition, groups);
  return groups;
}

/** An absent Registry release may have only a marker digest prefix. */
export function matchesInstalledRelease(
  installed: CapturedInstalledPackageV1,
  recognized: InstalledPackageReleaseRecognitionV1,
): boolean {
  return installed.packageId === recognized.packageId
    && installed.version === recognized.version
    && installed.artifactSha256.startsWith(recognized.artifactSha256Prefix)
    && (recognized.artifactSha256 === null || recognized.artifactSha256 === installed.artifactSha256);
}

type MarkerSourceKind = InstalledPackageMarkerSourceV1['kind'];

type ObservedPackageReleaseIdentity = Pick<
  PackageReleaseMarkerIdentity,
  'packageId' | 'version' | 'artifactSha256Prefix'
>;

type MarkerObservation = Readonly<{
  identity: ObservedPackageReleaseIdentity;
  artifactSha256: string | null;
  entryId: string;
  source: InstalledPackageMarkerSourceV1;
  diagnosticCodes: readonly InstalledPackageReleaseRecognitionDiagnosticCode[];
}>;

type MutableRecognitionGroup = {
  identity: ObservedPackageReleaseIdentity;
  artifactSha256s: Set<string>;
  entries: Map<string, InstalledPackageMarkerSourceV1[]>;
  diagnosticCodes: Set<InstalledPackageReleaseRecognitionDiagnosticCode>;
};

type RecognitionState =
  | KnownInstalledPackageReleaseRecognitionV1
  | UnverifiedInstalledPackageReleaseRecognitionV1;

export const installedPackageReleaseRecognitionDiagnosticEffects = {
  PACKAGE_RELEASE_NOT_IN_SNAPSHOT: 'no-verdict',
  PACKAGE_RELEASE_ARTIFACT_MISMATCH: 'blocking',
  PACKAGE_RELEASE_PACKAGE_CONTRADICTION: 'blocking',
  PACKAGE_RELEASE_ENTRY_CONTRADICTION: 'blocking',
  PACKAGE_RELEASE_ENTRY_DUPLICATE: 'blocking',
  PACKAGE_RELEASE_ENTRY_SOURCE_CONTRADICTION: 'blocking',
} as const satisfies Readonly<Record<
  InstalledPackageReleaseRecognitionDiagnosticCode,
  InstalledPackageReleaseRecognitionDiagnostic['effect']
>>;

const diagnosticOrder = new Map(
  installedPackageReleaseRecognitionDiagnosticCodes.map((code, index) => (
    [code, index] as const
  )),
);

function readMarkerText(
  value: unknown,
  field: string,
): string | null {
  if (!isRecord(value) || !Object.hasOwn(value, field)) return null;
  return typeof value[field] === 'string' ? value[field] : null;
}

function readManagedObservation(
  snapshot: LocalSnapshotV1,
  kind: MarkerSourceKind,
  sourceIndex: number,
): MarkerObservation | null {
  const observed = previewerEntrySource(kind).managed(snapshot, sourceIndex);
  if (observed === null) return null;
  const managed = observed.marker;

  const diagnosticCodes: InstalledPackageReleaseRecognitionDiagnosticCode[] = [];
  if (!observed.placed) {
    diagnosticCodes.push('PACKAGE_RELEASE_ENTRY_SOURCE_CONTRADICTION');
  }
  const indexed = capturedInstallationIndex(snapshot).packages.get(managed.packageId);
  if (!indexed || indexed.duplicate || indexed.installed.version !== managed.version) {
    diagnosticCodes.push('PACKAGE_RELEASE_PACKAGE_CONTRADICTION');
  }
  if (indexed) {
    if (indexed.installed.artifactSha256 !== managed.artifactSha256) {
      diagnosticCodes.push('PACKAGE_RELEASE_ARTIFACT_MISMATCH');
    }
    const entry = indexed.entries.get(managed.entryId);
    if (!entry) {
      diagnosticCodes.push('PACKAGE_RELEASE_ENTRY_CONTRADICTION');
    } else if (entry.kind !== managed.kind || !observed.recordedBy(entry)) {
      diagnosticCodes.push('PACKAGE_RELEASE_ENTRY_SOURCE_CONTRADICTION');
    }
  }
  return Object.freeze({
    identity: Object.freeze({
      packageId: managed.packageId,
      version: managed.version,
      artifactSha256Prefix: managed.artifactSha256.slice(0, 16),
    }),
    artifactSha256: managed.artifactSha256,
    entryId: managed.entryId,
    source: Object.freeze({ kind, sourceIndex }),
    diagnosticCodes: Object.freeze(diagnosticCodes),
  });
}

function collectMarkerObservations(snapshot: LocalSnapshotV1): readonly MarkerObservation[] {
  const observations: MarkerObservation[] = [];

  for (const source of PREVIEWER_ENTRY_SOURCES) {
    for (const projection of source.projections(snapshot)) {
      const managed = readManagedObservation(snapshot, source.kind, projection.sourceIndex);
      if (managed !== null) {
        observations.push(managed);
        continue;
      }
      // Name, code or an imported ID never prove a script; the Ledger alone does.
      if (source.markerField === null) continue;
      // A file can have a valid marker even if its physical ID is invalid.
      const markerText = projection.contentIdentity.kind === 'source-record'
        ? readMarkerText(projection.contentIdentity.value, source.markerField)
        : projection.locator?.sourceName ?? null;
      if (markerText === null) continue;
      const marker = safeParsePackageReleaseMarker(markerText);
      if (!marker.success) continue;
      observations.push(Object.freeze({
        identity: marker.data.identity,
        artifactSha256: null,
        entryId: marker.data.entryId,
        source: Object.freeze({ kind: source.kind, sourceIndex: projection.sourceIndex }),
        diagnosticCodes: Object.freeze([]),
      }));
    }
  }
  return Object.freeze(observations);
}

function createObservationKey(identity: ObservedPackageReleaseIdentity): string {
  return [
    identity.packageId,
    identity.version,
    identity.artifactSha256Prefix,
  ].join('\u0000');
}

function sourceKindOrder(kind: MarkerSourceKind): number {
  return PREVIEWER_ENTRY_SOURCES.findIndex((source) => source.kind === kind);
}

function compareSources(
  left: InstalledPackageMarkerSourceV1,
  right: InstalledPackageMarkerSourceV1,
): number {
  return sourceKindOrder(left.kind) - sourceKindOrder(right.kind)
    || left.sourceIndex - right.sourceIndex;
}

/** The source kind an installed entry of this kind is observed in. */
export function installedEntrySourceKindV1(
  kind: WorkshopInstallableEntryKind,
): InstalledPackageMarkerSourceV1['kind'] {
  return previewerEntryKind(kind).source.kind;
}

function compareGroups(
  left: MutableRecognitionGroup,
  right: MutableRecognitionGroup,
): number {
  return compareUtf16CodeUnits(left.identity.packageId, right.identity.packageId)
    || compareUtf16CodeUnits(left.identity.version, right.identity.version)
    || compareUtf16CodeUnits(
      left.identity.artifactSha256Prefix,
      right.identity.artifactSha256Prefix,
    );
}

function classifyRecognitionState(
  identity: ObservedPackageReleaseIdentity,
  observedArtifactSha256s: ReadonlySet<string>,
  index: VerifiedPinnedRegistryIndexV1,
): RecognitionState {
  const lookup = pinnedRegistryLookupV1(index.current);
  const pkg = lookup.registryPackage(identity.packageId);
  const registryRelease = pkg && lookup.release(pkg, identity.version);
  if (!registryRelease) {
    return Object.freeze({
      status: 'not-in-snapshot',
      artifactSha256: null,
      analysisMode: 'unavailable',
      entryVerification: 'unavailable',
    });
  }

  const artifactSha256 = registryRelease.artifact.sha256;
  if (
    !artifactSha256.startsWith(identity.artifactSha256Prefix)
    || [...observedArtifactSha256s].some((observed) => observed !== artifactSha256)
  ) {
    return Object.freeze({
      status: 'artifact-mismatch',
      artifactSha256: null,
      analysisMode: 'unavailable',
      entryVerification: 'unavailable',
    });
  }

  if (pkg.availability === 'withdrawn') {
    return Object.freeze({
      status: 'withdrawn',
      artifactSha256,
      analysisMode: 'history-diagnostic-only',
      entryVerification: 'unverified-withdrawn',
    });
  }
  if ('availability' in registryRelease && registryRelease.availability === 'yanked') {
    return Object.freeze({
      status: 'yanked',
      artifactSha256,
      analysisMode: 'history-diagnostic-only',
      entryVerification: 'release-document-required',
    });
  }

  return Object.freeze({
    status: 'available',
    artifactSha256,
    analysisMode: 'full',
    entryVerification: 'release-document-required',
  });
}

function addCrossGroupContradictions(
  groups: readonly MutableRecognitionGroup[],
  ledgerPackageIds: InstallationIndex['packages'],
): void {
  const groupsByPackageId = new Map<string, MutableRecognitionGroup[]>();
  const groupsByEntryId = new Map<string, Set<MutableRecognitionGroup>>();

  for (const group of groups) {
    const packageGroups = groupsByPackageId.get(group.identity.packageId) ?? [];
    packageGroups.push(group);
    groupsByPackageId.set(group.identity.packageId, packageGroups);

    for (const entryId of group.entries.keys()) {
      const entryGroups = groupsByEntryId.get(entryId) ?? new Set();
      entryGroups.add(group);
      groupsByEntryId.set(entryId, entryGroups);
    }
  }

  for (const packageGroups of groupsByPackageId.values()) {
    if (
      packageGroups.length < 2
      || ledgerPackageIds.has(packageGroups[0]!.identity.packageId)
    ) continue;
    for (const group of packageGroups) {
      group.diagnosticCodes.add('PACKAGE_RELEASE_PACKAGE_CONTRADICTION');
    }
  }
  for (const entryGroups of groupsByEntryId.values()) {
    if (entryGroups.size < 2) continue;
    for (const group of entryGroups) {
      group.diagnosticCodes.add('PACKAGE_RELEASE_ENTRY_CONTRADICTION');
    }
  }
}

function materializeEntries(
  group: MutableRecognitionGroup,
): readonly InstalledPackageEntryClaimV1[] {
  const entries = [...group.entries.entries()]
    .sort(([left], [right]) => compareUtf16CodeUnits(left, right))
    .map(([entryId, unsortedSources]) => {
      const sources = Object.freeze([...unsortedSources].sort(compareSources));
      if (sources.length > 1) {
        group.diagnosticCodes.add('PACKAGE_RELEASE_ENTRY_DUPLICATE');
      }
      if (new Set(sources.map((source) => source.kind)).size > 1) {
        group.diagnosticCodes.add('PACKAGE_RELEASE_ENTRY_SOURCE_CONTRADICTION');
      }
      return Object.freeze({ entryId, sources });
    });
  return Object.freeze(entries);
}

function materializeDiagnostics(
  codes: ReadonlySet<InstalledPackageReleaseRecognitionDiagnosticCode>,
): readonly InstalledPackageReleaseRecognitionDiagnostic[] {
  return Object.freeze([...codes]
    .sort((left, right) => diagnosticOrder.get(left)! - diagnosticOrder.get(right)!)
    .map((code) => Object.freeze({ code, effect: installedPackageReleaseRecognitionDiagnosticEffects[code] })));
}

function isRecognizedReleaseCoveredByLedgerPackage(
  snapshot: LocalSnapshotV1,
  installed: CapturedInstalledPackageV1,
  recognized: InstalledPackageReleaseRecognitionV1,
): boolean {
  if (
    recognized.packageId !== installed.packageId
    || recognized.version !== installed.version
    || recognized.artifactSha256 !== installed.artifactSha256
    || !installed.artifactSha256.startsWith(recognized.artifactSha256Prefix)
    || recognized.diagnostics.length !== 0
  ) {
    return false;
  }

  const indexed = capturedInstallationIndex(snapshot).packages.get(installed.packageId);
  if (!indexed || indexed.duplicate || indexed.entries.size !== installed.entries.length) return false;

  const recognizedEntryIds = new Set<string>();
  return recognized.entries.every((claim) => {
    if (recognizedEntryIds.has(claim.entryId)) return false;
    recognizedEntryIds.add(claim.entryId);
    const entry = indexed.entries.get(claim.entryId);
    const source = claim.sources[0];
    if (
      !entry
      || claim.sources.length !== 1
      || source === undefined
      || source.kind !== installedEntrySourceKindV1(entry.kind)
    ) {
      return false;
    }
    return previewerEntrySource(source.kind).locatesLedgerEntry(
      snapshot,
      source.sourceIndex,
      entry,
    );
  });
}

/**
 * Proves that one Ledger package still has the same complete physical identity
 * inventory. This is stricter than release recognition: missing markers or a
 * sibling physical release must not silently turn a Ledger-owned package into
 * a partial apply source.
 */
export function isWorkshopTavernLedgerPackageInventoryExactV1(
  snapshot: LocalSnapshotV1,
  installed: CapturedInstalledPackageV1,
  recognition: InstalledPackageRecognitionV1,
): boolean {
  const releases = recognizedReleasesByPackage(recognition).get(installed.packageId);
  if (releases?.length !== 1) return false;
  const recognized = releases[0]!;
  return recognized.entries.length === installed.entries.length
    && isRecognizedReleaseCoveredByLedgerPackage(
      snapshot,
      installed,
      recognized,
    );
}

/**
 * Recovers exact installed PackageRelease identities from a bounded local
 * snapshot against one already verified and session-fixed Registry Index.
 * Tavern managed identities are checked against their captured Ledger before
 * grouping. Unmanaged entries and raw JSON keep the shipped marker reader;
 * human titles and malformed marker-like strings are deliberately ignored.
 */
export function recognizeInstalledPackageReleases(
  snapshot: LocalSnapshotV1,
  pinnedIndex: VerifiedPinnedRegistryIndexV1,
): InstalledPackageRecognitionV1 {
  const observations = collectMarkerObservations(snapshot);
  const groupsByKey = new Map<string, MutableRecognitionGroup>();

  for (const observation of observations) {
    const key = createObservationKey(observation.identity);
    let group = groupsByKey.get(key);
    if (!group) {
      group = {
        identity: observation.identity,
        artifactSha256s: new Set(),
        entries: new Map(),
        diagnosticCodes: new Set(),
      };
      groupsByKey.set(key, group);
    }
    if (observation.artifactSha256 !== null) {
      group.artifactSha256s.add(observation.artifactSha256);
    }
    for (const code of observation.diagnosticCodes) group.diagnosticCodes.add(code);
    const sources = group.entries.get(observation.entryId) ?? [];
    sources.push(observation.source);
    group.entries.set(observation.entryId, sources);
  }

  const groups = [...groupsByKey.values()].sort(compareGroups);
  addCrossGroupContradictions(groups, capturedInstallationIndex(snapshot).packages);

  const releases = groups.map((group): InstalledPackageReleaseRecognitionV1 => {
    const state = classifyRecognitionState(
      group.identity,
      group.artifactSha256s,
      pinnedIndex,
    );
    if (state.status === 'not-in-snapshot') {
      group.diagnosticCodes.add('PACKAGE_RELEASE_NOT_IN_SNAPSHOT');
    } else if (state.status === 'artifact-mismatch') {
      group.diagnosticCodes.add('PACKAGE_RELEASE_ARTIFACT_MISMATCH');
    }
    const entries = materializeEntries(group);
    const diagnostics = materializeDiagnostics(group.diagnosticCodes);
    return Object.freeze({
      packageId: group.identity.packageId,
      version: group.identity.version,
      artifactSha256Prefix: group.identity.artifactSha256Prefix,
      ...state,
      entries,
      diagnostics,
    });
  });

  return Object.freeze({
    markerCount: observations.length,
    releases: Object.freeze(releases),
  });
}
