import semver from 'semver';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';

import {
  normalizeReleaseRelations,
  DAOYUAN_CORE_ID,
  type ResolutionRelation,
} from '@daoyuan/domain/resolution/historical-relations';

import { deepFreezeLocalPreviewValue } from '@daoyuan/previewer/domain/actual-state';
import {
  localPreviewResolutionRequestSchemaV1,
  localPreviewResolutionResultSchemaV1,
  type LocalPreviewResolutionDiagnosticCode,
  type LocalPreviewResolutionRequestV1,
  type LocalPreviewResolutionResultV1,
  type LocalPreviewResolvedPackageSelectionV1,
  type LocalPreviewResolverPortV1,
} from '@daoyuan/previewer/domain/proposal';
import {
  localPreviewResolutionReasonSchemaV1,
  LocalPreviewResolutionReasonSchemaVersion,
  type LocalPreviewResolutionReasonV1,
} from '@daoyuan/previewer/domain/resolution-reason';
import type { VerifiedPinnedRegistryIndexV1 } from '@daoyuan/previewer/domain/pinned-registry';
import {
  analyzeSelectedDependencyGraph,
  compareBinaryText,
  type SelectedResolutionNode,
} from '@daoyuan/domain/resolution/graph';
import type {
  RegistryAvailablePackageReleaseV6,
  RegistryAvailablePackageV6,
  RegistryIndex,
} from '@daoyuan/domain/registry/snapshot';
import { isRegistryReleaseContentSupported, registryReleaseRuntimeEntryCount } from '@daoyuan/domain/registry/snapshot';

import {
  asLocalPreviewSolverFailureError,
  LocalPreviewSolverCancelledError,
  LocalPreviewSolverFailureError,
  LocalPreviewSolverRejectionError,
  type LocalPreviewSolverKernelV1,
} from './kernel';
import {
  LocalPreviewSolverWireSchemaVersion,
  decodeLocalPreviewSolverOutputV1,
  localPreviewSolverInputSchemaV1,
  type LocalPreviewSolverInputV1,
  type LocalPreviewSolverMetricsV1,
  type LocalPreviewSolverOutputV1,
  type LocalPreviewSolverReasonV1,
} from './wire';

const DEFAULT_MAX_SOLVER_ITERATIONS = 2_000_000;
const DEFAULT_MAX_DURATION_MS = 5_000;

type AvailableRelease = Extract<
  RegistryAvailablePackageReleaseV6,
  { availability: 'available' }
>;

/**
 * One candidate as resolution reads it: its verified relations interpreted
 * for the single core. Several constraints may name one target.
 */
type CatalogVersion = Readonly<{
  versionId: number;
  version: string;
  dependencies: readonly ResolutionRelation[];
  conflicts: readonly ResolutionRelation[];
  release: AvailableRelease | null;
}>;

/** A historical release whose card-component conflict makes it uninstallable. */
type IneligibleVersion = Readonly<{
  version: string;
  componentIds: readonly string[];
}>;

type CatalogNode = Readonly<{
  nodeId: string;
  kind: 'core' | WorkshopPackageType | 'unknown-package';
  versions: readonly CatalogVersion[];
  ineligible: readonly IneligibleVersion[];
  packageRecord: RegistryAvailablePackageV6 | null;
}>;

type CompiledCatalog = Readonly<{
  packageNodes: ReadonlyMap<string, CatalogNode>;
  coreVersions: ReadonlySet<string>;
  nodeCount: number;
}>;

type CompiledSolverInput = Readonly<{
  wire: LocalPreviewSolverInputV1;
  nodes: ReadonlyMap<string, CatalogNode>;
  coreVersion: string | null;
  requestPackages: ReadonlyMap<string, LocalPreviewResolutionRequestV1['packages'][number]>;
  excludedNodeIds: ReadonlySet<string>;
  relationRanges: ReadonlyMap<string, readonly string[]>;
}>;

type LocalPreviewResolverExecutionMetricsV1 = LocalPreviewSolverMetricsV1 & Readonly<{
  wasmMemoryByteLength: number | null;
}>;

type LocalPreviewResolverDetailedResultV1 = Readonly<{
  result: LocalPreviewResolutionResultV1;
  reasons: readonly LocalPreviewResolutionReasonV1[];
  metrics: LocalPreviewResolverExecutionMetricsV1 | null;
}>;

export type LocalPreviewResolverV1 = LocalPreviewResolverPortV1 & Readonly<{
  resolveDetailed(
    request: LocalPreviewResolutionRequestV1,
  ): Promise<LocalPreviewResolverDetailedResultV1>;
  compilationMetrics(): Readonly<{
    catalogCompilations: 1;
    resolutions: number;
    catalogNodes: number;
    reachableNodes: number;
  }>;
}>;

class ResolverAdapterInputError extends Error {}

function stableStrings(values: Iterable<string>): string[] {
  return [...new Set(values)].sort(compareBinaryText);
}

function stableDiagnosticCodes(
  values: Iterable<LocalPreviewResolutionDiagnosticCode>,
): LocalPreviewResolutionDiagnosticCode[] {
  return stableStrings(values) as LocalPreviewResolutionDiagnosticCode[];
}

