import {
  WORKSHOP_TAVERN_READ_LIMITS,
  WorkshopTavernSnapshotLimitError,
  countWorkshopTavernSnapshotRecords,
  encodeWorkshopTavernSnapshotBytes,
  measureWorkshopTavernSnapshotBytes,
  type WorkshopTavernFailureDiagnostic,
  type WorkshopTavernSnapshotV4,
} from '@daoyuan/domain/tavern';
import { WorkshopTavernAdapterError } from '../adapters';

/** Where a snapshot is admitted: a capture encodes it, a projected target is only measured. */
type WorkshopTavernSnapshotAdmissionStage = Extract<
  WorkshopTavernFailureDiagnostic['stage'],
  'snapshot-encoding' | 'target-materialization'
>;

function admit<T>(
  snapshot: WorkshopTavernSnapshotV4,
  stage: WorkshopTavernSnapshotAdmissionStage,
  operation: (snapshot: WorkshopTavernSnapshotV4) => T,
): T {
  if (countWorkshopTavernSnapshotRecords(snapshot) > WORKSHOP_TAVERN_READ_LIMITS.entries) {
    throw new WorkshopTavernAdapterError({
      stage, field: 'snapshot', reason: 'size-limit-exceeded',
    });
  }
  try {
    return operation(snapshot);
  } catch (error) {
    throw new WorkshopTavernAdapterError(
      { stage, field: 'snapshot',
        ...(error instanceof WorkshopTavernSnapshotLimitError ? { reason: 'size-limit-exceeded' as const } : {}) },
      { cause: error },
    );
  }
}

/**
 * The one record and byte admission of a complete snapshot, shared by capture
 * and by the target projection so both refuse the same snapshots.
 */
export function admitWorkshopTavernSnapshot(
  snapshot: WorkshopTavernSnapshotV4,
  stage: WorkshopTavernSnapshotAdmissionStage,
): Uint8Array {
  return admit(snapshot, stage, encodeWorkshopTavernSnapshotBytes);
}

/** The same admission without allocating the encoded bytes. */
export function admitWorkshopTavernSnapshotSize(
  snapshot: WorkshopTavernSnapshotV4,
  stage: WorkshopTavernSnapshotAdmissionStage,
): void {
  admit(snapshot, stage, measureWorkshopTavernSnapshotBytes);
}

/** A complete snapshot that admission refused for its records or bytes. */
export function isWorkshopTavernSnapshotCapacityError(
  error: unknown,
): error is WorkshopTavernAdapterError {
  return error instanceof WorkshopTavernAdapterError
    && error.diagnostic.field === 'snapshot'
    && error.diagnostic.reason === 'size-limit-exceeded';
}
