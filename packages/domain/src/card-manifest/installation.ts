import { DAOYUAN_CORE_ID, isCardOwner } from '@daoyuan/content/workshop-identity';
import type { WorkshopTavernApplyPlan } from '@daoyuan/domain/tavern';
import { workshopWorldbookTitle } from '@daoyuan/domain/tavern/worldbook';
import { matchesInjectionName, workshopDirectoryController } from '@daoyuan/domain/tavern/directory-contract';
import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';
import { cardEntryOwner, type CardBuiltinEntry, type CardManifestData } from './single-core';

type Target = WorkshopTavernApplyPlan['target'];
type Card = Pick<CardManifestData, 'preinstalledDlcs'> & { entries: ReadonlyMap<string, CardBuiltinEntry> };
type NativeBinding = Readonly<Pick<CardBuiltinEntry['sourceBinding'], 'sourceName' | 'sourceId'> & {
  enabled: boolean;
  managed?: boolean;
}>;

/**
 * A signed replacement has one immutable owner. Partition the supported cards
 * before authoring it, pinning both the core and its owner to those versions.
 */
export function cardEntryReplacementVariants(cards: readonly CardManifestData[], entryId: string) {
  const byOwner = new Map<string, CardManifestData['coreVersion'][]>();
  for (const card of cards) {
    if (!card.entries.some(entry => entry.entryId === entryId)) {
      throw new Error(`Unknown replacement entry ${entryId} on ${card.coreVersion}`);
    }
    const owner = cardEntryOwner(card, entryId);
    const versions = byOwner.get(owner) ?? [];
    versions.push(card.coreVersion);
    byOwner.set(owner, versions);
  }
  return Array.from(byOwner, ([packageId, versions]) => {
    const range = versions.join(' || ');
    return { target: { packageId, entryId }, versions, dependencies: { [DAOYUAN_CORE_ID]: range, [packageId]: range } };
  });
}

/** Current and historical originals must belong to the same owner and entry kind. */
export function matchesCardReplacement(
  card: Pick<Card, 'preinstalledDlcs'>,
  entry: CardBuiltinEntry | undefined,
  packageId: string,
  kind: CardBuiltinEntry['kind'] | undefined,
): entry is CardBuiltinEntry {
  return entry !== undefined && entry.kind === kind && cardEntryOwner(card, entry.entryId) === packageId;
}

/** Only injection targets tolerate padding. A distinct title, ID or owner still blocks replacement. */
export function matchesBuiltinBinding(
  { entryId, sourceBinding: binding }: Pick<CardBuiltinEntry, 'entryId' | 'sourceBinding'>,
  record: Omit<NativeBinding, 'enabled'>,
) {
  if (record.sourceId !== binding.sourceId || record.managed) return false;
  const name = binding.sourceType === 'worldbook' ? workshopWorldbookTitle(record.sourceName) : record.sourceName;
  if (name === binding.sourceName) return true;
  const injection = binding.sourceType === 'regex'
    ? WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members.some(member => member.sourceEntryId === entryId)
    : binding.sourceType === 'worldbook' && (workshopDirectoryController.controllers.some(item => item.entryId === entryId)
      || Object.values(workshopDirectoryController.names).some(title => title === binding.sourceName));
  return injection && matchesInjectionName(name, binding.sourceName);
}

/**
 * Each reader resolves a unique physical ID in its own capture. The same
 * identity can qualify for a switch but not an in-place body replacement.
 * Overlay sparse changes on the capture before checking the complete membership.
 */
export function builtinInstallationIssue(
  card: Card,
  target: Pick<Target, 'installedBuiltinDlcs' | 'replacements' | 'cardRegexes' | 'primaryWorldbooks'>,
  primaryUid: (sourceId: string) => number | undefined,
  read: (entry: CardBuiltinEntry) => NativeBinding | null,
) {
  for (const replacement of target.replacements) {
    const { packageId, entryId } = replacement.target;
    if (!isCardOwner(packageId)) continue;
    const entry = card.entries.get(entryId);
    const record = entry && read(entry);
    if (!matchesCardReplacement(card, entry, packageId, replacement.kind)
      || !record || !matchesBuiltinBinding(entry, record)) {
      return { reason: 'replacement-target-unavailable', target: replacement.target } as const;
    }
  }
  if (!target.installedBuiltinDlcs) return;
  const switches = new Map<string | number, boolean>();
  for (const change of target.cardRegexes) switches.set(change.sourceIdentity.id, change.enabled);
  for (const change of target.primaryWorldbooks) {
    const uid = primaryUid(change.sourceId);
    if (uid !== undefined) switches.set(uid, change.enabled);
  }
  const selected = new Set(target.installedBuiltinDlcs);
  for (const { packageId, memberEntryIds } of card.preinstalledDlcs ?? []) {
    for (const entryId of memberEntryIds) {
      const entry = card.entries.get(entryId);
      const record = entry && read(entry);
      // Deleted Regexes cannot run, and a renamed Regex retains its switch.
      if (entry?.sourceBinding.sourceType !== 'regex'
        && (entry?.sourceBinding.sourceType !== 'worldbook' || !record || !matchesBuiltinBinding(entry, record))) {
        return { reason: 'missing-member', target: { packageId, entryId } } as const;
      }
      if (!selected.has(packageId) && record && (switches.get(record.sourceId) ?? record.enabled)) {
        return { reason: 'enabled-member', target: { packageId, entryId } } as const;
      }
    }
  }
}