function relationKey(
  kind: 'dependency' | 'conflict',
  sourceNodeId: string,
  sourceVersion: string,
  targetNodeId: string,
): string {
  return `${kind}\u0000${sourceNodeId}\u0000${sourceVersion}\u0000${targetNodeId}`;
}

function createPackageCatalogNode(
  pkg: RegistryIndex['packages'][number],
): CatalogNode {
  if (pkg.availability === 'withdrawn') {
    return Object.freeze({
      nodeId: pkg.packageId,
      kind: 'unknown-package' as const,
      versions: Object.freeze([]),
      ineligible: Object.freeze([]),
      packageRecord: null,
    });
  }
  // A release of an entry-content version this reader does not know is listed
  // but never resolved, so only that release needs a newer runtime. Additions
  // and replacements both count: a release that only patches is installable.
  const releases = pkg.releases
    .filter((release): release is AvailableRelease => release.availability === 'available'
      && isRegistryReleaseContentSupported(release)
      && registryReleaseRuntimeEntryCount(release.counts) > 0)
    .sort((left, right) => semver.compare(left.version, right.version));
  const eligible: Array<Readonly<{ release: AvailableRelease; relations: ReturnType<typeof normalizeReleaseRelations> }>> = [];
  const ineligible: IneligibleVersion[] = [];
  for (const release of releases) {
    // The signed relations stay as published; only their reading changes.
    const relations = normalizeReleaseRelations(release);
    if (relations.ineligibleComponentIds.length > 0) {
      ineligible.push(Object.freeze({
        version: release.version,
        componentIds: relations.ineligibleComponentIds,
      }));
    } else {
      eligible.push({ release, relations });
    }
  }
  return Object.freeze({
    nodeId: pkg.packageId,
    kind: pkg.type,
    versions: Object.freeze(eligible.map(({ release, relations }, index) => Object.freeze({
      versionId: index + 1,
      version: release.version,
      dependencies: relations.dependencies,
      conflicts: relations.conflicts,
      release,
    }))),
    ineligible: Object.freeze(ineligible),
    packageRecord: pkg,
  });
}

function createCoreCatalogNode(coreVersion: string): CatalogNode {
  return Object.freeze({
    nodeId: DAOYUAN_CORE_ID,
    kind: 'core' as const,
    versions: Object.freeze([Object.freeze({
      versionId: 1,
      version: coreVersion,
      dependencies: Object.freeze([]),
      conflicts: Object.freeze([]),
      release: null,
    })]),
    ineligible: Object.freeze([]),
    packageRecord: null,
  });
}

function compileCatalog(index: RegistryIndex): CompiledCatalog {
  const packageNodes = new Map<string, CatalogNode>();
  for (const pkg of index.packages) {
    packageNodes.set(pkg.packageId, createPackageCatalogNode(pkg));
  }
  return Object.freeze({
    packageNodes,
    coreVersions: new Set(index.cardManifests.map(({ coreVersion }) => coreVersion)),
    nodeCount: packageNodes.size + 1,
  });
}

function unknownCatalogNode(nodeId: string): CatalogNode {
  return Object.freeze({
    nodeId,
    kind: 'unknown-package',
    versions: Object.freeze([]),
    ineligible: Object.freeze([]),
    packageRecord: null,
  });
}

function rootPackageIds(
  request: LocalPreviewResolutionRequestV1,
  excludedNodeIds: ReadonlySet<string>,
): readonly string[] {
  return request.packages
    .filter((pkg) => (
      !excludedNodeIds.has(pkg.packageId)
      && (pkg.provenance !== 'solver' || pkg.hardPin !== null)
    ))
    .map(({ packageId }) => packageId);
}

function collectReachableCatalogNodes(
  catalog: CompiledCatalog,
  coreVersion: string | null,
  request: LocalPreviewResolutionRequestV1,
  excludedNodeIds: ReadonlySet<string>,
): ReadonlyMap<string, CatalogNode> {
  const availableNode = (nodeId: string): CatalogNode => (
    nodeId === DAOYUAN_CORE_ID
      ? coreVersion === null ? unknownCatalogNode(nodeId) : createCoreCatalogNode(coreVersion)
      : catalog.packageNodes.get(nodeId) ?? unknownCatalogNode(nodeId)
  );
  const nodes = new Map<string, CatalogNode>();
  const pending = stableStrings([
    ...(coreVersion === null ? [] : [DAOYUAN_CORE_ID]),
    ...rootPackageIds(request, excludedNodeIds),
  ]);
  for (let next = 0; next < pending.length; next += 1) {
    const nodeId = pending[next]!;
    if (nodes.has(nodeId)) continue;
    const node = availableNode(nodeId);
    nodes.set(nodeId, node);
    for (const version of node.versions) {
      for (const { targetId } of [...version.dependencies, ...version.conflicts]) {
        if (!nodes.has(targetId)) pending.push(targetId);
      }
    }
  }
  return nodes;
}

function candidateIdsForRange(
  nodes: ReadonlyMap<string, CatalogNode>,
  targetNodeId: string,
  range: string,
  excludedNodeIds: ReadonlySet<string>,
  cache: Map<string, readonly number[]>,
): readonly number[] {
  if (excludedNodeIds.has(targetNodeId)) return [];
  // Many releases declare the same range on one target; the match is per pair.
  const key = `${targetNodeId}\u0000${range}`;
  const cached = cache.get(key);
  if (cached !== undefined) return cached;
  const versionIds = (nodes.get(targetNodeId)?.versions ?? [])
    .filter(({ version }) => semver.satisfies(version, range))
    .map(({ versionId }) => versionId);
  cache.set(key, versionIds);
  return versionIds;
}

