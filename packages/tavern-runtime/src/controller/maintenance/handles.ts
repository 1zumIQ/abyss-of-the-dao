import type {
  WorkshopTavernFailureDiagnostic,
  WorkshopTavernHostMessage,
  WorkshopTavernMaintenanceRepairOperationV1,
  WorkshopTavernMaintenanceRepairV1,
} from '@daoyuan/domain/tavern';

import type { ClassifiedInstallationRecord } from './classify';

/**
 * The opaque handles of the session's latest inspection. A handle resolves
 * only through the table that issued it; a new inspection, a mutation
 * terminal, a cancellation or a character change replaces or clears it.
 */
export type MaintenanceHandleTable = Readonly<{
  inspectionId: string;
  records: ReadonlyMap<string, ClassifiedInstallationRecord>;
}>;

export type ResolvedMaintenanceRepair = Readonly<{
  op: WorkshopTavernMaintenanceRepairOperationV1;
  record: ClassifiedInstallationRecord;
}>;

type FailureCode = Extract<WorkshopTavernHostMessage, { type: 'failure' }>['code'];

/**
 * An expected refusal of a maintenance request, never a host fault: the
 * frame named an expired inspection or an unsupported repair, or the fresh
 * state no longer allows it. Nothing was written.
 */
export class WorkshopTavernMaintenanceRejection extends TypeError {
  constructor(
    readonly code: Extract<FailureCode, 'stale' | 'input-invalid' | 'host-incompatible'>,
    readonly diagnostic: WorkshopTavernFailureDiagnostic,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'WorkshopTavernMaintenanceRejection';
  }
}

/** The session's latest inspection, when the request names it; any other is expired. */
export function requireMaintenanceInspection(
  table: MaintenanceHandleTable | null,
  inspectionId: string,
): MaintenanceHandleTable {
  if (table === null || table.inspectionId !== inspectionId) {
    throw new WorkshopTavernMaintenanceRejection('stale', {
      stage: 'installation-maintenance',
      field: 'inspection',
      reason: 'inspection-expired',
    }, 'Workshop installation inspection expired');
  }
  return table;
}

/** Resolves each requested repair to the record the inspection offered it on. */
export function resolveMaintenanceRepairs(
  table: MaintenanceHandleTable | null,
  inspectionId: string,
  repairs: readonly WorkshopTavernMaintenanceRepairV1[],
): readonly ResolvedMaintenanceRepair[] {
  const { records } = requireMaintenanceInspection(table, inspectionId);
  return repairs.map(({ op, handle }) => {
    const record = records.get(handle);
    if (record === undefined || !record.actions.includes(op)) {
      throw new WorkshopTavernMaintenanceRejection('input-invalid', {
        stage: 'installation-maintenance',
        field: 'repair-selection',
        reason: 'repair-unsupported',
      }, 'Workshop installation repair is not offered for this record');
    }
    return { op, record };
  });
}
