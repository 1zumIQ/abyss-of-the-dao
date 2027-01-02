import { injectionForCard } from '@daoyuan/content/workshop-identity';
import { cardBundles, directoryChanged } from '@daoyuan/card-data/bundles';
import { getWorkshopLegacyCharacterPools } from '@daoyuan/card-data/character-pools';
import { isWorkshopCharacterEntry, isWorkshopReplacementEntry, workshopEntriesById } from '@daoyuan/domain/entry-content/facts';
import { cardEntryOwner } from '@daoyuan/domain/card-manifest';
import { characterPoolCandidates, type PoolCharacter } from '@daoyuan/domain/tavern/character-pool';
import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';
import type { createLocalPreviewCoreReplacementSource } from './core-originals';
import { localPreviewPackageContentKeyV1 } from './package-release-content';
import { type VerifiedPinnedRegistryIndexV1 } from './pinned-registry';
import type { LocalPreviewProposedCoreV1, LocalPreviewProposalStateV1, TemporaryPackageConstraint } from './proposal';
import { hydratedReleaseLookup, type HydratedReleaseDocumentClosureV1 } from './release-document-closure';
import { blockingReplacementTarget, localPreviewReplacementTargetKey, type LocalPreviewReplacementAnalysis } from './replacements';

const { dlcPackageId: poolId } = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT;

export type EvaluatedProposal = Readonly<{
  snapshot: LocalPreviewProposalStateV1;
  core: ReturnType<typeof createLocalPreviewCoreReplacementSource>;
  closure: HydratedReleaseDocumentClosureV1 | null;
  analysis?: LocalPreviewReplacementAnalysis;
}>;

/** Suggestions and their explanation use the same proposed switches and merged directories. */
export function proposedDirectoryChanged(
  core: LocalPreviewProposedCoreV1,
  definitions: NonNullable<EvaluatedProposal['core']>['definitions'],
  analysis: LocalPreviewReplacementAnalysis | null,
) {
  if (analysis?.directoryEdit) return true;
  const entries = workshopEntriesById(core.entries);
  const enabled = new Set<number>();
  for (const { memberEntryIds } of cardBundles(core.version)) {
    for (const id of memberEntryIds) {
      const source = definitions.get(id)?.sourceBinding;
      if (source?.sourceType === 'worldbook' && entries.get(id)?.enabled) enabled.add(source.sourceId);
    }
  }
  return directoryChanged(core.version, new Set(core.installedBuiltinDlcs), enabled);
}

/** Explicit and installed selections stay with the normal resolver. Only a suggestion can disappear on a switch. */
export function planCharacterPool(
  { snapshot, core, closure, analysis }: EvaluatedProposal,
  index: VerifiedPinnedRegistryIndexV1 | undefined,
): {
  first: LocalPreviewProposalStateV1;
  retry?: TemporaryPackageConstraint;
} {
  if (!index || !core || !snapshot.core || !analysis || blockingReplacementTarget(analysis)
    || snapshot.resolution.status === 'unsatisfiable' || snapshot.resolution.status === 'incomplete') return { first: snapshot };
  const selected = snapshot.core.installedBuiltinDlcs?.includes(poolId);
  if (selected && snapshot.poolPlan !== 'suggested') return { first: snapshot };

  const changed = proposedDirectoryChanged(snapshot.core, core.definitions, analysis)
    || rosterChanged(snapshot.core.entries, snapshot.packages, core, closure, analysis)
    // Leftover reads need their records even when the plan itself changes no directory or draw.
    || core.directoryInjection()?.recovery === 'record';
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
  if (!injectionForCard(core.version)) return { first };
  return {
    first,
    retry: {
      direct: { ...snapshot, poolPlan: 'suggested' },
      action: { kind: 'add-package', packageId: poolId, packageType: 'dlc' },
    },
  };
}

/** Read proposed switches and the already merged content, never the package's change list. */
function rosterChanged(
  entries: NonNullable<LocalPreviewProposalStateV1['core']>['entries'],
  packages: LocalPreviewProposalStateV1['packages'],
  core: NonNullable<EvaluatedProposal['core']>,
  closure: HydratedReleaseDocumentClosureV1 | null,
  analysis: LocalPreviewReplacementAnalysis,
) {
  const pools = getWorkshopLegacyCharacterPools(core.version);
  if (!pools || !entries.some(entry => entry.kind === 'character')) return false;
  const merged = new Map<string, PoolCharacter>();
  for (const item of analysis.targets) {
    if (item.status === 'merged' && isWorkshopCharacterEntry(item)) merged.set(localPreviewReplacementTargetKey(item.target), item.content);
  }
  const builtins = new Map<number, Pick<PoolCharacter, 'injection'>>();
  for (const { entryId, enabled: on } of entries) {
    if (!on) continue;
    const definition = core.definitions.get(entryId);
    if (definition?.sourceBinding?.sourceType !== 'worldbook') continue;
    const packageId = cardEntryOwner(core, entryId);
    const content = merged.get(localPreviewReplacementTargetKey({ packageId, entryId }));
    builtins.set(definition.sourceBinding.sourceId, content ?? {});
  }
  const additions: PoolCharacter[] = [];
  const documents = hydratedReleaseLookup(closure);
  for (const { id: packageId, version, entries } of packages) {
    if (!version) continue;
    const release = documents.get(localPreviewPackageContentKeyV1(packageId, version));
    for (const { entryId, kind, enabled: on } of entries) {
      if (kind !== 'character' || !on) continue;
      const entry = release?.document.entries[entryId];
      if (!entry || !isWorkshopCharacterEntry(entry) || isWorkshopReplacementEntry(entry)) continue;
      additions.push(merged.get(localPreviewReplacementTargetKey({ packageId, entryId })) ?? entry.content);
    }
  }
  return characterPoolCandidates(pools, builtins, additions).some((names, index) => {
    const distributed = new Set(pools[index]);
    return names.length !== distributed.size || names.some(name => !distributed.has(name));
  });
}
