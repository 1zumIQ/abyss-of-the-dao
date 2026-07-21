import {
  createLocalPreviewDiffV1,
  createLocalPreviewProposalStateV1,
  deepFreezeLocalPreviewValue,
  evaluateLocalPreviewVerdictV1,
  migrateLocalPreviewExactReleaseV1,
  type HydratedReleaseDocumentClosureV1,
  type LocalPreviewActualStateV1,
  type LocalPreviewDiffV1,
  type LocalPreviewNoVerdictReason,
  type LocalPreviewProposalStateV1,
  type LocalPreviewProposedPackageV1,
  type LocalPreviewVerdictResultV1,
  type VerifiedPinnedRegistryIndexV1,
} from '@/modules/local-preview/domain';

import {
  localPreviewProjectionSchemaV1,
  type LocalPreviewProjectionV1,
} from './contracts';
import { createLocalPreviewDiagnosticOverlayViewModelV1 } from './diagnostic-overlay';
import { createLocalPreviewGraphViewModelV1 } from './graph';
import { freezeLocalPreviewViewModel } from './shared';
import { createLocalPreviewUnifiedDiffViewModelV1 } from './unified-diff';

export type LocalPreviewDirectPackageIntentV1 = Readonly<{
  operation: 'add-unlocked' | 'pin' | 'remove';
  version: string | null;
}>;

export type LocalPreviewProjectionInputV1 = Readonly<{
  registryIndex: VerifiedPinnedRegistryIndexV1 | null;
  actual: LocalPreviewActualStateV1 | null;
  closure: HydratedReleaseDocumentClosureV1 | null;
  packageIntents: ReadonlyMap<string, LocalPreviewDirectPackageIntentV1>;
  sessionRevision: number;
  checking: boolean;
  readOnly: boolean;
  missingActualReason: 'pending-card-context' | 'network-incomplete';
}>;

