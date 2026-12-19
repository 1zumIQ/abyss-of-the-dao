import {
  workshopTavernMigrationPackages,
  type WorkshopTavernInstallationInspectionV1,
  type WorkshopTavernInstallationRecordV1,
  type WorkshopTavernMigrationPackages,
} from '@daoyuan/domain/tavern';

export type WorkshopMigrationSource = Readonly<{
  record: WorkshopTavernInstallationRecordV1;
  /** The owner card's name when known, else the Worldbook's. */
  label: string;
  /** Only manually installed packages move; dependencies resolve again on this card. */
  packages: WorkshopTavernMigrationPackages;
}>;

/**
 * Copying package identities needs only a readable installation list. Book
 * ownership and repair actions govern host writes, not this preview input.
 */
export function buildWorkshopMigrationSources(
  inspection: WorkshopTavernInstallationInspectionV1,
): readonly WorkshopMigrationSource[] {
  return inspection.records.flatMap((record): WorkshopMigrationSource[] => {
    const packages = workshopTavernMigrationPackages(record.installation);
    if (packages.length === 0) return [];
    return [{
      record,
      label: record.owner.displayName ?? record.worldbookName,
      packages,
    }];
  });
}
