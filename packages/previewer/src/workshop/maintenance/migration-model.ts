import type {
  WorkshopTavernInstallationInspectionV1,
  WorkshopTavernInstallationRecordV1,
} from '@daoyuan/domain/tavern';

export type WorkshopMigrationSource = Readonly<{
  record: WorkshopTavernInstallationRecordV1;
  /** The owner card's name when known, else the Worldbook's. */
  label: string;
  /** Only manually installed packages move; dependencies resolve again on this card. */
  packages: readonly Readonly<{ packageId: string; displayName: string }>[];
}>;

/**
 * Copying package identities needs only a readable installation list. Book
 * ownership and repair actions govern host writes, not this preview input.
 */
export function buildWorkshopMigrationSources(
  inspection: WorkshopTavernInstallationInspectionV1,
): readonly WorkshopMigrationSource[] {
  return inspection.records.flatMap((record): WorkshopMigrationSource[] => {
    const packages = record.installation?.packages
      .filter(({ installationOwnership }) => installationOwnership === 'manual')
      .map(({ packageId, displayName }) => ({ packageId, displayName })) ?? [];
    if (packages.length === 0) return [];
    return [{
      record,
      label: record.owner.displayName ?? record.worldbookName,
      packages,
    }];
  });
}