/** Relations grouped by target, keeping every range in binary order. */
function rangesByTarget(relations: readonly ResolutionRelation[]): ReadonlyMap<string, readonly string[]> {
  const byTarget = new Map<string, string[]>();
  for (const { targetId, range } of relations) {
    const ranges = byTarget.get(targetId) ?? [];
    ranges.push(range);
    byTarget.set(targetId, ranges);
  }
  return new Map([...byTarget.entries()]
    .sort(([left], [right]) => compareBinaryText(left, right))
    .map(([targetId, ranges]) => [targetId, stableStrings(ranges)] as const));
}

function compileSolverInput(
  catalog: CompiledCatalog,
  request: LocalPreviewResolutionRequestV1,
  limits: Readonly<{ maxSolverIterations: number; maxDurationMs: number }>,
): CompiledSolverInput {
  if (request.coreVersion !== null && !catalog.coreVersions.has(request.coreVersion)) {
    throw new ResolverAdapterInputError('Pinned Index has no matching CardManifest');
  }
  const requestPackages = new Map(request.packages.map((pkg) => [pkg.packageId, pkg] as const));
  const excludedNodeIds = new Set(request.hardExclusions);
  const nodes = collectReachableCatalogNodes(
    catalog,
    request.coreVersion,
    request,
    excludedNodeIds,
  );

  const relationRanges = new Map<string, readonly string[]>();
  const candidateIdsByRange = new Map<string, readonly number[]>();
  const wireNodes = [...nodes.values()]
    .sort((left, right) => compareBinaryText(left.nodeId, right.nodeId))
    .map((node) => {
      const requestPackage = requestPackages.get(node.nodeId);
      const descendingCandidates = [...node.versions]
        .sort((left, right) => semver.rcompare(left.version, right.version));
      const preferredVersionIds: number[] = [];
      for (const preferredVersion of [
        requestPackage?.hardPin,
        requestPackage?.proposedVersion,
        requestPackage?.installedPreference,
      ]) {
        if (preferredVersion === null || preferredVersion === undefined) continue;
        const versionId = node.versions.find(({ version }) => version === preferredVersion)
          ?.versionId;
        if (versionId !== undefined && !preferredVersionIds.includes(versionId)) {
          preferredVersionIds.push(versionId);
        }
      }
      for (const { versionId } of descendingCandidates) {
        if (!preferredVersionIds.includes(versionId)) preferredVersionIds.push(versionId);
      }

      return {
        nodeId: node.nodeId,
        versions: node.versions.map((candidate) => {
          // Every constraint on one target must hold: a dependency admits the
          // versions all its ranges admit, a conflict rejects those any admits.
          const compileRelations = (
            kind: 'dependency' | 'conflict',
            relations: readonly ResolutionRelation[],
          ) => [...rangesByTarget(relations).entries()].map(([targetNodeId, ranges]) => {
            relationRanges.set(
              relationKey(kind, node.nodeId, candidate.version, targetNodeId),
              ranges,
            );
            const admitted = ranges.map((range) => candidateIdsForRange(
              nodes,
              targetNodeId,
              range,
              excludedNodeIds,
              candidateIdsByRange,
            ));
            const allowedVersionIds = kind === 'dependency'
              ? admitted[0]!.filter((versionId) => admitted.every((ids) => ids.includes(versionId)))
              : [...new Set(admitted.flat())].sort((left, right) => left - right);
            return { nodeId: targetNodeId, allowedVersionIds };
          });
          return {
            versionId: candidate.versionId,
            dependencies: compileRelations('dependency', candidate.dependencies),
            conflicts: compileRelations('conflict', candidate.conflicts),
          };
        }),
        preferredVersionIds,
      };
    });

  const rootRequirements = [
    ...(request.coreVersion === null ? [] : [{
      nodeId: DAOYUAN_CORE_ID,
      allowedVersionIds: nodes.get(DAOYUAN_CORE_ID)?.versions.map(({ versionId }) => versionId) ?? [],
    }]),
    ...rootPackageIds(request, excludedNodeIds).map((packageId) => {
      const pkg = requestPackages.get(packageId)!;
      const node = nodes.get(packageId);
      const pinnedVersionId = pkg.hardPin === null
        ? null
        : node?.versions.find(({ version }) => version === pkg.hardPin)?.versionId ?? null;
      return {
        nodeId: packageId,
        allowedVersionIds: pkg.hardPin === null
          ? node?.versions.map(({ versionId }) => versionId) ?? []
          : pinnedVersionId === null ? [] : [pinnedVersionId],
      };
    }),
  ].sort((left, right) => compareBinaryText(left.nodeId, right.nodeId));

  const wire = localPreviewSolverInputSchemaV1.parse({
    schemaVersion: LocalPreviewSolverWireSchemaVersion,
    rootRequirements,
    nodes: wireNodes,
    limits: {
      maxSolverIterations: limits.maxSolverIterations,
      maxDurationMs: limits.maxDurationMs,
      cancelRequested: false,
    },
  });
  return Object.freeze({
    wire,
    nodes,
    coreVersion: request.coreVersion,
    requestPackages,
    excludedNodeIds,
    relationRanges,
  });
}

