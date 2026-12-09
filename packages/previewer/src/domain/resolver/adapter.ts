import semver from 'semver';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';

import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
} from '@daoyuan/domain/tavern/character-regex-contract';

import { deepFreezeLocalPreviewValue } from '@daoyuan/previewer/domain/actual-state';
import {
  localPreviewResolutionRequestSchemaV1,
  localPreviewResolutionResultSchemaV1,
  type LocalPreviewResolutionDiagnosticCode,
  type LocalPreviewResolutionRequestV1,
  type LocalPreviewResolutionResultV1,
  type LocalPreviewResolvedComponentSelectionV1,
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
  RegistryCardManifestV1,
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

type CatalogVersion = Readonly<{
  versionId: number;
  version: string;
  dependencies: Readonly<Record<string, string>>;
  conflicts: Readonly<Record<string, string>>;
  release: AvailableRelease | null;
}>;

type CatalogNode = Readonly<{
  nodeId: string;
  kind: 'component' | WorkshopPackageType | 'unknown-package';
  versions: readonly CatalogVersion[];
  packageRecord: RegistryAvailablePackageV6 | null;
}>;

type CompiledManifest = Readonly<{
  manifest: RegistryCardManifestV1;
  componentNodes: ReadonlyMap<string, CatalogNode>;
}>;

type CompiledCatalog = Readonly<{
  packageNodes: ReadonlyMap<string, CatalogNode>;
  manifestsByCoreVersion: ReadonlyMap<string, CompiledManifest>;
  nodeCount: number;
}>;

type CompiledSolverInput = Readonly<{
  wire: LocalPreviewSolverInputV1;
  nodes: ReadonlyMap<string, CatalogNode>;
  manifest: RegistryCardManifestV1 | null;
  requestPackages: ReadonlyMap<string, LocalPreviewResolutionRequestV1['packages'][number]>;
  componentPreferences: LocalPreviewResolutionRequestV1['preferredComponents'];
  implementationPreferences: LocalPreviewResolutionRequestV1['implementationPreferences'];
  excludedNodeIds: ReadonlySet<string>;
  relationRanges: ReadonlyMap<string, string>;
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

function isComponentId(nodeId: string): boolean {
  return nodeId.startsWith('daoyuan.');
}

function relationKey(
  kind: 'dependency' | 'conflict',
  sourceNodeId: string,
  sourceVersion: string,
  targetNodeId: string,
): string {
  return `${kind}\u0000${sourceNodeId}\u0000${sourceVersion}\u0000${targetNodeId}`;
}

function selectedManifest(
  catalog: CompiledCatalog,
  request: LocalPreviewResolutionRequestV1,
): CompiledManifest | null {
  if (request.coreVersion === null) {
    if (
      request.availableComponents.length > 0
      || request.rootComponents.length > 0
      || request.preferredComponents.length > 0
      || request.excludedComponents.length > 0
      || request.implementationPreferences.length > 0
    ) {
      throw new ResolverAdapterInputError('Component intent requires a CardManifest');
    }
    return null;
  }
  const compiledManifest = catalog.manifestsByCoreVersion.get(request.coreVersion);
  if (!compiledManifest) {
    throw new ResolverAdapterInputError('Pinned Index has no matching CardManifest');
  }

  const manifestIds = new Set(compiledManifest.manifest.components.map(({ id }) => id));
  for (const component of request.availableComponents) {
    if (
      component.version !== request.coreVersion
      || !manifestIds.has(component.componentId)
    ) {
      throw new ResolverAdapterInputError('Available component is not in the CardManifest');
    }
  }
  for (const componentId of [
    ...request.rootComponents,
    ...request.preferredComponents,
    ...request.excludedComponents,
  ]) {
    if (!manifestIds.has(componentId)) {
      throw new ResolverAdapterInputError('Component intent is not in the CardManifest');
    }
  }

  const reviewedCandidates = [
    WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.legacy,
    WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop,
  ].sort(compareBinaryText);
  const implementationGroups = new Set<string>();
  for (const preference of request.implementationPreferences) {
    const candidateIds = [...preference.candidateComponentIds].sort(compareBinaryText);
    const groupKey = candidateIds.join('\u0000');
    if (
      preference.version !== request.coreVersion
      || implementationGroups.has(groupKey)
      || candidateIds.some((componentId, index) => (
        componentId !== reviewedCandidates[index]
        || !manifestIds.has(componentId)
      ))
    ) {
      throw new ResolverAdapterInputError('Implementation candidates are not reviewed');
    }
    implementationGroups.add(groupKey);
  }
  return compiledManifest;
}

function createPackageCatalogNode(
  pkg: RegistryIndex['packages'][number],
): CatalogNode {
  if (pkg.availability === 'withdrawn') {
    return Object.freeze({
      nodeId: pkg.packageId,
      kind: 'unknown-package' as const,
      versions: Object.freeze([]),
      packageRecord: null,
    });
  }
  // A release of an entry-content version this reader does not know is listed
  // but never resolved, so only that release needs a newer runtime.
  const releases = pkg.releases
    .filter((release): release is AvailableRelease => release.availability === 'available'
      && isRegistryReleaseContentSupported(release)
      && registryReleaseRuntimeEntryCount(release.counts) > 0)
    .sort((left, right) => semver.compare(left.version, right.version));
  return Object.freeze({
    nodeId: pkg.packageId,
    kind: pkg.type,
    versions: Object.freeze(releases.map((release, index) => Object.freeze({
      versionId: index + 1,
      version: release.version,
      dependencies: release.dependencies,
      conflicts: release.conflicts,
      release,
    }))),
    packageRecord: pkg,
  });
}

function createComponentCatalogNode(
  component: RegistryCardManifestV1['components'][number],
  coreVersion: string,
): CatalogNode {
  return Object.freeze({
    nodeId: component.id,
    kind: 'component' as const,
    versions: Object.freeze([Object.freeze({
      versionId: 1,
      version: coreVersion,
      dependencies: component.dependencies,
      conflicts: component.conflicts,
      release: null,
    })]),
    packageRecord: null,
  });
}

function compileCatalog(index: RegistryIndex): CompiledCatalog {
  const packageNodes = new Map<string, CatalogNode>();
  for (const pkg of index.packages) {
    packageNodes.set(pkg.packageId, createPackageCatalogNode(pkg));
  }
  const manifestsByCoreVersion = new Map<string, CompiledManifest>();
  for (const manifest of index.cardManifests) {
    const componentNodes = new Map<string, CatalogNode>();
    for (const component of manifest.components) {
      componentNodes.set(
        component.id,
        createComponentCatalogNode(component, manifest.coreVersion),
      );
    }
    manifestsByCoreVersion.set(manifest.coreVersion, Object.freeze({
      manifest,
      componentNodes,
    }));
  }
  return Object.freeze({
    packageNodes,
    manifestsByCoreVersion,
    nodeCount: packageNodes.size
      + [...manifestsByCoreVersion.values()]
          .reduce((sum, value) => sum + value.componentNodes.size, 0),
  });
}

function unknownCatalogNode(nodeId: string): CatalogNode {
  return Object.freeze({
    nodeId,
    kind: isComponentId(nodeId) ? 'component' : 'unknown-package',
    versions: Object.freeze([]),
    packageRecord: null,
  });
}

function collectReachableCatalogNodes(
  catalog: CompiledCatalog,
  compiledManifest: CompiledManifest | null,
  request: LocalPreviewResolutionRequestV1,
  excludedNodeIds: ReadonlySet<string>,
): ReadonlyMap<string, CatalogNode> {
  const selectableComponentIds = new Set([
    ...request.availableComponents.map(({ componentId }) => componentId),
  ]);
  const availableNode = (nodeId: string): CatalogNode => {
    if (isComponentId(nodeId)) {
      return selectableComponentIds.has(nodeId) && !excludedNodeIds.has(nodeId)
        ? compiledManifest?.componentNodes.get(nodeId) ?? unknownCatalogNode(nodeId)
        : unknownCatalogNode(nodeId);
    }
    return catalog.packageNodes.get(nodeId) ?? unknownCatalogNode(nodeId);
  };
  const traversalSeeds = [
    ...request.rootComponents,
    ...request.preferredComponents,
    ...request.implementationPreferences.flatMap(({ candidateComponentIds }) => (
      candidateComponentIds
    )),
    ...request.packages
      .filter((pkg) => (
        !excludedNodeIds.has(pkg.packageId)
        && (pkg.provenance !== 'solver' || pkg.hardPin !== null)
      ))
      .map(({ packageId }) => packageId),
  ];
  const nodes = new Map<string, CatalogNode>();
  const pending = stableStrings(traversalSeeds);
  for (let next = 0; next < pending.length; next += 1) {
    const nodeId = pending[next]!;
    if (nodes.has(nodeId)) continue;
    const node = availableNode(nodeId);
    nodes.set(nodeId, node);
    for (const version of node.versions) {
      for (const relations of [version.dependencies, version.conflicts]) {
        for (const targetNodeId of Object.keys(relations).sort(compareBinaryText)) {
          if (!nodes.has(targetNodeId)) pending.push(targetNodeId);
        }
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

function compileSolverInput(
  catalog: CompiledCatalog,
  request: LocalPreviewResolutionRequestV1,
  limits: Readonly<{ maxSolverIterations: number; maxDurationMs: number }>,
): CompiledSolverInput {
  const compiledManifest = selectedManifest(catalog, request);
  const manifest = compiledManifest?.manifest ?? null;
  const requestPackages = new Map(request.packages.map((pkg) => [pkg.packageId, pkg] as const));
  const excludedNodeIds = new Set([
    ...request.hardExclusions,
    ...request.excludedComponents,
  ]);

  const nodes = collectReachableCatalogNodes(
    catalog,
    compiledManifest,
    request,
    excludedNodeIds,
  );

  const relationRanges = new Map<string, string>();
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
          const compileRelations = (
            kind: 'dependency' | 'conflict',
            relations: Readonly<Record<string, string>>,
          ) => Object.entries(relations)
                .sort(([left], [right]) => compareBinaryText(left, right))
                .map(([targetNodeId, range]) => {
                  relationRanges.set(
                    relationKey(kind, node.nodeId, candidate.version, targetNodeId),
                    range,
                  );
                  return {
                    nodeId: targetNodeId,
                    allowedVersionIds: candidateIdsForRange(
                      nodes,
                      targetNodeId,
                      range,
                      excludedNodeIds,
                      candidateIdsByRange,
                    ),
                  };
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
    ...request.rootComponents
      .map((componentId) => ({
        nodeId: componentId,
        allowedVersionIds: nodes.get(componentId)?.versions.map(({ versionId }) => versionId) ?? [],
      })),
    ...request.packages
      .filter((pkg) => (
        !excludedNodeIds.has(pkg.packageId)
        && (pkg.provenance !== 'solver' || pkg.hardPin !== null)
      ))
      .map((pkg) => {
        const node = nodes.get(pkg.packageId);
        const pinnedVersionId = pkg.hardPin === null
          ? null
          : node?.versions.find(({ version }) => version === pkg.hardPin)?.versionId ?? null;
        return {
          nodeId: pkg.packageId,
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
    manifest,
    requestPackages,
    componentPreferences: request.preferredComponents,
    implementationPreferences: request.implementationPreferences,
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
    const ranges = stableStrings(sourceVersions.flatMap((sourceVersion) => {
      const range = compiled.relationRanges.get(relationKey(
        'dependency',
        reason.sourceNodeId,
        sourceVersion,
        reason.targetNodeId,
      ));
      return range === undefined ? [] : [range];
    }));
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
    const range = compiled.relationRanges.get(relationKey(
      'conflict',
      reason.sourceNodeId,
      sourceVersion,
      reason.targetNodeId,
    ));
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
      targetVersions: versionsForIds(
        compiled,
        reason.targetNodeId,
        reason.targetVersionIds,
      ),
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

function mapSolverReasons(
  compiled: CompiledSolverInput,
  reasons: readonly LocalPreviewSolverReasonV1[],
): readonly LocalPreviewResolutionReasonV1[] {
  const unique = new Map<string, LocalPreviewResolutionReasonV1>();
  for (const reason of reasons) {
    const mapped = mapSolverReason(compiled, reason);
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
    const targetId = reason.kind === 'dependency' || reason.kind === 'conflict'
      ? reason.targetNodeId
      : reason.kind === 'dependency-cycle' ? null : reason.nodeId;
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
    for (const [targetNodeId, range] of Object.entries(sourceVersion.dependencies)) {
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

    for (const [targetNodeId, range] of Object.entries(sourceVersion.conflicts)) {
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
  components: readonly LocalPreviewResolvedComponentSelectionV1[];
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
      if (!node || !release || node.kind === 'component' || node.kind === 'unknown-package') {
        throw new ResolverAdapterInputError('Solver package selection is not installable');
      }
      return {
        packageId: nodeId,
        packageType: node.kind,
        version: release.version,
        artifactSha256: release.artifact.sha256,
      };
    });

  const components = [...selected.entries()]
    .filter(([, version]) => version.release === null)
    .map(([nodeId, version]): LocalPreviewResolvedComponentSelectionV1 => {
      const node = compiled.nodes.get(nodeId);
      if (!node || node.kind !== 'component') {
        throw new ResolverAdapterInputError('Solver component selection is not selectable');
      }
      return { componentId: nodeId, version: version.version };
    })
    .sort((left, right) => compareBinaryText(left.componentId, right.componentId));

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
      compiled.manifest !== null
      && analysis.unreachableFromCore.length > 0
    )
    || analysis.loadOrder === null
  ) {
    return Object.freeze({
      components: Object.freeze(components),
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
    components: Object.freeze(components),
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

function selectedNodeIds(attempt: SolverAttempt): ReadonlySet<string> {
  if (attempt.output.status !== 'resolved') {
    throw new ResolverAdapterInputError(
      'Resolved component preferences require a resolved solver attempt',
    );
  }
  return new Set(attempt.output.selections.map(({ nodeId }) => nodeId));
}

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

function wireWithComponentRoot(
  wire: LocalPreviewSolverInputV1,
  componentId: string,
): LocalPreviewSolverInputV1 {
  if (wire.rootRequirements.some(({ nodeId }) => nodeId === componentId)) {
    return wire;
  }
  const node = wire.nodes.find(({ nodeId }) => nodeId === componentId);
  const allowedVersionIds = node?.versions.map(({ versionId }) => versionId) ?? [];
  return localPreviewSolverInputSchemaV1.parse({
    ...wire,
    rootRequirements: [
      ...wire.rootRequirements,
      { nodeId: componentId, allowedVersionIds },
    ].sort((left, right) => compareBinaryText(left.nodeId, right.nodeId)),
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
 * Reviewed implementation selection and ordinary retention are deterministic
 * preferences layered over one hard dependency solve. A physical
 * implementation is completed first; each ordinary component is then retained
 * only when adding it as a root keeps the current graph satisfiable.
 */
async function solveWithComponentPreferences(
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
      // Cycle exclusions only guide this search. Later component preferences
      // must retain the original candidates, since a different valid branch
      // can satisfy a preference that this assignment cannot.
      if (resolved.valid) return { wire, output: candidate.output };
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

  let selectedAttempt = await attempt(compiled.wire);
  if (selectedAttempt.output.status !== 'resolved') {
    return Object.freeze({ attempt: selectedAttempt, metrics });
  }

  for (const preference of compiled.implementationPreferences) {
    const selectedIds = selectedNodeIds(selectedAttempt);
    const selectedCandidates = preference.candidateComponentIds.filter(
      (componentId) => selectedIds.has(componentId),
    );
    if (selectedCandidates.length > 1) {
      throw new ResolverAdapterInputError(
        'Solver selected multiple implementations from one group',
      );
    }
    if (selectedCandidates.length === 1) continue;

    const candidates = [
      preference.preferredComponentId,
      ...preference.candidateComponentIds
        .filter((componentId) => componentId !== preference.preferredComponentId)
        .sort(compareBinaryText),
    ];
    let lastUnsatisfiable: SolverAttempt | null = null;
    for (const componentId of candidates) {
      const candidateAttempt = await attempt(wireWithComponentRoot(
        selectedAttempt.wire,
        componentId,
      ));
      if (candidateAttempt.output.status === 'resolved') {
        selectedAttempt = candidateAttempt;
        lastUnsatisfiable = null;
        break;
      }
      if (candidateAttempt.output.status !== 'unsatisfiable') {
        return Object.freeze({ attempt: candidateAttempt, metrics });
      }
      lastUnsatisfiable = candidateAttempt;
    }
    if (lastUnsatisfiable !== null) {
      return Object.freeze({ attempt: lastUnsatisfiable, metrics });
    }
  }

  for (const componentId of compiled.componentPreferences) {
    const selectedIds = selectedNodeIds(selectedAttempt);
    if (selectedIds.has(componentId)) continue;
    const preferredAttempt = await attempt(wireWithComponentRoot(
      selectedAttempt.wire,
      componentId,
    ));
    if (preferredAttempt.output.status === 'resolved') {
      selectedAttempt = preferredAttempt;
    } else if (preferredAttempt.output.status !== 'unsatisfiable') {
      return Object.freeze({ attempt: preferredAttempt, metrics });
    }
  }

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
      const solved = await solveWithComponentPreferences(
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
      const { output, wire } = solved.attempt;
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
        const reasons = solved.attempt.graphReasons ?? mapSolverReasons(compiled, output.reasons);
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

      const resolved = resolvedPackagesAndGraph(compiled, wire, output.selections);
      return Object.freeze({
        result: localPreviewResolutionResultSchemaV1.parse({
          status: 'resolved',
          components: resolved.components,
          packages: resolved.packages,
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
