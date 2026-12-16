import {
  workshopEntryPatchTargetKey,
  compareWorkshopEntryPatchDeclarations,
  type WorkshopEntryPatchDeclarationRef,
  type WorkshopEntryPatchTarget,
} from '@daoyuan/domain/entry-patch';

import { workshopPackageTypeOf } from '@daoyuan/content/workshop-identity';
import { analyzeSelectedDependencyGraph, compareBinaryText, type SelectedResolutionNode } from './graph';
import { normalizeReleaseRelations, DAOYUAN_CORE_ID } from './historical-relations';

/** One entry of an exact selected owner: an addition, or a patch of another entry. */
export type ReplacementOwnerEntry = Readonly<{
  entryId: string;
  kind: string;
  operation: 'add' | 'replace';
}>;

/** One selected `replace` entry, as its exact release declares it. */
export type ReplacementDeclaration = Readonly<{
  entryId: string;
  kind: string;
  target: WorkshopEntryPatchTarget;
}>;

/**
 * One node of a resolved configuration, with what target checks read. The
 * core is the node `daoyuan.core`: its entries are the exact card's built-in
 * entries, it declares no replacement and it depends on nothing.
 */
export type ReplacementTargetNode = Readonly<{
  id: string;
  version: string;
  /** Position in the resolver load order. */
  loadOrder: number;
  /** The nodes this release depends on directly, after relation normalization. */
  dependencyIds: readonly string[];
  entries: readonly ReplacementOwnerEntry[];
  replacements: readonly ReplacementDeclaration[];
}>;

/**
 * Why a selected replacement cannot be applied. Each blocks the proposed
 * installation; a failed replacement never becomes an addition, and no
 * version is changed to make it fit.
 */
export type ReplacementTargetIssue = Readonly<{
  reason:
    /** The declaring release has no direct dependency on the target owner. */
    | 'owner-dependency-missing'
    /** The exact selected owner has no entry with the target ID. */
    | 'target-missing'
    /** The target is an entry of another kind. */
    | 'target-kind-mismatch'
    /** The target is itself a replacement, not an entry its owner adds. */
    | 'target-is-replacement';
  declaration: WorkshopEntryPatchDeclarationRef;
  target: WorkshopEntryPatchTarget;
  /** The exact selected owner version, or null when the owner is not selected. */
  ownerVersion: string | null;
}>;

/** Every selected declaration that patches one existing entry of one exact owner. */
export type ReplacementTargetGroup = Readonly<{
  target: WorkshopEntryPatchTarget;
  kind: string;
  ownerVersion: string;
  /** In the order that fixes append order: load order, then binary entry ID. */
  declarations: readonly (WorkshopEntryPatchDeclarationRef & Readonly<{ loadOrder: number }>)[];
}>;

/**
 * Checks every selected replacement against the exact selected version of its
 * target owner and groups the valid ones by target. Run it on a resolved
 * configuration: the ordinary package graph is solved first, and content
 * never takes part in it. Several declarations, within and across releases,
 * may share a target; that alone is no conflict. Whether their contents can
 * coexist is decided by merging them.
 */
export function analyzeReplacementTargets(nodes: readonly ReplacementTargetNode[]): Readonly<{
  groups: readonly ReplacementTargetGroup[];
  issues: readonly ReplacementTargetIssue[];
}> {
  const nodesById = new Map(nodes.map((node) => [node.id, node] as const));
  const groups = new Map<string, {
    target: WorkshopEntryPatchTarget;
    kind: string;
    ownerVersion: string;
    declarations: (WorkshopEntryPatchDeclarationRef & { loadOrder: number })[];
  }>();
  const issues: ReplacementTargetIssue[] = [];

  for (const node of nodes) {
    for (const replacement of node.replacements) {
      const declaration = { packageId: node.id, version: node.version, entryId: replacement.entryId };
      const owner = nodesById.get(replacement.target.packageId);
      const issue = (reason: ReplacementTargetIssue['reason']) => {
        issues.push({ reason, declaration, target: replacement.target, ownerVersion: owner?.version ?? null });
      };
      if (owner === undefined || !node.dependencyIds.includes(replacement.target.packageId)) {
        issue('owner-dependency-missing');
        continue;
      }
      const entry = owner.entries.find(({ entryId }) => entryId === replacement.target.entryId);
      if (entry === undefined) {
        issue('target-missing');
        continue;
      }
      if (entry.operation === 'replace') {
        issue('target-is-replacement');
        continue;
      }
      if (entry.kind !== replacement.kind) {
        issue('target-kind-mismatch');
        continue;
      }
      const key = workshopEntryPatchTargetKey(replacement.target);
      const group = groups.get(key) ?? {
        target: replacement.target,
        kind: entry.kind,
        ownerVersion: owner.version,
        declarations: [],
      };
      group.declarations.push({ ...declaration, loadOrder: node.loadOrder });
      groups.set(key, group);
    }
  }

  return {
    groups: [...groups.entries()]
      .sort(([left], [right]) => compareBinaryText(left, right))
      .map(([, group]) => ({ ...group, declarations: group.declarations.sort(compareWorkshopEntryPatchDeclarations) })),
    issues: issues.sort((left, right) => compareBinaryText(left.declaration.packageId, right.declaration.packageId)
      || compareBinaryText(left.declaration.entryId, right.declaration.entryId)),
  };
}

/** Whether a target belongs to the exact card rather than to a package. */
export function isCoreReplacementTarget(target: WorkshopEntryPatchTarget): boolean {
  return target.packageId === DAOYUAN_CORE_ID;
}

/** Recover append order from exact signed relations, independent of plan or selection order. */
export function replacementLoadOrder(
  coreVersion: string | null,
  releases: readonly Readonly<{
    packageId: string;
    version: string;
    dependencies: Readonly<Record<string, string>>;
  }>[],
): readonly string[] | null {
  const nodes: SelectedResolutionNode[] = releases.map(release => ({
    id: release.packageId,
    kind: workshopPackageTypeOf(release.packageId) ?? 'mod',
    version: release.version,
    dependencies: normalizeReleaseRelations({ dependencies: release.dependencies, conflicts: {} }).dependencies,
    conflicts: [],
  }));
  if (coreVersion !== null) nodes.push({
    id: DAOYUAN_CORE_ID, kind: 'core', version: coreVersion, dependencies: [], conflicts: [],
  });
  return analyzeSelectedDependencyGraph(nodes).loadOrder;
}
