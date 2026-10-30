import 'server-only';

/** An unpublished package whose deletion is about to cascade its submissions and their history. */
export type UnpublishedPackageDeletionSubject = Readonly<{
  packageRecordId: string;
  requestedAt: Date;
}>;

/**
 * Joins an unpublished package's deletion transaction after its eligibility
 * checks and before the package row is deleted, so a capability can hand
 * objects its cascaded rows recorded to independent cleanup. It returns the
 * cleanup outbox IDs to hand off once the deletion commits; a throw rolls the
 * deletion back.
 */
export type UnpublishedPackageDeletionParticipant<Transaction> = (
  transaction: Transaction,
  subject: UnpublishedPackageDeletionSubject,
) => Promise<readonly string[]>;
