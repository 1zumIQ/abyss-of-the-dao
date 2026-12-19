import { BUNDLE_MIGRATION_SOURCE_VERSION } from '@daoyuan/content/workshop-identity';
import { bundleEntryId, bundledReleases, migrationTitles } from '@daoyuan/card-data/bundles';
import { workshopWorldbookTitle, type WorkshopTavernInstallationInspectionV1 } from '@daoyuan/domain/tavern';
import * as Effect from 'effect/Effect';

import type { WorkshopTavernAdapter, WorkshopTavernWorldbookProjection } from '../../adapters';
import { indexPrimaryEntries, readCharacterWorldbook } from '../inventory';
import type { InstallationMaintenanceView } from './classify';

type SwitchSource = NonNullable<WorkshopTavernInstallationInspectionV1['switchSources']>[number];

/** Match reviewed source bindings by both UID and original title. */
function sourceSwitches(book: WorkshopTavernWorldbookProjection) {
  const entries = indexPrimaryEntries(book);
  const switches: SwitchSource['switches'] = [];
  for (const { packageId, uids } of bundledReleases) {
    for (const uid of uids) {
      const name = migrationTitles.get(uid);
      const entry = entries.get(uid);
      if (name && entry && workshopWorldbookTitle(entry.name) === name) {
        switches.push({ packageId, entryId: bundleEntryId(uid), enabled: entry.enabled });
      }
    }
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
  for (const { characterId, primary } of links.migrationCards ?? []) {
    if (characterId === scan.characterId || primary === scan.bindings.primary) continue;
    const book = yield* readCharacterWorldbook(reader, primary, undefined).pipe(
      // An unreadable primary book leaves manual package copying available.
      Effect.catch(() => Effect.succeed(null)),
    );
    if (!book) continue;
    const switches = sourceSwitches(book);
    if (switches.length === 0) continue;
    const index = view.records.findIndex(record => record.claimantId === characterId && record.ledger !== null);
    const recordHandle = inspection.records[index]?.handle ?? null;
    sources.push({ label: `${BUNDLE_MIGRATION_SOURCE_VERSION} (${sources.length + 1})`, recordHandle, switches });
  }
  return sources;
});