function versionForId(
  compiled: CompiledSolverInput,
  nodeId: string,
  versionId: number,
): CatalogVersion {
  const version = compiled.nodes.get(nodeId)?.versions.find((candidate) => (
    candidate.versionId === versionId
  ));
  if (!version) throw new ResolverAdapterInputError('Solver returned an unknown version');
  return version;
}

function versionsForIds(
  compiled: CompiledSolverInput,
  nodeId: string,
  versionIds: readonly number[],
): string[] {
  return versionIds
    .map((versionId) => versionForId(compiled, nodeId, versionId).version)
    .sort(semver.compare);
}

function mapSolverReason(
  compiled: CompiledSolverInput,
  reason: LocalPreviewSolverReasonV1,
): LocalPreviewResolutionReasonV1 {
  if (reason.kind === 'presence') {
    return localPreviewResolutionReasonSchemaV1.parse({
      schemaVersion: LocalPreviewResolutionReasonSchemaVersion,
      kind: 'presence',
      nodeId: reason.nodeId,
      requirement: compiled.requestPackages.get(reason.nodeId)?.hardPin
        ? 'hard-pin'
        : 'presence',
      allowedVersions: versionsForIds(
        compiled,
        reason.nodeId,
        reason.allowedVersionIds,
      ),
    });
  }
  if (reason.kind === 'dependency') {
    const sourceVersions = versionsForIds(
      compiled,
      reason.sourceNodeId,
      reason.sourceVersionIds,
    );
    const ranges = stableStrings(sourceVersions.flatMap((sourceVersion) => (
      compiled.relationRanges.get(relationKey(
        'dependency',
        reason.sourceNodeId,
        sourceVersion,
        reason.targetNodeId,
      )) ?? []
    )));
    if (ranges.length === 0) {
      throw new ResolverAdapterInputError('Solver dependency reason has no domain relation');
    }
    return localPreviewResolutionReasonSchemaV1.parse({
      schemaVersion: LocalPreviewResolutionReasonSchemaVersion,
      kind: 'dependency',
      sourceNodeId: reason.sourceNodeId,
      sourceVersions,
      targetNodeId: reason.targetNodeId,
      ranges,
      allowedVersions: versionsForIds(
        compiled,
        reason.targetNodeId,
        reason.allowedVersionIds,
      ),
    });
  }
  if (reason.kind === 'conflict') {
    const sourceVersion = versionForId(
      compiled,
      reason.sourceNodeId,
      reason.sourceVersionId,
    ).version;
    const targetVersions = versionsForIds(
      compiled,
      reason.targetNodeId,
      reason.targetVersionIds,
    );
    const ranges = compiled.relationRanges.get(relationKey(
      'conflict',
      reason.sourceNodeId,
      sourceVersion,
      reason.targetNodeId,
    )) ?? [];
    // The range that rejects the named target versions, or the first.
    const range = ranges.find((candidate) => targetVersions.some((version) => (
      semver.satisfies(version, candidate)
    ))) ?? ranges[0];
    if (range === undefined) {
      throw new ResolverAdapterInputError('Solver conflict reason has no domain relation');
    }
    return localPreviewResolutionReasonSchemaV1.parse({
      schemaVersion: LocalPreviewResolutionReasonSchemaVersion,
      kind: 'conflict',
      sourceNodeId: reason.sourceNodeId,
      sourceVersion,
      targetNodeId: reason.targetNodeId,
      range,
      targetVersions,
    });
  }
  return localPreviewResolutionReasonSchemaV1.parse({
    schemaVersion: LocalPreviewResolutionReasonSchemaVersion,
    kind: 'no-versions',
    nodeId: reason.nodeId,
    allowedVersions: versionsForIds(
      compiled,
      reason.nodeId,
      reason.allowedVersionIds,
    ),
  });
}

/**
 * The ineligible releases of every package a failed solve names: an unpinned
 * solve skips them silently, so a failure explains why they were no option.
 */
function ineligibleReasons(
  compiled: CompiledSolverInput,
  reasons: readonly LocalPreviewResolutionReasonV1[],
): readonly LocalPreviewResolutionReasonV1[] {
  const named = new Set(reasons.flatMap((reason) => {
    switch (reason.kind) {
      case 'presence':
      case 'no-versions':
        return [reason.nodeId];
      case 'dependency':
      case 'conflict':
        return [reason.sourceNodeId, reason.targetNodeId];
      case 'dependency-cycle':
        return reason.nodeIds;
      case 'release-ineligible':
        return [];
    }
  }));
  for (const { packageId, hardPin } of compiled.requestPackages.values()) {
    if (hardPin !== null) named.add(packageId);
  }
  return [...named].sort(compareBinaryText).flatMap((nodeId) => (
    (compiled.nodes.get(nodeId)?.ineligible ?? []).map((release) => (
      localPreviewResolutionReasonSchemaV1.parse({
        schemaVersion: LocalPreviewResolutionReasonSchemaVersion,
        kind: 'release-ineligible',
        nodeId,
        version: release.version,
        componentIds: release.componentIds,
      })
    ))
  ));
}

