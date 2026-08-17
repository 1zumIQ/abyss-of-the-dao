import semver from 'semver';

import { deepFreezeLocalPreviewValue } from '../actual-state';
import {
  localPreviewResolutionRequestSchemaV1,
  localPreviewResolutionResultSchemaV1,
  type LocalPreviewResolutionDiagnosticCode,
  type LocalPreviewResolutionRequestV1,
  type LocalPreviewResolutionResultV1,
  type LocalPreviewResolvedPackageSelectionV1,
  type LocalPreviewResolverPortV1,
} from '../proposal';
import {
  localPreviewResolutionReasonSchemaV1,
  LocalPreviewResolutionReasonSchemaVersion,
  type LocalPreviewResolutionReasonV1,
} from '../resolution-reason';
import {
  requireVerifiedPinnedRegistryIndexV1,
  type VerifiedPinnedRegistryIndexV1,
} from '../pinned-registry';
import {
  analyzeSelectedDependencyGraph,
  compareBinaryText,
  type SelectedResolutionNode,
} from '@/modules/resolution/domain';
import type {
  RegistryAvailablePackageReleaseV3,
  RegistryAvailablePackageV3,
  RegistryCardManifestV1,
  RegistryIndex,
} from '@/modules/registry/domain';

import {
  asLocalPreviewSolverFailureError,
  LocalPreviewSolverCancelledError,
  LocalPreviewSolverFailureError,
  type LocalPreviewSolverKernelV1,
} from './kernel';
import {
  LocalPreviewSolverWireSchemaVersion,
  decodeLocalPreviewSolverOutputV1,
  localPreviewSolverInputSchemaV1,
  type LocalPreviewSolverInputV1,
  type LocalPreviewSolverMetricsV1,
  type LocalPreviewSolverReasonV1,
} from './wire';

const DEFAULT_MAX_SOLVER_ITERATIONS = 2_000_000;
const DEFAULT_MAX_DURATION_MS = 5_000;

type AvailableRelease = Extract<
  RegistryAvailablePackageReleaseV3,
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
  kind: 'component' | 'dlc' | 'mod' | 'unknown-package';
  versions: readonly CatalogVersion[];
  packageRecord: RegistryAvailablePackageV3 | null;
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
  requestComponents: ReadonlyMap<string, LocalPreviewResolutionRequestV1['components'][number]>;
  disabledNodeIds: ReadonlySet<string>;
  excludedPackageIds: ReadonlySet<string>;
  relationRanges: ReadonlyMap<string, string>;
}>;

export type LocalPreviewResolverExecutionMetricsV1 = LocalPreviewSolverMetricsV1 & Readonly<{
  wasmMemoryByteLength: number | null;
}>;