function compareBinaryText(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function packageType(packageId: string): 'dlc' | 'mod' {
  return packageId.startsWith('dlc:') ? 'dlc' : 'mod';
}

function releaseKey(packageId: string, version: string): string {
  return `${packageId}\u0000${version}`;
}

function proposedPackageForPin(
  current: LocalPreviewProposedPackageV1 | null,
  packageId: string,
  version: string,
  registryIndex: VerifiedPinnedRegistryIndexV1,
  closure: HydratedReleaseDocumentClosureV1 | null,
  actualPackageIds: ReadonlySet<string>,
): LocalPreviewProposedPackageV1 {
  const registryPackage = registryIndex.wire.packages.find(
    (candidate) => candidate.packageId === packageId,
  );
  if (
    !registryPackage
    || registryPackage.availability !== 'available'
  ) {
    throw new TypeError('Direct package intent does not exist in the pinned Registry Index');
  }
  const release = registryPackage.releases.find(
    (candidate) => candidate.version === version,
  );
  if (!release) {
    throw new TypeError('Direct package intent does not exist in the pinned Registry Index');
  }

  const hydrated = closure?.releases.find((candidate) => (
    candidate.packageId === packageId && candidate.version === version
  ));
  const artifactSha256 = release.artifact.sha256;
  const provenance = actualPackageIds.has(packageId) ? 'actual' as const : 'user' as const;
  if (hydrated) {
    const migrated = migrateLocalPreviewExactReleaseV1(current, {
      packageId,
      packageType: packageType(packageId),
      version,
      artifactSha256,
      entries: Object.entries(hydrated.document.entries).map(([entryId, entry]) => ({
        entryId,
        kind: entry.type,
        defaultEnabled: entry.defaultEnabled,
      })),
    });
    return Object.freeze({
      ...migrated,
      availability: release.availability,
      provenance,
    });
  }

  return Object.freeze({
    kind: 'package',
    id: packageId,
    packageType: packageType(packageId),
    version,
    artifactSha256,
    availability: release.availability,
    enabled: current?.enabled ?? true,
    // Until the exact ReleaseDocument is verified, retain only already known
    // switches. This prevents a version choice from inventing entry defaults.
    entries: current?.entries ?? Object.freeze([]),
    provenance,
  });
}

function createDirectProposalState(
  input: LocalPreviewProjectionInputV1,
): LocalPreviewProposalStateV1 {
  const base = createLocalPreviewProposalStateV1(input.actual);
  const actualPackageIds = new Set(input.actual?.packages.map(({ id }) => id) ?? []);
  const packagesById = new Map(base.packages.map((pkg) => [pkg.id, pkg] as const));
  const hardPins: Array<Readonly<{ packageId: string; version: string }>> = [];
  const hardExclusions: string[] = [];

  for (const [packageId, intent] of [...input.packageIntents]
    .sort(([left], [right]) => compareBinaryText(left, right))) {
    if (intent.operation === 'remove') {
      packagesById.delete(packageId);
      hardExclusions.push(packageId);
      continue;
    }
    if (intent.operation === 'pin') {
      if (intent.version === null || input.registryIndex === null) {
        throw new TypeError('An exact package intent requires the pinned Registry Index');
      }
      packagesById.set(packageId, proposedPackageForPin(
        packagesById.get(packageId) ?? null,
        packageId,
        intent.version,
        input.registryIndex,
        input.closure,
        actualPackageIds,
      ));
      hardPins.push({ packageId, version: intent.version });
      continue;
    }
    if (!packagesById.has(packageId)) {
      packagesById.set(packageId, Object.freeze({
        kind: 'package',
        id: packageId,
        packageType: packageType(packageId),
        version: null,
        artifactSha256: null,
        availability: 'unresolved',
        enabled: true,
        entries: Object.freeze([]),
        provenance: 'user',
      }));
    }
  }

  return deepFreezeLocalPreviewValue({
    actual: input.actual,
    components: base.components,
    packages: [...packagesById.values()].sort((left, right) => (
      compareBinaryText(left.id, right.id)
    )),
    hardPins,
    hardExclusions,
    resolution: {
      status: 'unchecked',
      diagnosticCodes: [],
      incompleteReason: null,
    },
    sessionRevision: input.sessionRevision,
    usedActionIds: [],
    undoStack: [],
  }) as LocalPreviewProposalStateV1;
}

/**
 * Entry changes are meaningful only after the proposed exact release document
 * has been authenticated. Package removal and unresolved selection therefore
 * stay package-level in this no-resolver milestone.
 */
function removeUnverifiedEntryChanges(
  diff: LocalPreviewDiffV1,
  closure: HydratedReleaseDocumentClosureV1 | null,
): LocalPreviewDiffV1 {
  const hydrated = new Set((closure?.releases ?? []).map(({ packageId, version }) => (
    releaseKey(packageId, version)
  )));
  const nodes = diff.nodes.map((node) => {
    if (
      node.kind !== 'package'
      || node.change === 'unchanged'
      || (
        node.afterVersion !== null
        && hydrated.has(releaseKey(node.id, node.afterVersion))
      )
    ) {
      return node;
    }
    return Object.freeze({ ...node, entries: Object.freeze([]) });
  });
  return deepFreezeLocalPreviewValue({
    nodes,
    summary: {
      ...diff.summary,
      changedEntries: nodes.reduce((count, node) => count + node.entries.filter(
        ({ change }) => change !== 'unchanged',
      ).length, 0),
    },
  }) as LocalPreviewDiffV1;
}

function noResolverVerdict(
  state: LocalPreviewProposalStateV1,
  input: Pick<
    LocalPreviewProjectionInputV1,
    'checking' | 'readOnly' | 'missingActualReason'
  >,
): LocalPreviewVerdictResultV1 {
  if (input.checking) {
    return evaluateLocalPreviewVerdictV1({
      state,
      phase: 'checking',
      closureComplete: false,
    });
  }
  if (input.readOnly) {
    return evaluateLocalPreviewVerdictV1({
      state,
      phase: 'snapshot-expired',
      closureComplete: false,
    });
  }
  if (
    state.actual === null
    && input.missingActualReason === 'network-incomplete'
  ) {
    return evaluateLocalPreviewVerdictV1({
      state,
      phase: 'network-incomplete',
      closureComplete: false,
    });
  }
  if (
    state.actual === null
    || state.actual.cardContext === 'unsupported-card'
    || state.actual.diagnostics.some(({ code }) => (
      code === 'PACKAGE_RELEASE_NOT_IN_SNAPSHOT'
    ))
  ) {
    return evaluateLocalPreviewVerdictV1({
      state,
      phase: 'complete',
      closureComplete: false,
    });
  }
  return evaluateLocalPreviewVerdictV1({
    state,
    phase: 'resolution-incomplete',
    closureComplete: false,
  });
}

function assembleProjection(
  kind: LocalPreviewProjectionV1['kind'],
  state: LocalPreviewProposalStateV1,
  diff: LocalPreviewDiffV1,
  verdict: LocalPreviewVerdictResultV1,
  registryIndex: VerifiedPinnedRegistryIndexV1 | null,
): LocalPreviewProjectionV1 {
  const graph = createLocalPreviewGraphViewModelV1({
    state,
    diff,
    verdict,
    registryIndex,
  });
  const projection = localPreviewProjectionSchemaV1.parse({
    kind,
    graph,
    diff: createLocalPreviewUnifiedDiffViewModelV1({ diff, graph }),
    overlay: createLocalPreviewDiagnosticOverlayViewModelV1({ graph, verdict }),
  });
  return freezeLocalPreviewViewModel(projection) as LocalPreviewProjectionV1;
}

export function createLocalPreviewProjectionV1(
  input: LocalPreviewProjectionInputV1,
): LocalPreviewProjectionV1 {
  const state = createDirectProposalState(input);
  const diff = removeUnverifiedEntryChanges(
    createLocalPreviewDiffV1(state),
    input.closure,
  );
  const kind: LocalPreviewProjectionV1['kind'] = input.packageIntents.size > 0
    ? 'intent-overlay'
    : input.actual === null
      ? 'empty'
      : 'actual-only';
  return assembleProjection(
    kind,
    state,
    diff,
    noResolverVerdict(state, input),
    input.registryIndex,
  );
}

export function createEmptyLocalPreviewProjectionV1(
  reason: LocalPreviewNoVerdictReason = 'pending-card-context',
): LocalPreviewProjectionV1 {
  const state = createLocalPreviewProposalStateV1();
  const verdict: LocalPreviewVerdictResultV1 = Object.freeze({
    status: 'no-verdict',
    verdict: null,
    reason,
    diagnosticCodes: Object.freeze([]),
  });
  return assembleProjection(
    'empty',
    state,
    createLocalPreviewDiffV1(state),
    verdict,
    null,
  );
}