function mapSolverReasons(
  compiled: CompiledSolverInput,
  reasons: readonly LocalPreviewSolverReasonV1[],
): readonly LocalPreviewResolutionReasonV1[] {
  const unique = new Map<string, LocalPreviewResolutionReasonV1>();
  const mappedReasons = reasons.map((reason) => mapSolverReason(compiled, reason));
  for (const mapped of [...mappedReasons, ...ineligibleReasons(compiled, mappedReasons)]) {
    unique.set(JSON.stringify(mapped), mapped);
  }
  return Object.freeze([...unique.entries()]
    .sort(([left], [right]) => compareBinaryText(left, right))
    .map(([, reason]) => reason));
}

function diagnosticsForUnsatisfiable(
  compiled: CompiledSolverInput,
  reasons: readonly LocalPreviewResolutionReasonV1[],
): LocalPreviewResolutionDiagnosticCode[] {
  const diagnostics = new Set<LocalPreviewResolutionDiagnosticCode>([
    'DEPENDENCY_UNSATISFIABLE',
  ]);
  for (const { hardPin, packageId } of compiled.requestPackages.values()) {
    if (
      hardPin !== null
      && !compiled.nodes.get(packageId)?.versions.some(({ version }) => version === hardPin)
    ) {
      diagnostics.add('HARD_PIN_UNAVAILABLE');
    }
  }
  for (const reason of reasons) {
    if (reason.kind === 'conflict') diagnostics.add('DEPENDENCY_CONFLICT');
    if (reason.kind === 'dependency-cycle') diagnostics.add('DEPENDENCY_CYCLE');
    if (reason.kind === 'release-ineligible') diagnostics.add('RELEASE_INELIGIBLE');
    const targetId = reason.kind === 'dependency' || reason.kind === 'conflict'
      ? reason.targetNodeId
      : reason.kind === 'dependency-cycle' || reason.kind === 'release-ineligible' ? null : reason.nodeId;
    if (targetId !== null && compiled.excludedNodeIds.has(targetId)) {
      diagnostics.add('HARD_EXCLUSION_REQUIRED');
    }
  }
  return stableDiagnosticCodes(diagnostics);
}

function validateSelectedAssignment(
  compiled: CompiledSolverInput,
  wire: LocalPreviewSolverInputV1,
  selections: readonly Readonly<{ nodeId: string; versionId: number }>[],
): ReadonlyMap<string, CatalogVersion> {
  const selected = new Map<string, CatalogVersion>();
  const selectedVersionIds = new Map<string, number>();
  const wireNodes = new Map(wire.nodes.map((node) => [node.nodeId, node]));
  for (const selection of selections) {
    if (selected.has(selection.nodeId)) {
      throw new ResolverAdapterInputError('Solver selected a node more than once');
    }
    if (!wireNodes.get(selection.nodeId)?.versions.some(
      ({ versionId }) => versionId === selection.versionId,
    )) {
      throw new ResolverAdapterInputError('Solver selected an unavailable candidate');
    }
    selected.set(
      selection.nodeId,
      versionForId(compiled, selection.nodeId, selection.versionId),
    );
    selectedVersionIds.set(selection.nodeId, selection.versionId);
  }

  for (const root of wire.rootRequirements) {
    const selectedVersionId = selectedVersionIds.get(root.nodeId);
    if (
      selectedVersionId === undefined
      || !root.allowedVersionIds.includes(selectedVersionId)
    ) {
      throw new ResolverAdapterInputError('Solver omitted or changed a root requirement');
    }
  }

  const dependencyClosure = new Set(
    wire.rootRequirements.map(({ nodeId }) => nodeId),
  );
  const pending = [...dependencyClosure];
  while (pending.length > 0) {
    const sourceNodeId = pending.pop();
    if (sourceNodeId === undefined) break;
    const sourceVersion = selected.get(sourceNodeId);
    if (!sourceVersion) {
      throw new ResolverAdapterInputError('Solver dependency closure is incomplete');
    }
    if (compiled.excludedNodeIds.has(sourceNodeId)) {
      throw new ResolverAdapterInputError('Solver selected an excluded node');
    }
    for (const { targetId: targetNodeId, range } of sourceVersion.dependencies) {
      const targetVersion = selected.get(targetNodeId);
      if (!targetVersion || !semver.satisfies(targetVersion.version, range)) {
        throw new ResolverAdapterInputError(
          'Solver selected an unsatisfied dependency',
        );
      }
      if (!dependencyClosure.has(targetNodeId)) {
        dependencyClosure.add(targetNodeId);
        pending.push(targetNodeId);
      }
    }

    for (const { targetId: targetNodeId, range } of sourceVersion.conflicts) {
      const targetVersion = selected.get(targetNodeId);
      if (targetVersion && semver.satisfies(targetVersion.version, range)) {
        throw new ResolverAdapterInputError('Solver selected a conflicting version');
      }
    }
  }

  if (
    dependencyClosure.size !== selected.size
    || [...selected.keys()].some((nodeId) => !dependencyClosure.has(nodeId))
  ) {
    throw new ResolverAdapterInputError('Solver selected a node outside the root closure');
  }
  return selected;
}

