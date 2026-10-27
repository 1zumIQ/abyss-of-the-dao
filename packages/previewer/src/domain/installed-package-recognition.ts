import { compareUtf16CodeUnits } from '@daoyuan/schema/text';

import type { LocalSnapshotV1 } from './local-snapshot';
import {
  safeParsePackageReleaseMarker,
  type PackageReleaseMarkerIdentity,
} from './package-release-marker';
import type { VerifiedPinnedRegistryIndexV1 } from './pinned-registry';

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
  kind: 'worldbook' | 'regex' | 'script';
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

type RegistryReleaseRecognitionFact = Readonly<{
  packageAvailability: 'available' | 'withdrawn';
  releaseAvailability: 'available' | 'yanked' | null;
  artifactSha256: string;
}>;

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

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readLocalSourceArrays(snapshot: LocalSnapshotV1): Readonly<{
  worldbooks: readonly unknown[];
  regexes: readonly unknown[];
}> {
  const data = snapshot.raw.data;
  if (!isRecord(data)) throw new TypeError('LocalSnapshot data projection invariant failed');
  const characterBook = data.character_book;
  const extensions = data.extensions;
  if (!isRecord(characterBook) || !isRecord(extensions)) {
    throw new TypeError('LocalSnapshot entry-container invariant failed');
  }
  const worldbooks = characterBook.entries;
  const regexes = extensions.regex_scripts;
  if (!Array.isArray(worldbooks) || !Array.isArray(regexes)) {
    throw new TypeError('LocalSnapshot entry-array invariant failed');
  }
  return { worldbooks, regexes };
}

function readMarkerText(
  value: unknown,
  field: 'comment' | 'scriptName',
): string | null {
  if (!isRecord(value) || !Object.hasOwn(value, field)) return null;
  return typeof value[field] === 'string' ? value[field] : null;
}

