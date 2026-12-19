import {
  workshopTavernMigrationPackages,
  type WorkshopTavernInstallationInspectionV1,
  type WorkshopTavernInstallationRecordV1,
  type WorkshopTavernMigrationPackages,
} from '@daoyuan/domain/tavern';

export type WorkshopMigrationSource = Readonly<{
  record: WorkshopTavernInstallationRecordV1 | null;
  handle: string;
  switches?: NonNullable<WorkshopTavernInstallationInspectionV1['switchSources']>[number]['switches'];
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
  const sources = inspection.records.flatMap((record): WorkshopMigrationSource[] => {
    const packages = workshopTavernMigrationPackages(record.installation);
    const switches = inspection.switchSources?.find(source => source.recordHandle === record.handle)?.switches;
    if (packages.length === 0 && !switches) return [];
    return [{
      record,
      handle: record.handle,
      switches,
      label: record.owner.displayName ?? record.worldbookName,
      packages,
    }];
  });
  for (const source of inspection.switchSources ?? []) {
    if (source.recordHandle === null) sources.push({
      record: null, handle: inspection.inspectionId + '-' + sources.length, label: source.label, packages: [], switches: source.switches,
    });
  }
  return sources;
}