function resolvedPackagesAndGraph(
  compiled: CompiledSolverInput,
  wire: LocalPreviewSolverInputV1,
  selections: readonly Readonly<{ nodeId: string; versionId: number }>[],
): Readonly<{
  packages: readonly LocalPreviewResolvedPackageSelectionV1[];
  graphReasons: readonly LocalPreviewResolutionReasonV1[];
  valid: boolean;
}> {
  const selected = validateSelectedAssignment(compiled, wire, selections);

  const packages = [...selected.entries()]
    .filter(([, version]) => version.release !== null)
    .map(([nodeId, version]) => {
      const node = compiled.nodes.get(nodeId);
      const release = version.release;
      if (!node || !release || node.kind === 'core' || node.kind === 'unknown-package') {
        throw new ResolverAdapterInputError('Solver package selection is not installable');
      }
      return {
        packageId: nodeId,
        packageType: node.kind,
        version: release.version,
        artifactSha256: release.artifact.sha256,
      };
    });

  const graphNodes: SelectedResolutionNode[] = [...selected.entries()]
    .map(([nodeId, version]) => {
      const node = compiled.nodes.get(nodeId);
      if (!node || node.kind === 'unknown-package') {
        throw new ResolverAdapterInputError('Selected graph contains an unknown node');
      }
      return {
        id: nodeId,
        kind: node.kind,
        version: version.version,
        dependencies: version.dependencies,
        conflicts: version.conflicts,
      };
    });
  const analysis = analyzeSelectedDependencyGraph(graphNodes);
  const graphReasons = analysis.cycles.map((cycle) => (
    localPreviewResolutionReasonSchemaV1.parse({
      schemaVersion: LocalPreviewResolutionReasonSchemaVersion,
      kind: 'dependency-cycle',
      nodeIds: cycle.nodes.map(({ id }) => id).sort(compareBinaryText),
    })
  ));
  if (
    analysis.missingDependencies.length > 0
    || (
      compiled.coreVersion !== null
      && analysis.unreachableFromCore.length > 0
    )
    || analysis.loadOrder === null
  ) {
    return Object.freeze({
      packages: Object.freeze(packages),
      graphReasons: Object.freeze(graphReasons),
      valid: false,
    });
  }
  const packageById = new Map(packages.map((pkg) => (
    [pkg.packageId, pkg] as const
  )));
  const orderedPackages = analysis.loadOrder.flatMap((nodeId) => {
    const pkg = packageById.get(nodeId);
    return pkg === undefined ? [] : [pkg];
  });
  if (orderedPackages.length !== packages.length) {
    throw new ResolverAdapterInputError(
      'Selected package load order is incomplete',
    );
  }
  return Object.freeze({
    packages: Object.freeze(orderedPackages),
    graphReasons: Object.freeze([]),
    valid: true,
  });
}

function metricsWithMemory(
  metrics: LocalPreviewSolverMetricsV1,
  kernel: LocalPreviewSolverKernelV1,
): LocalPreviewResolverExecutionMetricsV1 {
  return Object.freeze({
    ...metrics,
    wasmMemoryByteLength: kernel.memoryByteLength(),
  });
}

type SolverAttempt = Readonly<{
  wire: LocalPreviewSolverInputV1;
  output: LocalPreviewSolverOutputV1;
  graphReasons?: readonly LocalPreviewResolutionReasonV1[];
  packages?: readonly LocalPreviewResolvedPackageSelectionV1[];
}>;

type SolverRequestBudget = Readonly<{
  maxSolverIterations: number;
  maxDurationMs: number;
  startedAtMs: number;
  isCancelled: () => boolean;
}>;

const EMPTY_SOLVER_METRICS: LocalPreviewSolverMetricsV1 = Object.freeze({
  solverIterations: 0,
  decisions: 0,
  dependencyLookups: 0,
  prioritizations: 0,
  maxConflictCount: 0,
  elapsedMs: 0,
});

function mergeSolverMetrics(
  current: LocalPreviewSolverMetricsV1 | null,
  next: LocalPreviewSolverMetricsV1,
): LocalPreviewSolverMetricsV1 {
  if (current === null) return next;
  return Object.freeze({
    solverIterations: current.solverIterations + next.solverIterations,
    decisions: current.decisions + next.decisions,
    dependencyLookups: current.dependencyLookups + next.dependencyLookups,
    prioritizations: current.prioritizations + next.prioritizations,
    maxConflictCount: Math.max(current.maxConflictCount, next.maxConflictCount),
    elapsedMs: current.elapsedMs + next.elapsedMs,
  });
}

function wireWithoutCandidates(
  wire: LocalPreviewSolverInputV1,
  exclusions: ReadonlySet<string>,
): LocalPreviewSolverInputV1 {
  const isExcluded = (nodeId: string, versionId: number) => exclusions.has(`${nodeId}\u0000${versionId}`);
  const restrict = (constraint: LocalPreviewSolverInputV1['rootRequirements'][number]) => ({
    ...constraint,
    allowedVersionIds: constraint.allowedVersionIds.filter(id => !isExcluded(constraint.nodeId, id)),
  });
  return {
    ...wire,
    rootRequirements: wire.rootRequirements.map(restrict),
    nodes: wire.nodes.map(node => ({
      ...node,
      preferredVersionIds: node.preferredVersionIds.filter(id => !isExcluded(node.nodeId, id)),
      versions: node.versions
        .filter(version => !isExcluded(node.nodeId, version.versionId))
        .map(version => ({
          ...version,
          dependencies: version.dependencies.map(restrict),
          conflicts: version.conflicts.map(restrict),
        })),
    })),
  };
}