function readManagedObservation(
  snapshot: LocalSnapshotV1,
  kind: MarkerSourceKind,
  sourceIndex: number,
): MarkerObservation | null {
  const worldbookSource = kind === 'worldbook' ? snapshot.tavern?.worldbookSources[sourceIndex] : undefined;
  const regexSource = kind === 'regex' ? snapshot.tavern?.regexSources[sourceIndex] : undefined;
  const scriptSource = kind === 'script' ? snapshot.tavern?.scriptSources[sourceIndex] : undefined;
  const source = worldbookSource ?? regexSource ?? scriptSource;
  if (source?.managed === undefined || source.managed === null) return null;
  const managed = source.managed;

  const diagnosticCodes: InstalledPackageReleaseRecognitionDiagnosticCode[] = [];
  if (kind === 'worldbook'
    ? worldbookSource?.source !== 'managed-additional'
      || (managed.kind !== 'worldbook' && managed.kind !== 'character')
    : managed.kind !== kind) {
    diagnosticCodes.push('PACKAGE_RELEASE_ENTRY_SOURCE_CONTRADICTION');
  }
  const installedPackages = snapshot.tavern?.installation?.packages.filter(
    ({ packageId }) => packageId === managed.packageId,
  ) ?? [];
  const installed = installedPackages[0];
  if (installedPackages.length !== 1 || installed?.version !== managed.version) {
    diagnosticCodes.push('PACKAGE_RELEASE_PACKAGE_CONTRADICTION');
  }
  if (installed !== undefined) {
    if (installed.artifactSha256 !== managed.artifactSha256) {
      diagnosticCodes.push('PACKAGE_RELEASE_ARTIFACT_MISMATCH');
    }
    const entries = installed.entries.filter(({ entryId }) => entryId === managed.entryId);
    if (entries.length !== 1) {
      diagnosticCodes.push('PACKAGE_RELEASE_ENTRY_CONTRADICTION');
    } else if (entries[0]!.kind !== managed.kind
      || (kind === 'regex' && (entries[0]!.kind !== 'regex'
        || entries[0]!.regexId !== regexSource?.managed?.regexId
        || entries[0]!.regexId !== snapshot.projection.regexes[sourceIndex]?.locator?.sourceId))
      || (kind === 'script' && (entries[0]!.kind !== 'script'
        || entries[0]!.scriptId !== scriptSource?.managed?.scriptId
        || entries[0]!.scriptId !== snapshot.projection.scripts[sourceIndex]?.locator.sourceId))) {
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
  const rawEntries = readLocalSourceArrays(snapshot);
  const observations: MarkerObservation[] = [];

  const collect = (
    kind: MarkerSourceKind,
    projections: readonly Readonly<{ sourceIndex: number }>[],
    entries: readonly unknown[],
    field: 'comment' | 'scriptName',
  ): void => {
    for (const projection of projections) {
      const managed = readManagedObservation(snapshot, kind, projection.sourceIndex);
      if (managed !== null) {
        observations.push(managed);
        continue;
      }
      const markerText = readMarkerText(entries[projection.sourceIndex], field);
      if (markerText === null) continue;
      const marker = safeParsePackageReleaseMarker(markerText);
      if (!marker.success) continue;
      observations.push(Object.freeze({
        identity: marker.data.identity,
        artifactSha256: null,
        entryId: marker.data.entryId,
        source: Object.freeze({ kind, sourceIndex: projection.sourceIndex }),
        diagnosticCodes: Object.freeze([]),
      }));
    }
  };

  collect(
    'worldbook',
    snapshot.projection.worldbooks,
    rawEntries.worldbooks,
    'comment',
  );
  collect(
    'regex',
    snapshot.projection.regexes,
    rawEntries.regexes,
    'scriptName',
  );
  // Name, code or an imported ID never prove a script; the Ledger alone does.
  for (const { sourceIndex } of snapshot.projection.scripts) {
    const managed = readManagedObservation(snapshot, 'script', sourceIndex);
    if (managed !== null) observations.push(managed);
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

function createRegistryReleaseKey(packageId: string, version: string): string {
  return `${packageId}\u0000${version}`;
}

const sourceKindOrder = { worldbook: 0, regex: 1, script: 2 } as const;

function compareSources(
  left: InstalledPackageMarkerSourceV1,
  right: InstalledPackageMarkerSourceV1,
): number {
  return sourceKindOrder[left.kind] - sourceKindOrder[right.kind]
    || left.sourceIndex - right.sourceIndex;
}

/** The source kind an installed entry of this kind is observed in. */
export function installedEntrySourceKindV1(
  kind: 'worldbook' | 'character' | 'regex' | 'script',
): InstalledPackageMarkerSourceV1['kind'] {
  return kind === 'character' ? 'worldbook' : kind;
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

function createRegistryReleaseLookup(
  index: VerifiedPinnedRegistryIndexV1['current'],
): ReadonlyMap<string, RegistryReleaseRecognitionFact> {
  const lookup = new Map<string, RegistryReleaseRecognitionFact>();
  for (const registryPackage of index.packages) {
    if (registryPackage.availability === 'withdrawn') {
      for (const release of registryPackage.releases) {
        lookup.set(
          createRegistryReleaseKey(registryPackage.packageId, release.version),
          Object.freeze({
            packageAvailability: 'withdrawn',
            releaseAvailability: null,
            artifactSha256: release.artifact.sha256,
          }),
        );
      }
      continue;
    }
    for (const release of registryPackage.releases) {
      lookup.set(
        createRegistryReleaseKey(registryPackage.packageId, release.version),
        Object.freeze({
          packageAvailability: 'available',
          releaseAvailability: release.availability,
          artifactSha256: release.artifact.sha256,
        }),
      );
    }
  }
  return lookup;
}

function classifyRecognitionState(
  identity: ObservedPackageReleaseIdentity,
  observedArtifactSha256s: ReadonlySet<string>,
  registryReleaseLookup: ReadonlyMap<string, RegistryReleaseRecognitionFact>,
): RecognitionState {
  const registryRelease = registryReleaseLookup.get(createRegistryReleaseKey(
    identity.packageId,
    identity.version,
  ));
  if (!registryRelease) {
    return Object.freeze({
      status: 'not-in-snapshot',
      artifactSha256: null,
      analysisMode: 'unavailable',
      entryVerification: 'unavailable',
    });
  }

  const { artifactSha256 } = registryRelease;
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

  if (registryRelease.packageAvailability === 'withdrawn') {
    return Object.freeze({
      status: 'withdrawn',
      artifactSha256,
      analysisMode: 'history-diagnostic-only',
      entryVerification: 'unverified-withdrawn',
    });
  }
  if (registryRelease.releaseAvailability === 'yanked') {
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
  ledgerPackageIds: ReadonlySet<string>,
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

  const installedEntries = new Map(installed.entries.map((entry) => (
    [entry.entryId, entry] as const
  )));
  if (installedEntries.size !== installed.entries.length) return false;

  const recognizedEntryIds = new Set<string>();
  return recognized.entries.every((claim) => {
    if (recognizedEntryIds.has(claim.entryId)) return false;
    recognizedEntryIds.add(claim.entryId);
    const entry = installedEntries.get(claim.entryId);
    const source = claim.sources[0];
    if (
      entry === undefined
      || claim.sources.length !== 1
      || source === undefined
      || source.kind !== installedEntrySourceKindV1(entry.kind)
    ) {
      return false;
    }
    if (source.kind === 'worldbook') {
      return snapshot.projection.worldbooks[source.sourceIndex] !== undefined;
    }
    if (source.kind === 'script') {
      return entry.kind === 'script'
        && snapshot.projection.scripts[source.sourceIndex]?.locator.sourceId === entry.scriptId;
    }
    const projection = snapshot.projection.regexes[source.sourceIndex];
    return entry.kind === 'regex'
      && projection?.locator?.sourceId === entry.regexId;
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
  const physicalReleases = recognition.releases.filter(
    ({ packageId }) => packageId === installed.packageId,
  );
  if (physicalReleases.length !== 1) return false;
  const recognized = physicalReleases[0]!;
  return recognized.entries.length === installed.entries.length
    && isRecognizedReleaseCoveredByLedgerPackage(
      snapshot,
      installed,
      recognized,
    );
}

/**
 * Proves that every recognized physical release and entry is covered by one
 * exact current Ledger package identity. Ledger packages with no physical
 * identity are intentionally allowed so verified recovery can restore them.
 */
export function isWorkshopTavernRecognizedInventoryCoveredByLedgerV1(
  snapshot: LocalSnapshotV1,
  recognition: InstalledPackageRecognitionV1,
): boolean {
  const installedPackages = snapshot.tavern?.installation?.packages;
  if (installedPackages === undefined || installedPackages === null) {
    return false;
  }
  const installedByPackageId = new Map(installedPackages.map((installed) => (
    [installed.packageId, installed] as const
  )));
  if (installedByPackageId.size !== installedPackages.length) return false;
  return recognition.releases.every((recognized) => {
    const installed = installedByPackageId.get(recognized.packageId);
    return installed !== undefined
      && isRecognizedReleaseCoveredByLedgerPackage(
        snapshot,
        installed,
        recognized,
      );
  });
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
  const index = pinnedIndex.current;
  const observations = collectMarkerObservations(snapshot);
  const registryReleaseLookup = createRegistryReleaseLookup(index);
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
  addCrossGroupContradictions(
    groups,
    new Set(snapshot.tavern?.installation?.packages.map(
      ({ packageId }) => packageId,
    ) ?? []),
  );

  const releases = groups.map((group): InstalledPackageReleaseRecognitionV1 => {
    const state = classifyRecognitionState(
      group.identity,
      group.artifactSha256s,
      registryReleaseLookup,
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
