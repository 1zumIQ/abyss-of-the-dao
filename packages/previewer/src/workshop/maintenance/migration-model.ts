import type {
  WorkshopTavernInstallationInspectionV1,
  WorkshopTavernInstallationRecordV1,
} from '@daoyuan/domain/tavern';

import type { WorkshopDoctorModel } from './doctor-model';

export type WorkshopMigrationSource = Readonly<{
  record: WorkshopTavernInstallationRecordV1;
  /** The owner card's name when known, else the Worldbook's. */
  label: string;
  /** Only manually installed packages move; dependencies resolve again on this card. */
  packages: readonly Readonly<{ packageId: string; displayName: string; version: string }>[];
}>;

/**
 * Whether the current card can receive a copy migration. The host offers
 * `migration-source` only while the card links and claims no Workshop book,
 * so a card with an installation, or with problems still open, lists none.
 */
export type WorkshopMigrationModel = Readonly<{
  blocked: 'current-installation' | 'doctor-open' | null;
  sources: readonly WorkshopMigrationSource[];
}>;

export function buildWorkshopMigrationModel(
  inspection: WorkshopTavernInstallationInspectionV1,
  doctor: WorkshopDoctorModel,
): WorkshopMigrationModel {
  const currentInstallation = inspection.currentCard.managedHandle !== null
    || inspection.records.some((record) => (
      record.owner.linkedByCurrentCard || record.owner.relation === 'current'
    ));
  const blocked = !doctor.healthy
    ? 'doctor-open'
    : currentInstallation ? 'current-installation' : null;
  const sources = blocked !== null ? [] : inspection.records.flatMap((record): WorkshopMigrationSource[] => {
    if (!record.actions.includes('migration-source') || record.installation === null) return [];
    const packages = record.installation.packages
      .filter(({ installationOwnership }) => installationOwnership === 'manual')
      .map(({ packageId, displayName, version }) => Object.freeze({ packageId, displayName, version }));
    if (packages.length === 0) return [];
    return [Object.freeze({
      record,
      label: record.owner.displayName ?? record.worldbookName,
      packages: Object.freeze(packages),
    })];
  });
  return Object.freeze({ blocked, sources: Object.freeze(sources) });
}
