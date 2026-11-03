import type {
  WorkshopTavernInstallationInspectionV1,
  WorkshopTavernInstallationRecordV1,
  WorkshopTavernMaintenanceRepairV1,
} from '@daoyuan/domain/tavern';

import { buildWorkshopDeleteRepairs, type WorkshopDoctorModel } from './doctor-model';

export type WorkshopMigrationSource = Readonly<{
  record: WorkshopTavernInstallationRecordV1;
  /** The owner card's name when known, else the Worldbook's. */
  label: string;
  /** Only manually installed packages move; dependencies resolve again on this card. */
  packages: readonly Readonly<{ packageId: string; displayName: string; version: string }>[];
  /** The host offers this source now; otherwise it only becomes one once the card is clear. */
  available: boolean;
}>;

/**
 * Whether the current card can receive a copy migration, and what clears it
 * when it cannot. The host offers `migration-source` only while the card
 * links and claims no Workshop book, so while the card is blocked the
 * sources are listed for review but not offered.
 */
export type WorkshopMigrationModel = Readonly<{
  blocked: 'current-installation' | 'doctor-open' | null;
  /** The current card's own installation, which deleting clears the card of. */
  installation: WorkshopTavernInstallationRecordV1 | null;
  /** The complete set that deletes `installation`, or null when this card cannot delete it here. */
  clearRepairs: readonly WorkshopTavernMaintenanceRepairV1[] | null;
  sources: readonly WorkshopMigrationSource[];
}>;

const UNUSABLE_SOURCE_STATUSES: ReadonlySet<WorkshopTavernInstallationRecordV1['status']> = new Set([
  'dangling',
  'invalid',
  'unreadable',
]);

function concernsCurrentCard(record: WorkshopTavernInstallationRecordV1): boolean {
  return record.owner.linkedByCurrentCard || record.owner.relation === 'current';
}

export function buildWorkshopMigrationModel(
  inspection: WorkshopTavernInstallationInspectionV1,
  doctor: WorkshopDoctorModel,
): WorkshopMigrationModel {
  const currentRecords = inspection.records.filter(concernsCurrentCard);
  const blocked = !doctor.healthy
    ? 'doctor-open'
    : inspection.currentCard.managedHandle !== null || currentRecords.length > 0 ? 'current-installation' : null;
  const installation = inspection.records.find(({ handle }) => handle === inspection.currentCard.managedHandle)
    ?? (currentRecords.length === 1 ? currentRecords[0]! : null);
  const sources = inspection.records.flatMap((record): WorkshopMigrationSource[] => {
    if (record.installation === null || concernsCurrentCard(record) || UNUSABLE_SOURCE_STATUSES.has(record.status)) {
      return [];
    }
    const packages = record.installation.packages
      .filter(({ installationOwnership }) => installationOwnership === 'manual')
      .map(({ packageId, displayName, version }) => Object.freeze({ packageId, displayName, version }));
    if (packages.length === 0) return [];
    return [Object.freeze({
      record,
      label: record.owner.displayName ?? record.worldbookName,
      packages: Object.freeze(packages),
      available: blocked === null && record.actions.includes('migration-source'),
    })];
  });
  return Object.freeze({
    blocked,
    installation: blocked === 'current-installation' ? installation : null,
    clearRepairs: blocked === 'current-installation' && installation !== null
      ? buildWorkshopDeleteRepairs(inspection, installation.handle)
      : null,
    sources: Object.freeze(sources),
  });
}
