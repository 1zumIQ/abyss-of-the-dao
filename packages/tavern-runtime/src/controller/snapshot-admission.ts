import {
  WorkshopTavernSnapshotLimitError,
  countWorkshopTavernSnapshotRecords,
  createWorkshopTavernSnapshotWriter,
  measureWorkshopTavernSnapshotBytes,
  measureWorkshopTavernSnapshotWithRegexScope,
  type WorkshopTavernFailureDiagnostic,
  type WorkshopTavernSnapshotV4,
} from '@daoyuan/domain/tavern';
import { WORKSHOP_TAVERN_READ_LIMITS } from '@daoyuan/domain/tavern/read-limits';
import { WorkshopTavernAdapterError } from '../adapters';

/** Where a snapshot is admitted: when captured or projected from an apply target. */
type WorkshopTavernSnapshotAdmissionStage = Extract<
  WorkshopTavernFailureDiagnostic['stage'],
  'snapshot-encoding' | 'target-materialization'
>;

function withSnapshotDiagnostic<Result>(
  stage: WorkshopTavernSnapshotAdmissionStage,
  operation: () => Result,
): Result {
  try {
    return operation();
  } catch (error) {
    throw new WorkshopTavernAdapterError(
      { stage, field: 'snapshot',
        ...(error instanceof WorkshopTavernSnapshotLimitError ? { reason: 'size-limit-exceeded' as const } : {}) },
      { cause: error },
    );
  }
}

/** Keep the validated projection for replay, never the transferred buffer. */
export function encodeAdmittedWorkshopTavernSnapshot(snapshot: WorkshopTavernSnapshotV4, length: number) {
  return withSnapshotDiagnostic('snapshot-encoding', () => {
    const encode = createWorkshopTavernSnapshotWriter(snapshot, length);
    return { encode, bytes: encode() };
  });
}

/** Admit the projected snapshot without allocating wire bytes. */
export function admitWorkshopTavernSnapshotSize(
  snapshot: WorkshopTavernSnapshotV4,
  stage: WorkshopTavernSnapshotAdmissionStage,
): number {
  if (countWorkshopTavernSnapshotRecords(snapshot) > WORKSHOP_TAVERN_READ_LIMITS.entries) {
    throw new WorkshopTavernAdapterError({
      stage, field: 'snapshot', reason: 'size-limit-exceeded',
    });
  }
  return withSnapshotDiagnostic(stage, () => measureWorkshopTavernSnapshotBytes(snapshot));
}

/** A complete snapshot that admission refused for its records or bytes. */
export function isWorkshopTavernSnapshotCapacityError(
  error: unknown,
): error is WorkshopTavernAdapterError {
  return error instanceof WorkshopTavernAdapterError
    && error.diagnostic.field === 'snapshot'
    && error.diagnostic.reason === 'size-limit-exceeded';
}

/** An optional scope must fit in full, including unusable records. */
export function admitExternalRegexScope(
  snapshot: WorkshopTavernSnapshotV4,
  length: number,
  external: WorkshopTavernSnapshotV4['externalRegexes'],
  unusable: WorkshopTavernSnapshotV4['unusableItems'],
): number | null {
  const records = countWorkshopTavernSnapshotRecords(snapshot) + external.length + unusable.length;
  if (records > WORKSHOP_TAVERN_READ_LIMITS.entries) return null;
  const total = withSnapshotDiagnostic('snapshot-encoding', () =>
    measureWorkshopTavernSnapshotWithRegexScope(snapshot, length, external, unusable));
  return total <= WORKSHOP_TAVERN_READ_LIMITS.snapshotBytes ? total : null;
}
