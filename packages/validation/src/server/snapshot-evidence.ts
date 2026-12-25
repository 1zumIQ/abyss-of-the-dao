import 'server-only';

import { workshopValidationSnapshots } from '@daoyuan/database/workshop/schema';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

import { validationSnapshotEnvelopeIdentity, validationSnapshotLineageSelection } from './canonical';

/**
 * Validation snapshots with their relational identity and the identity copy
 * inside their envelope, joined by `snapshotId`, for reads that check a run's
 * snapshot against its Draft and submission.
 */
export function validationSnapshotEvidenceSubquery(
  transaction: WorkshopDatabaseTransaction,
) {
  return transaction.select({
    snapshotId: workshopValidationSnapshots.snapshotId,
    payloadBytes: workshopValidationSnapshots.payloadBytes,
    ...validationSnapshotLineageSelection,
    envelopeIdentity: validationSnapshotEnvelopeIdentity.as('envelope_identity'),
  }).from(workshopValidationSnapshots).as('validation_snapshot_evidence');
}
