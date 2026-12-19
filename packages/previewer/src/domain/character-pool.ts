import { cardBundles, directoryChanged, bundleOwner, bundleEntryId } from '@daoyuan/card-data/bundles';
import { getWorkshopLegacyCharacterPools } from '@daoyuan/card-data/character-pools';
import { isWorkshopCharacterEntry, isWorkshopReplacementEntry } from '@daoyuan/domain/entry-content/facts';
import { DAOYUAN_CORE_ID } from '@daoyuan/domain/entry-patch';
import { characterPoolCandidates, type PoolCharacter } from '@daoyuan/domain/tavern/character-pool';
import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';
import type { createLocalPreviewCoreReplacementSource } from './core-originals';
import { localPreviewPackageContentKeyV1 } from './package-release-content';
import { pinnedRegistryLookupV1, releaseSelection, type VerifiedPinnedRegistryIndexV1 } from './pinned-registry';
import type { LocalPreviewProposalSnapshotV1, TemporaryPackageConstraint } from './proposal';
import { hydratedReleaseLookup, type HydratedReleaseDocumentClosureV1 } from './release-document-closure';
import { blockingReplacementTarget, localPreviewReplacementTargetKey, type LocalPreviewReplacementAnalysis } from './replacements';

const { dlcPackageId: poolId } = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT;

export type EvaluatedProposal = Readonly<{
  snapshot: LocalPreviewProposalSnapshotV1;
  core: ReturnType<typeof createLocalPreviewCoreReplacementSource>;
  closure: HydratedReleaseDocumentClosureV1 | null;
  analysis?: LocalPreviewReplacementAnalysis;
}>;

/** Explicit and installed selections stay with the normal resolver. Only a suggestion can disappear on a switch. */
export function planCharacterPool(
  { snapshot, core, closure, analysis }: EvaluatedProposal,
  index: VerifiedPinnedRegistryIndexV1 | undefined,
): {
  first: LocalPreviewProposalSnapshotV1;
  retry?: TemporaryPackageConstraint;
} {
  if (!index || !core || !snapshot.core || !analysis || blockingReplacementTarget(analysis)
    || snapshot.resolution.status === 'unsatisfiable' || snapshot.resolution.status === 'incomplete') return { first: snapshot };
  const selected = snapshot.packages.some(pkg => pkg.id === poolId);
  if (selected && snapshot.poolPlan !== 'suggested') return { first: snapshot };

  const enabled = new Set<number>();
  for (const { entryId, enabled: on } of snapshot.core.entries) {
    const binding = core.definitions.get(entryId)?.sourceBinding;
    if (on && binding?.sourceType === 'worldbook') enabled.add(binding.sourceId);
  }
  const installed = new Set(snapshot.packages.map(pkg => pkg.id));
  const changed = analysis.directoryEdit || directoryChanged(core.version, installed, enabled)
    || rosterChanged(snapshot.core.entries, snapshot.packages, core, closure, analysis);
  if (!changed) {
    const direct = snapshot.poolPlan ? { ...snapshot, poolPlan: undefined } : snapshot;
    return selected ? {
      first: snapshot,
      retry: { direct, action: { kind: 'remove-package', packageId: poolId, allowAsDependency: true } },
    } : { first: direct };
  }
  if (selected) return { first: snapshot };

  const first = { ...snapshot, poolPlan: 'static' as const };
  if (snapshot.hardExclusions.includes(poolId)) return { first };
  const lookup = pinnedRegistryLookupV1(index.current);
  const pkg = lookup.registryPackage(poolId);
  const release = pkg?.availability === 'available' && lookup.release(pkg, core.version);
  if (!release || release.availability !== 'available') return { first };
  return {
    first,
    retry: {
      direct: { ...snapshot, poolPlan: 'suggested' },
      action: { kind: 'pin-package', selection: releaseSelection(pkg, release) },
    },
  };
}

/** Read proposed switches and the already merged content, never the package's change list. */
function rosterChanged(
  entries: NonNullable<LocalPreviewProposalSnapshotV1['core']>['entries'],
  packages: LocalPreviewProposalSnapshotV1['packages'],
  core: NonNullable<EvaluatedProposal['core']>,
  closure: HydratedReleaseDocumentClosureV1 | null,
  analysis: LocalPreviewReplacementAnalysis,
) {
  const pools = getWorkshopLegacyCharacterPools(core.version);
  if (!pools) return false;
  const merged = new Map<string, PoolCharacter>();
  for (const item of analysis.targets) {
    if (item.status === 'merged' && isWorkshopCharacterEntry(item)) merged.set(localPreviewReplacementTargetKey(item.target), item.content);
  }
  const builtins = new Map<number, Pick<PoolCharacter, 'injection'>>();
  for (const { entryId, enabled: on } of entries) {
    if (!on) continue;
    const definition = core.definitions.get(entryId);
    if (definition?.sourceBinding?.sourceType !== 'worldbook') continue;
    const uid = definition.sourceBinding.sourceId;
    const owner = bundleOwner(core.version, uid);
    if (owner && !packages.some(pkg => pkg.id === owner.packageId)) continue;
    const content = merged.get(localPreviewReplacementTargetKey(owner
      ? { packageId: owner.packageId, entryId: bundleEntryId(uid) }
      : { packageId: DAOYUAN_CORE_ID, entryId }));
    builtins.set(definition.sourceBinding.sourceId, content ?? {});
  }
  const additions: PoolCharacter[] = [];
  const documents = hydratedReleaseLookup(closure);
  for (const { id: packageId, version, entries } of packages) {
    if (cardBundles(core.version).some(bundle => bundle.packageId === packageId)) continue;
    if (!version) return false;
    const release = documents.get(localPreviewPackageContentKeyV1(packageId, version));
    for (const { entryId, kind, enabled: on } of entries) {
      if (kind !== 'character' || !on) continue;
      const entry = release?.document.entries[entryId];
      if (!entry || !isWorkshopCharacterEntry(entry) || isWorkshopReplacementEntry(entry)) return false;
      additions.push(merged.get(localPreviewReplacementTargetKey({ packageId, entryId })) ?? entry.content);
    }
  }
  return characterPoolCandidates(pools, builtins, additions).some((names, index) => {
    const distributed = new Set(pools[index]);
    return names.length !== distributed.size || names.some(name => !distributed.has(name));
  });
}