export type LocalPreviewResolverDetailedResultV1 = Readonly<{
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
  if (request.components.length === 0) return null;
  const coreVersions = new Set(request.components.map(({ version }) => version));
  if (coreVersions.size !== 1) {
    throw new ResolverAdapterInputError('Component versions must share one core version');
  }
  const coreVersion = request.components[0]?.version;
  const compiledManifest = catalog.manifestsByCoreVersion.get(coreVersion ?? '');
  if (!compiledManifest) {
    throw new ResolverAdapterInputError('Pinned Index has no matching CardManifest');
  }
  const manifest = compiledManifest.manifest;
  const expectedIds = manifest.components.map(({ id }) => id).sort(compareBinaryText);
  const actualIds = request.components.map(({ componentId }) => componentId)
    .sort(compareBinaryText);
  if (
    expectedIds.length !== actualIds.length
    || expectedIds.some((componentId, indexValue) => componentId !== actualIds[indexValue])
  ) {
    throw new ResolverAdapterInputError('Proposal components do not match CardManifest');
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
  const releases = pkg.releases
    .filter((release): release is AvailableRelease => release.availability === 'available')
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
  disabledNodeIds: ReadonlySet<string>,
  excludedPackageIds: ReadonlySet<string>,
): ReadonlyMap<string, CatalogNode> {
  const manifest = compiledManifest?.manifest ?? null;
  const availableNode = (nodeId: string): CatalogNode => (
    compiledManifest?.componentNodes.get(nodeId)
    ?? catalog.packageNodes.get(nodeId)
    ?? unknownCatalogNode(nodeId)
  );
  const roots = [
    ...request.components.map(({ componentId }) => componentId),
    ...request.packages
      .filter((pkg) => (
        !excludedPackageIds.has(pkg.packageId)
        && (pkg.provenance !== 'solver' || pkg.hardPin !== null)
      ))
      .map(({ packageId }) => packageId),
  ];
  const nodes = new Map<string, CatalogNode>();
  const pending = stableStrings(roots);
  while (pending.length > 0) {
    const nodeId = pending.shift();
    if (nodeId === undefined || nodes.has(nodeId)) continue;
    const node = availableNode(nodeId);
    nodes.set(nodeId, node);
    if (disabledNodeIds.has(nodeId) || excludedPackageIds.has(nodeId)) continue;
    for (const version of node.versions) {
      for (const relations of [version.dependencies, version.conflicts]) {
        for (const targetNodeId of Object.keys(relations).sort(compareBinaryText)) {
          if (manifest === null && isComponentId(targetNodeId)) continue;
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
  blockedNodeIds: ReadonlySet<string>,
): number[] {
  if (blockedNodeIds.has(targetNodeId)) return [];
  return (nodes.get(targetNodeId)?.versions ?? [])
    .filter(({ version }) => semver.satisfies(version, range))
    .map(({ versionId }) => versionId);
}

function compileSolverInput(
  catalog: CompiledCatalog,
  request: LocalPreviewResolutionRequestV1,
  limits: Readonly<{ maxSolverIterations: number; maxDurationMs: number }>,
  cancelRequested: boolean,
): CompiledSolverInput {
  if (
    request.components.some(({ enabled }) => enabled === null)
    || request.packages.some(({ enabled }) => enabled === null)
  ) {
    throw new ResolverAdapterInputError('Ambiguous enabled state cannot enter resolution');
  }

  const compiledManifest = selectedManifest(catalog, request);
  const manifest = compiledManifest?.manifest ?? null;
  const requestPackages = new Map(request.packages.map((pkg) => [pkg.packageId, pkg] as const));
  const requestComponents = new Map(request.components.map((component) => (
    [component.componentId, component] as const
  )));
  const disabledNodeIds = new Set<string>([
    ...request.packages.filter(({ enabled }) => enabled === false)
      .map(({ packageId }) => packageId),
    ...request.components.filter(({ enabled }) => enabled === false)
      .map(({ componentId }) => componentId),
  ]);
  const excludedPackageIds = new Set(request.hardExclusions);
  const blockedTargets = new Set([...disabledNodeIds, ...excludedPackageIds]);

  const nodes = collectReachableCatalogNodes(
    catalog,
    compiledManifest,
    request,
    disabledNodeIds,
    excludedPackageIds,
  );

  const relationRanges = new Map<string, string>();
  const wireNodes = [...nodes.values()]
    .sort((left, right) => compareBinaryText(left.nodeId, right.nodeId))
    .map((node) => {
      const requestPackage = requestPackages.get(node.nodeId);
      const descendingCandidates = [...node.versions]
        .sort((left, right) => semver.rcompare(left.version, right.version));
      const preferredVersionIds: number[] = [];
      for (const preferredVersion of [
        requestPackage?.hardPin,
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
          ) => disabledNodeIds.has(node.nodeId)
            ? []
            : Object.entries(relations)
                .filter(([targetNodeId]) => (
                  manifest !== null || !isComponentId(targetNodeId)
                ))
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
                      blockedTargets,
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
    ...request.components.map(({ componentId }) => ({
      nodeId: componentId,
      allowedVersionIds: nodes.get(componentId)?.versions.map(({ versionId }) => versionId) ?? [],
    })),
    ...request.packages
      .filter((pkg) => (
        !excludedPackageIds.has(pkg.packageId)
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
      cancelRequested,
    },
  });
  return Object.freeze({
    wire,
    nodes,
    manifest,
    requestPackages,
    requestComponents,
    disabledNodeIds,
    excludedPackageIds,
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
    if (targetId !== null && compiled.disabledNodeIds.has(targetId)) {
      diagnostics.add('DISABLED_DEPENDENCY_REQUIRED');
    }
    if (targetId !== null && compiled.excludedPackageIds.has(targetId)) {
      diagnostics.add('HARD_EXCLUSION_REQUIRED');
    }
  }
  return stableDiagnosticCodes(diagnostics);
}

function resolvedPackagesAndGraph(
  compiled: CompiledSolverInput,
  selections: readonly Readonly<{ nodeId: string; versionId: number }>[],
): Readonly<{
  packages: readonly LocalPreviewResolvedPackageSelectionV1[];
  graphReasons: readonly LocalPreviewResolutionReasonV1[];
}> {
  const selected = new Map<string, CatalogVersion>();
  for (const selection of selections) {
    if (selected.has(selection.nodeId)) {
      throw new ResolverAdapterInputError('Solver selected a node more than once');
    }
    selected.set(
      selection.nodeId,
      versionForId(compiled, selection.nodeId, selection.versionId),
    );
  }

  const packages = [...selected.entries()]
    .filter(([, version]) => version.release !== null)
    .map(([nodeId, version]) => {
      const node = compiled.nodes.get(nodeId);
      const release = version.release;
      if (!node || !release || (node.kind !== 'dlc' && node.kind !== 'mod')) {
        throw new ResolverAdapterInputError('Solver package selection is not installable');
      }
      return {
        packageId: nodeId,
        packageType: node.kind,
        version: release.version,
        artifactSha256: release.artifact.sha256,
      };
    })
    .sort((left, right) => compareBinaryText(left.packageId, right.packageId));

  if (compiled.manifest === null) {
    return Object.freeze({ packages: Object.freeze(packages), graphReasons: Object.freeze([]) });
  }
  const graphNodes: SelectedResolutionNode[] = [...selected.entries()]
    .filter(([nodeId]) => {
      const requestPackage = compiled.requestPackages.get(nodeId);
      const requestComponent = compiled.requestComponents.get(nodeId);
      return requestPackage?.enabled !== false && requestComponent?.enabled !== false;
    })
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
    || analysis.unreachableFromCore.length > 0
    || analysis.loadOrder === null
  ) {
    return Object.freeze({ packages: Object.freeze([]), graphReasons: Object.freeze(graphReasons) });
  }
  return Object.freeze({ packages: Object.freeze(packages), graphReasons: Object.freeze([]) });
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
}>): LocalPreviewResolverV1 {
  const registryIndex = requireVerifiedPinnedRegistryIndexV1(input.registryIndex).current;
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

    let compiled: CompiledSolverInput;
    try {
      compiled = compileSolverInput(
        catalog,
        request.data,
        limits,
        input.isCancelled?.() ?? false,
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

    let rawOutput: unknown;
    try {
      rawOutput = await input.kernel.solve(compiled.wire);
    } catch (error) {
      if (
        error instanceof LocalPreviewSolverCancelledError
        || error instanceof LocalPreviewSolverFailureError
      ) {
        throw error;
      }
      throw asLocalPreviewSolverFailureError(error, 'solver-execution');
    }

    try {
      const output = decodeLocalPreviewSolverOutputV1(rawOutput);
      if (output.status === 'rejected') {
        return Object.freeze({
          result: incompleteResult('resolution-incomplete', ['RESOLUTION_RESULT_INVALID']),
          reasons: Object.freeze([]),
          metrics: null,
        });
      }
      const metrics = metricsWithMemory(output.metrics, input.kernel);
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
        const reasons = mapSolverReasons(compiled, output.reasons);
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

      const resolved = resolvedPackagesAndGraph(compiled, output.selections);
      if (resolved.graphReasons.length > 0 || resolved.packages.length === 0
        && output.selections.some(({ nodeId }) => !isComponentId(nodeId))) {
        const reasons = resolved.graphReasons;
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
      return Object.freeze({
        result: localPreviewResolutionResultSchemaV1.parse({
          status: 'resolved',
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
