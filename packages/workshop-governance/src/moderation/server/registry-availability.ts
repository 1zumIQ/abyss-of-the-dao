import 'server-only';

/**
 * Transaction-scoped bridge to the public Registry projection. Moderation owns
 * the availability change; Registry freezes and enqueues its current authority
 * in the same transaction or rejects the change, so the two durable facts
 * cannot diverge. The delivery composition supplies Registry's producer.
 */
export interface WorkshopModerationRegistryAvailability<Transaction> {
  lockPackageWithdrawalReservation(
    transaction: Transaction,
    packageRecordId: string,
  ): Promise<
    | Readonly<{ status: 'clear' }>
    | Readonly<{ status: 'blocked' }>
    | Readonly<{
      status: 'integrity';
      requestId: string;
      requestStatus: string;
      snapshotStatus: string | null;
      cause?: unknown;
    }>
  >;
  prepareCurrentPackageAvailability(
    transaction: Transaction,
    packageRecordId: string,
  ): Promise<Readonly<{ requestId: string }>>;
  prepareCurrentReleaseAvailability(
    transaction: Transaction,
    input: Readonly<{ packageRecordId: string; releaseId: string }>,
  ): Promise<Readonly<{ requestId: string; kind: string }>>;
}
