import { getWorkshopLegacyCharacterPools } from '@daoyuan/card-data/character-pools';
import { isWorkshopCharacterEntry, isWorkshopReplacementEntry } from '@daoyuan/domain/entry-content/facts';
import { DAOYUAN_CORE_ID } from '@daoyuan/domain/entry-patch';
import { characterPoolCandidates, type PoolCharacter } from '@daoyuan/domain/tavern/character-pool';
import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';
import { localPreviewPackageContentKeyV1 } from '@daoyuan/previewer/domain/package-release-content';
import { pinnedRegistryLookupV1 } from '@daoyuan/previewer/domain/pinned-registry';
import type { LocalPreviewProposalStateV1 } from '@daoyuan/previewer/domain/proposal';
import { hydratedReleaseLookup, type HydratedReleaseDocumentClosureV1 } from '@daoyuan/previewer/domain/release-document-closure';
import { localPreviewReplacementTargetKey, type LocalPreviewReplacementAnalysis } from '@daoyuan/previewer/domain/replacements';
import type { WorkshopPreviewRegistryState } from './runtime-registry';
import type { WorkshopPreviewReplacementSession } from './runtime-replacements';

export const { dlcPackageId: poolId } = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT;

export function poolRelease(registry: WorkshopPreviewRegistryState, version: string) {
  const lookup = pinnedRegistryLookupV1(registry.index.current);
  const pkg = lookup.registryPackage(poolId);
  const release = pkg?.availability === 'available' && lookup.release(pkg, version);
  return release && release.availability === 'available' ? release : null;
}

export function mergedSuccessfully(analysis: LocalPreviewReplacementAnalysis) {
  return !analysis.issues.length && analysis.targets.every(item => item.status === 'merged');
}

/** Read proposed switches and the already merged content, never the package's change list. */
export function rosterChanged(
  proposal: LocalPreviewProposalStateV1,
  core: WorkshopPreviewReplacementSession['core'],
  closure: HydratedReleaseDocumentClosureV1 | null,
  analysis: LocalPreviewReplacementAnalysis,
) {
  if (!core || !proposal.core || !mergedSuccessfully(analysis)) return false;
  const pools = getWorkshopLegacyCharacterPools(core.version);
  if (!pools) return false;
  const merged = new Map<string, PoolCharacter>();
  for (const { target, kind, expected } of analysis.targets) {
    if (kind === 'character') merged.set(localPreviewReplacementTargetKey(target), expected as PoolCharacter);
  }
  const enabled: number[] = [];
  const overrides = new Map<number, PoolCharacter['injection']>();
  for (const { entryId, enabled: on } of proposal.core.entries) {
    if (!on) continue;
    const definition = core.definitions.get(entryId);
    if (definition?.sourceBinding?.sourceType !== 'worldbook') continue;
    const uid = definition.sourceBinding.sourceId;
    enabled.push(uid);
    const content = merged.get(localPreviewReplacementTargetKey({ packageId: DAOYUAN_CORE_ID, entryId }));
    if (content) overrides.set(uid, content.injection);
  }
  const additions: PoolCharacter[] = [];
  const documents = hydratedReleaseLookup(closure);
  for (const { id: packageId, version, entries } of proposal.packages) {
    if (!version) return false;
    const release = documents.get(localPreviewPackageContentKeyV1(packageId, version));
    for (const { entryId, kind, enabled: on } of entries) {
      if (kind !== 'character' || !on) continue;
      const entry = release?.document.entries[entryId];
      if (!entry || !isWorkshopCharacterEntry(entry) || isWorkshopReplacementEntry(entry)) return false;
      additions.push(merged.get(localPreviewReplacementTargetKey({ packageId, entryId })) ?? entry.content);
    }
  }
  return characterPoolCandidates(pools, enabled, overrides, additions).some((names, index) => {
    const distributed = new Set(pools[index]);
    return names.length !== distributed.size || names.some(name => !distributed.has(name));
  });
}
