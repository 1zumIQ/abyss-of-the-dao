import {
  workshopEntryPatchTargetKey,
  workshopEntryEdits,
  type WorkshopEntryEdits,
  compareWorkshopEntryPatchDeclarations,
  type WorkshopEntryPatchDeclaration,
  type WorkshopEntryPatchDeclarationRef,
  type WorkshopEntryPatchTarget,
} from '@daoyuan/domain/entry-patch';

import { replacementOwnerIssue, type WorkshopEntryKind } from '@daoyuan/domain/entry-content';
import { workshopPackageTypeOf } from '@daoyuan/content/workshop-identity';
import { analyzeSelectedDependencyGraph, compareBinaryText, type SelectedResolutionNode } from './graph';
import { DAOYUAN_CORE_ID } from './historical-relations';

/** One entry of an exact selected owner: an addition, or a patch of another entry. */
export type ReplacementOwnerEntry = Readonly<{
  kind: string;
  operation?: 'add' | 'replace';
}>;

/** One selected `replace` entry, as its exact release declares it. */
export type ReplacementDeclaration = WorkshopEntryEdits & Readonly<{
  entryId: string;
  kind: WorkshopEntryKind;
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
  entry(entryId: string): ReplacementOwnerEntry | undefined;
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
  kind: WorkshopEntryKind;
  ownerVersion: string;
  /** In the order that fixes append order: load order, then binary entry ID. */
  declarations: readonly WorkshopEntryPatchDeclaration[];
}>;

/** Both frozen submissions and resolved installations merge one ordered group per physical target. */
export function groupReplacementDeclarations<T extends { target: WorkshopEntryPatchTarget }>(
  entries: readonly T[],
  order: (item: T) => Pick<WorkshopEntryPatchDeclarationRef, 'packageId' | 'entryId'> & { loadOrder: number },
): T[][] {
  const groups = new Map<string, T[]>();
  for (const item of entries) {
    const key = workshopEntryPatchTargetKey(item.target);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return [...groups].sort(([a], [b]) => compareBinaryText(a, b))
    .map(([, group]) => group.sort((a, b) => compareWorkshopEntryPatchDeclarations(order(a), order(b))));
}

/** Validation and installation accept the same physical targets. */
export function replacementTargetIssue(entry: ReplacementOwnerEntry | undefined, kind: string) {
  if (!entry) return 'target-missing';
  if (entry.operation === 'replace') return 'target-is-replacement';
  return entry.kind === kind ? null : 'target-kind-mismatch';
}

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
  const valid: Array<{
    target: WorkshopEntryPatchTarget;
    kind: WorkshopEntryKind;
    ownerVersion: string;
    declaration: WorkshopEntryPatchDeclaration;
  }> = [];
  const issues: ReplacementTargetIssue[] = [];

  for (const node of nodes) {
    for (const replacement of node.replacements) {
      const declaration = { packageId: node.id, version: node.version, entryId: replacement.entryId };
      const owner = nodesById.get(replacement.target.packageId);
      const issue = (reason: ReplacementTargetIssue['reason']) => {
        issues.push({ reason, declaration, target: replacement.target, ownerVersion: owner?.version ?? null });
      };
      if (owner === undefined || replacementOwnerIssue(node.id, owner.id, node.dependencyIds.includes(owner.id))) {
        issue('owner-dependency-missing');
        continue;
      }
      const entry = owner.entry(replacement.target.entryId);
      const reason = replacementTargetIssue(entry, replacement.kind);
      if (reason) {
        issue(reason);
        continue;
      }
      valid.push({
        target: replacement.target, kind: replacement.kind, ownerVersion: owner.version,
        declaration: { ...declaration, loadOrder: node.loadOrder, ...workshopEntryEdits(replacement) },
      });
    }
  }

  return {
    groups: groupReplacementDeclarations(valid, item => item.declaration).map(group => {
      const { target, kind, ownerVersion } = group[0]!;
      return { target, kind, ownerVersion, declarations: group.map(item => item.declaration) };
    }),
    issues: issues.sort((left, right) => compareBinaryText(left.declaration.packageId, right.declaration.packageId)
      || compareBinaryText(left.declaration.entryId, right.declaration.entryId)),
  };
}

/** Recover append order from exact signed relations, independent of plan or selection order. */
export function replacementLoadOrder(
  coreVersion: string | null,
  releases: readonly Readonly<{
    packageId: string;
    version: string;
    dependencies: SelectedResolutionNode['dependencies'];
  }>[],
): readonly string[] | null {
  const nodes: SelectedResolutionNode[] = releases.map(release => ({
    id: release.packageId,
    kind: workshopPackageTypeOf(release.packageId) ?? 'mod',
    version: release.version,
    dependencies: release.dependencies,
    conflicts: [],
  }));
  if (coreVersion !== null) nodes.push({
    id: DAOYUAN_CORE_ID, kind: 'core', version: coreVersion, dependencies: [], conflicts: [],
  });
  return analyzeSelectedDependencyGraph(nodes).loadOrder;
}
