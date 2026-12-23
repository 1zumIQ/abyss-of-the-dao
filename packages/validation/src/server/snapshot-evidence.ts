import 'server-only';

import { workshopValidationSnapshots } from '@daoyuan/database/workshop/schema';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import type { SQL } from 'drizzle-orm';

import {
  validationSnapshotIdentitySelection,
  validationSnapshotLineageSelection,
  type ValidationSnapshotIdentityRow,
} from './canonical';

type ValidationSnapshotIdentityKey = keyof ValidationSnapshotIdentityRow;

// A subquery exposes raw SQL only under an alias; each identity key is its own.
const aliasedSnapshotIdentitySelection = Object.fromEntries(
  Object.entries(validationSnapshotIdentitySelection).map(([key, value]) => [
    key,
    (value as SQL<unknown>).as(key),
  ]),
) as Readonly<Record<ValidationSnapshotIdentityKey, SQL.Aliased<unknown>>>;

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
    ...aliasedSnapshotIdentitySelection,
  }).from(workshopValidationSnapshots).as('validation_snapshot_evidence');
}

/** The envelope identity columns of a joined snapshot, as a `ValidationSnapshotIdentityRow`. */
export function validationSnapshotEvidenceIdentitySelection(
  snapshots: ReturnType<typeof validationSnapshotEvidenceSubquery>,
): Readonly<Record<ValidationSnapshotIdentityKey, SQL.Aliased<unknown>>> {
  return Object.fromEntries(
    Object.keys(aliasedSnapshotIdentitySelection).map((key) => [
      key,
      snapshots[key as ValidationSnapshotIdentityKey],
    ]),
  ) as Readonly<Record<ValidationSnapshotIdentityKey, SQL.Aliased<unknown>>>;
}
