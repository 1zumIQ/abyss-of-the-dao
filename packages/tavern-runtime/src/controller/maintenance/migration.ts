import { BUNDLE_MIGRATION_SOURCE_VERSION, cardBuiltinRegexes } from '@daoyuan/content/workshop-identity';
import { migrationTitles, migrationTitlesByCoreVersion } from '@daoyuan/card-data/bundles';
import { workshopWorldbookTitle, type WorkshopTavernInstallationInspectionV1 } from '@daoyuan/domain/tavern';
import * as Effect from 'effect/Effect';

import type { WorkshopTavernAdapter, WorkshopTavernWorldbookProjection } from '../../adapters';
import { indexPrimaryEntries, readCharacterWorldbook } from '../inventory';
import type { InstallationMaintenanceView } from './classify';

type SwitchSource = NonNullable<WorkshopTavernInstallationInspectionV1['switchSources']>[number];

type MigrationCard = NonNullable<InstallationMaintenanceView['observation']['links']['migrationCards']>[number];

/**
 * Match reviewed source bindings by both UID and original title, and the
 * card's built-in DLC Regexes by both ID and script name.
 */
function sourceSwitches(book: WorkshopTavernWorldbookProjection | null, { coreVersion, regexes }: MigrationCard) {
  const entries = book ? indexPrimaryEntries(book) : new Map<number, never>();
  const switches: SwitchSource['switches'] = [];
  const seen = new Set<string>();
  let sourceVersion = BUNDLE_MIGRATION_SOURCE_VERSION;
  const selected = coreVersion ? migrationTitlesByCoreVersion.get(coreVersion) : undefined;
  const matrix = selected ? [[coreVersion, selected] as const] : [
    [BUNDLE_MIGRATION_SOURCE_VERSION, migrationTitles] as const,
    ...[...migrationTitlesByCoreVersion].filter(([version]) => version !== BUNDLE_MIGRATION_SOURCE_VERSION)
      .sort(([a], [b]) => b.localeCompare(a)),
  ];
  for (const [version, titles] of matrix) {
    for (const [uid, { entryId, title }] of titles) {
      const entry = entries.get(uid);
      if (entry && !seen.has(entryId) && workshopWorldbookTitle(entry.name) === title) {
        seen.add(entryId);
        sourceVersion = version ?? BUNDLE_MIGRATION_SOURCE_VERSION;
        switches.push({ entryId, enabled: entry.enabled });
      }
    }
  }
  // Keep the hand-maintained compatibility map as a fallback for generated data
  // from before the version matrix was introduced.
  for (const [uid, { entryId, title }] of migrationTitles) {
    const entry = entries.get(uid);
    if (entry && !seen.has(entryId) && workshopWorldbookTitle(entry.name) === title) {
      seen.add(entryId);
      switches.push({ entryId, enabled: entry.enabled });
    }
  }
  for (const [entryId, [id, name]] of cardBuiltinRegexes(coreVersion ?? BUNDLE_MIGRATION_SOURCE_VERSION)) {
    const regex = regexes?.find(item => item.id === id && item.scriptName === name);
    if (regex) switches.push({ entryId, enabled: regex.enabled });
  }
  return { sourceVersion: coreVersion ?? sourceVersion, switches };
}

/** Switch discovery is advisory. It can never make the package list or Doctor unavailable. */
export const readMigrationSources = Effect.fn('tavern.maintenance.migration-sources')(function* (
  reader: ReturnType<WorkshopTavernAdapter['createReadScope']>,
  view: InstallationMaintenanceView,
  inspection: WorkshopTavernInstallationInspectionV1,
) {
  const { links, scan } = view.observation;
  const sources: SwitchSource[] = [];
  for (const card of links.migrationCards ?? []) {
    const { characterId, primary } = card;
    if (characterId === scan.characterId || primary === scan.bindings.primary) continue;
    const book = yield* readCharacterWorldbook(reader, primary, undefined).pipe(
      // An unreadable primary book leaves manual package copying and Regex switches available.
      Effect.catch(() => Effect.succeed(null)),
    );
    const matched = sourceSwitches(book, card);
    if (matched.switches.length === 0) continue;
    const index = view.records.findIndex(record => record.claimantId === characterId && record.ledger !== null);
    const recordHandle = inspection.records[index]?.handle ?? null;
    sources.push({ label: `${matched.sourceVersion} (${sources.length + 1})`, recordHandle, switches: matched.switches });
  }
  return sources;
});