/**
 * One hard dependency solve whose selected graph must have a valid load
 * order. A cyclic assignment branches into alternatives that each reject one
 * version of the cycle, all within the request's one budget.
 */
async function solveWithAcyclicLoadOrder(
  compiled: CompiledSolverInput,
  solve: (wire: LocalPreviewSolverInputV1) => Promise<LocalPreviewSolverOutputV1>,
  budget: SolverRequestBudget,
): Promise<Readonly<{
  attempt: SolverAttempt;
  metrics: LocalPreviewSolverMetricsV1 | null;
}>> {
  let metrics: LocalPreviewSolverMetricsV1 | null = null;

  const run = async (
    wire: LocalPreviewSolverInputV1,
    exclusions: ReadonlySet<string>,
  ): Promise<SolverAttempt> => {
    const stop = (
      reason: 'cancelled' | 'deadline-exceeded' | 'resource-exhausted',
    ): SolverAttempt => {
      const output: LocalPreviewSolverOutputV1 = Object.freeze({
        schemaVersion: LocalPreviewSolverWireSchemaVersion,
        status: 'incomplete',
        reason,
        metrics: EMPTY_SOLVER_METRICS,
      });
      metrics = mergeSolverMetrics(metrics, output.metrics);
      return Object.freeze({ wire, output });
    };
    if (budget.isCancelled()) return stop('cancelled');

    const elapsedMs = Math.max(
      metrics?.elapsedMs ?? 0,
      Math.ceil(Math.max(0, performance.now() - budget.startedAtMs)),
    );
    const remainingIterations = budget.maxSolverIterations
      - (metrics?.solverIterations ?? 0);
    const remainingDurationMs = budget.maxDurationMs - elapsedMs;
    if (remainingIterations <= 0) return stop('resource-exhausted');
    if (remainingDurationMs <= 0) return stop('deadline-exceeded');

    // `wire` passed the input schema; removing candidates and lowering the
    // validated limits to positive remainders keeps it valid.
    const boundedWire: LocalPreviewSolverInputV1 = {
      ...(exclusions.size === 0 ? wire : wireWithoutCandidates(wire, exclusions)),
      limits: {
        maxSolverIterations: remainingIterations,
        maxDurationMs: remainingDurationMs,
        cancelRequested: false,
      },
    };
    const output = await solve(boundedWire);
    if ('metrics' in output) metrics = mergeSolverMetrics(metrics, output.metrics);
    return Object.freeze({ wire: boundedWire, output });
  };

  const attempt = async (wire: LocalPreviewSolverInputV1): Promise<SolverAttempt> => {
    const pending: string[][] = [[]];
    const visited = new Set<string>();
    let lastUnsatisfiable: SolverAttempt | null = null;
    let graphReasons: readonly LocalPreviewResolutionReasonV1[] | undefined;
    while (pending.length > 0) {
      const branchExclusions = pending.pop()!;
      const candidate = await run(wire, new Set(branchExclusions));
      if (candidate.output.status === 'unsatisfiable') {
        lastUnsatisfiable = candidate;
        continue;
      }
      if (candidate.output.status !== 'resolved') return candidate;
      const resolved = resolvedPackagesAndGraph(compiled, candidate.wire, candidate.output.selections);
      // Cycle exclusions only guide this search; the result keeps the
      // original wire, which still admits the selected assignment.
      if (resolved.valid) return { wire, output: candidate.output, packages: resolved.packages };
      graphReasons ??= resolved.graphReasons;
      const cycle = resolved.graphReasons.find(reason => reason.kind === 'dependency-cycle');
      if (!cycle) throw new ResolverAdapterInputError('Selected graph has no valid load order');
      const selectedVersions = new Map(candidate.output.selections.map(
        ({ nodeId, versionId }) => [nodeId, versionId] as const,
      ));

      // Every acyclic alternative must change at least one selected version in
      // this cycle. Each exclusion belongs to its own branch, so rejecting one
      // release here cannot hide a solution that instead changes its dependency.
      // All branches use run(), sharing the original time/iteration/cancel budget.
      for (const nodeId of [...cycle.nodeIds].reverse()) {
        const versionId = selectedVersions.get(nodeId)!;
        const exclusions = [...branchExclusions, `${nodeId}\u0000${versionId}`].sort(compareBinaryText);
        const key = JSON.stringify(exclusions);
        if (visited.has(key)) continue;
        visited.add(key);
        // Materialize only the next branch, after checking its remaining budget.
        pending.push(exclusions);
      }
    }
    if (!lastUnsatisfiable) throw new ResolverAdapterInputError('Cycle alternatives did not terminate');
    return { ...lastUnsatisfiable, ...(graphReasons === undefined ? {} : { graphReasons }) };
  };

  const selectedAttempt = await attempt(compiled.wire);
  return Object.freeze({ attempt: selectedAttempt, metrics });
}

function incompleteResult(
  reason: 'cancelled' | 'resource-exhausted' | 'resolution-incomplete',
  diagnosticCodes: readonly LocalPreviewResolutionDiagnosticCode[] = [],
): LocalPreviewResolutionResultV1 {
  return localPreviewResolutionResultSchemaV1.parse({
    status: 'incomplete',
    packages: [],
    diagnosticCodes,
    reason,
  });
}

