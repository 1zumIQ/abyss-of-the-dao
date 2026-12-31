import { getCardManifestRegistration } from '@daoyuan/content/versioning/cards';
import { cardBuiltinRegexes } from '@daoyuan/content/workshop-identity';
import { migrationTitlesByCoreVersion } from '@daoyuan/card-data/bundles';
import type { WorkshopTavernInstallationInspectionV1 } from '@daoyuan/domain/tavern';
import { indexWorldbookEntries, workshopWorldbookTitle } from '@daoyuan/domain/tavern/worldbook';
import * as Effect from 'effect/Effect';

import type { WorkshopTavernAdapter, WorkshopTavernWorldbookProjection } from '../../adapters';
import { readHostFailureReason } from '../../host-operations/report';
import { readCharacterWorldbook } from '../inventory';
import type { InstallationMaintenanceView } from './classify';

type SwitchSource = NonNullable<WorkshopTavernInstallationInspectionV1['switchSources']>[number];

type MigrationCard = NonNullable<InstallationMaintenanceView['observation']['links']['migrationCards']>[number];

/**
 * Match the source card's own reviewed bindings by both UID and original
 * title, and its built-in DLC Regexes by both ID and script name.
 */
function sourceSwitches(book: WorkshopTavernWorldbookProjection | null, { coreVersion, regexes }: MigrationCard) {
  const entries = book ? indexWorldbookEntries(book) : new Map<number, never>();
  const switches: SwitchSource['switches'] = [];
  for (const [uid, { entryId, title }] of migrationTitlesByCoreVersion.get(coreVersion) ?? []) {
    const entry = entries.get(uid);
    if (entry && workshopWorldbookTitle(entry.name) === title) switches.push({ entryId, enabled: entry.enabled });
  }
  for (const [entryId, [id, name]] of cardBuiltinRegexes(coreVersion)) {
    const regex = regexes?.find(item => item.id === id && item.scriptName === name);
    if (regex) switches.push({ entryId, enabled: regex.enabled });
  }
  return switches;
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
      Effect.catch((error) => Effect.sync(() => {
        console.warn("[DaoYuan Workshop] Another card's bundle switches cannot be read.", { reason: readHostFailureReason(error) });
        return null;
      })),
    );
    const switches = sourceSwitches(book, card);
    if (switches.length === 0) continue;
    const index = view.records.findIndex(record => record.claimantId === characterId && record.ledger !== null);
    const recordHandle = inspection.records[index]?.handle ?? null;
    sources.push({ label: `${getCardManifestRegistration(card.coreVersion)?.formalName ?? card.coreVersion} (${sources.length + 1})`, recordHandle, switches });
  }
  return sources;
});
