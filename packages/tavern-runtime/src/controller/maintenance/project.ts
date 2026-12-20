import {
  WORKSHOP_TAVERN_MAINTENANCE_LIMITS,
  boundWorkshopTavernMaintenanceDisplayName,
  workshopTavernFailureDiagnosticSchemaV4,
  type WorkshopTavernInstallationInspectionV1,
  type WorkshopTavernInstallationRecordV1,
} from '@daoyuan/domain/tavern';

import type { ClassifiedInstallationRecord, InstallationMaintenanceView } from './classify';
import type { MaintenanceHandleTable } from './handles';

function projectRecord(
  handle: string,
  record: ClassifiedInstallationRecord,
): WorkshopTavernInstallationRecordV1 {
  const name = boundWorkshopTavernMaintenanceDisplayName(record.worldbookName);
  // Inspection records keep the host v9 vocabulary. Their diagnostics describe
  // reads, which never name a write conflict, so this drops nothing.
  const diagnostic = workshopTavernFailureDiagnosticSchemaV4.safeParse(record.diagnostic);
  return {
    handle,
    worldbookName: name.name,
    nameTruncated: name.truncated,
    status: record.status,
    reasons: [...record.reasons],
    owner: {
      ...record.owner,
      displayName: record.owner.displayName === null
        ? null
        : boundWorkshopTavernMaintenanceDisplayName(record.owner.displayName).name,
    },
    installation: record.ledger === null
      ? null
      : {
          revision: record.ledger.revision,
          replacementCount: record.ledger.replacements.length,
          packages: record.ledger.packages.map((pkg) => ({
            packageId: pkg.packageId,
            displayName: pkg.displayName,
            version: pkg.version,
            installationOwnership: pkg.installationOwnership,
          })),
        },
    ...(diagnostic.success ? { diagnostic: diagnostic.data } : {}),
    actions: [...record.actions],
  };
}

/**
 * The wire inspection and the handle table that alone can resolve it.
 * Records past the wire budget are counted and get no handle, so they cannot
 * be repaired until a later inspection lists them.
 */
export function projectInstallationInspection(
  view: InstallationMaintenanceView,
  createOpaqueId: () => string,
): Readonly<{ inspection: WorkshopTavernInstallationInspectionV1; table: MaintenanceHandleTable }> {
  const listed = view.records.slice(0, WORKSHOP_TAVERN_MAINTENANCE_LIMITS.records);
  const handles = listed.map(() => createOpaqueId());
  const inspectionId = createOpaqueId();
  const managed = listed.findIndex((record) => (
    record.kind === 'book' && record.worldbookName === view.currentCard.managedWorldbookName
  ));
  return {
    inspection: {
      inspectionId,
      coverage: { ...view.coverage },
      currentCard: {
        displayName: boundWorkshopTavernMaintenanceDisplayName(view.currentCard.displayName).name,
        managedHandle: managed === -1 ? null : handles[managed]!,
        ownershipBlocked: view.currentCard.ownershipBlocked,
      },
      records: listed.map((record, index) => projectRecord(handles[index]!, record)),
      omittedRecordCount: view.records.length - listed.length,
    },
    table: Object.freeze({
      inspectionId,
      records: new Map(listed.map((record, index) => [handles[index]!, record])),
    }),
  };
}
