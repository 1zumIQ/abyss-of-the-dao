import { isCardOwner } from '@daoyuan/content/workshop-identity';
import { workshopWorldbookTitle, type WorkshopTavernApplyPlan } from '@daoyuan/domain/tavern';
import { cardEntryOwner, type CardBuiltinEntry, type CardManifestData } from './single-core';

type Target = WorkshopTavernApplyPlan['target'];
type Card = Pick<CardManifestData, 'preinstalledDlcs'> & { entries: ReadonlyMap<string, CardBuiltinEntry> };
type NativeBinding = Readonly<Pick<CardBuiltinEntry['sourceBinding'], 'sourceName' | 'sourceId'> & {
  enabled: boolean;
  managed?: boolean;
}>;

/** Current and historical originals must belong to the same owner and entry kind. */
export function matchesCardReplacement(
  card: Pick<Card, 'preinstalledDlcs'>,
  entry: CardBuiltinEntry | undefined,
  packageId: string,
  kind: CardBuiltinEntry['kind'] | undefined,
): entry is CardBuiltinEntry {
  return entry !== undefined && entry.kind === kind && cardEntryOwner(card, entry.entryId) === packageId;
}

/** A Worldbook annotation below the first line is not part of the reviewed title. */
export function matchesBuiltinBinding(
  binding: CardBuiltinEntry['sourceBinding'],
  record: Omit<NativeBinding, 'enabled'>,
) {
  const name = binding.sourceType === 'worldbook' ? workshopWorldbookTitle(record.sourceName) : record.sourceName;
  return record.sourceId === binding.sourceId && name === binding.sourceName && !record.managed;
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
      || !record || !matchesBuiltinBinding(entry.sourceBinding, record)) {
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
        && (entry?.sourceBinding.sourceType !== 'worldbook' || !record || !matchesBuiltinBinding(entry.sourceBinding, record))) {
        return { reason: 'missing-member', target: { packageId, entryId } } as const;
      }
      if (!selected.has(packageId) && record && (switches.get(record.sourceId) ?? record.enabled)) {
        return { reason: 'enabled-member', target: { packageId, entryId } } as const;
      }
    }
  }
}