export function createLocalPreviewResolverV1(input: Readonly<{
  registryIndex: VerifiedPinnedRegistryIndexV1;
  kernel: LocalPreviewSolverKernelV1;
  maxSolverIterations?: number;
  maxDurationMs?: number;
  isCancelled?: () => boolean;
  /** Records a solver rejection, whose check concludes as incomplete. */
  reportSolverRejection?: (error: LocalPreviewSolverRejectionError) => void;
}>): LocalPreviewResolverV1 {
  const registryIndex = input.registryIndex.current;
  const catalog = compileCatalog(registryIndex);
  const limits = Object.freeze({
    maxSolverIterations: input.maxSolverIterations ?? DEFAULT_MAX_SOLVER_ITERATIONS,
    maxDurationMs: input.maxDurationMs ?? DEFAULT_MAX_DURATION_MS,
  });
  let resolutions = 0;
  let reachableNodes = 0;

  const resolveDetailed = async (
    requestInput: LocalPreviewResolutionRequestV1,
  ): Promise<LocalPreviewResolverDetailedResultV1> => {
    const request = localPreviewResolutionRequestSchemaV1.safeParse(requestInput);
    if (!request.success) {
      return Object.freeze({
        result: incompleteResult('resolution-incomplete', ['RESOLUTION_RESULT_INVALID']),
        reasons: Object.freeze([]),
        metrics: null,
      });
    }

    const startedAtMs = performance.now();
    let compiled: CompiledSolverInput;
    try {
      compiled = compileSolverInput(
        catalog,
        request.data,
        limits,
      );
      resolutions += 1;
      reachableNodes = compiled.nodes.size;
    } catch {
      return Object.freeze({
        result: incompleteResult('resolution-incomplete', ['RESOLUTION_RESULT_INVALID']),
        reasons: Object.freeze([]),
        metrics: null,
      });
    }

    try {
      const solved = await solveWithAcyclicLoadOrder(
        compiled,
        async (wire) => {
          let rawOutput: unknown;
          try {
            rawOutput = await input.kernel.solve(wire);
          } catch (error) {
            if (
              error instanceof LocalPreviewSolverCancelledError
              || error instanceof LocalPreviewSolverFailureError
            ) {
              throw error;
            }
            throw asLocalPreviewSolverFailureError(error, 'solver-execution');
          }
          return decodeLocalPreviewSolverOutputV1(rawOutput);
        },
        {
          ...limits,
          startedAtMs,
          isCancelled: () => input.isCancelled?.() ?? false,
        },
      );
      const { output, packages } = solved.attempt;
      if (output.status === 'rejected') {
        // The outcome stays incomplete; the solver's reason is not discarded.
        try {
          input.reportSolverRejection?.(new LocalPreviewSolverRejectionError(output.reason));
        // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- a diagnostic record never replaces the resolution result, which stays incomplete either way
        } catch {}
        return Object.freeze({
          result: incompleteResult('resolution-incomplete', ['RESOLUTION_RESULT_INVALID']),
          reasons: Object.freeze([]),
          metrics: null,
        });
      }
      if (solved.metrics === null) {
        throw new ResolverAdapterInputError('Solver result omitted execution metrics');
      }
      const metrics = metricsWithMemory(solved.metrics, input.kernel);
      if (output.status === 'incomplete') {
        return Object.freeze({
          result: incompleteResult(
            output.reason === 'cancelled' ? 'cancelled' : 'resource-exhausted',
          ),
          reasons: Object.freeze([]),
          metrics,
        });
      }
      if (output.status === 'unsatisfiable') {
        const reasons = solved.attempt.graphReasons === undefined
          ? mapSolverReasons(compiled, output.reasons)
          : [...solved.attempt.graphReasons, ...ineligibleReasons(compiled, solved.attempt.graphReasons)];
        return Object.freeze({
          result: localPreviewResolutionResultSchemaV1.parse({
            status: 'unsatisfiable',
            packages: [],
            diagnosticCodes: diagnosticsForUnsatisfiable(compiled, reasons),
            reasons,
          }),
          reasons,
          metrics,
        });
      }

      if (!packages) throw new ResolverAdapterInputError('Resolved attempt omitted its packages');
      return Object.freeze({
        result: localPreviewResolutionResultSchemaV1.parse({
          status: 'resolved',
          packages,
          diagnosticCodes: [],
        }),
        reasons: Object.freeze([]),
        metrics,
      });
    } catch (error) {
      if (
        error instanceof LocalPreviewSolverCancelledError
        || error instanceof LocalPreviewSolverFailureError
      ) {
        throw error;
      }
      throw asLocalPreviewSolverFailureError(error, 'output-validation');
    }
  };

  return deepFreezeLocalPreviewValue({
    resolve: async (request: LocalPreviewResolutionRequestV1) => (
      (await resolveDetailed(request)).result
    ),
    resolveDetailed,
    compilationMetrics: () => Object.freeze({
      catalogCompilations: 1 as const,
      resolutions,
      catalogNodes: catalog.nodeCount,
      reachableNodes,
    }),
  }) as LocalPreviewResolverV1;
}
