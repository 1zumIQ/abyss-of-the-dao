import { throwWorkshopRebaselineOperationError } from './rebaseline-errors';

export async function runWorkshopRegistryPublicationWindow(
  operations: Readonly<{
    openWriteWindow(): Promise<void>;
    publishReconciliation(): Promise<void>;
    waitForCertification(): Promise<void>;
    restoreReadOnlyFence(): Promise<void>;
  }>,
): Promise<void> {
  let publicationFailure: unknown;
  try {
    await operations.openWriteWindow();
    await operations.publishReconciliation();
    await operations.waitForCertification();
  } catch (error) {
    publicationFailure = error;
  }

  let restorationFailure: unknown;
  try {
    await operations.restoreReadOnlyFence();
  } catch (error) {
    restorationFailure = error;
  }

  if (restorationFailure !== undefined) {
    return throwWorkshopRebaselineOperationError(
      restorationFailure,
      publicationFailure === undefined ? [] : [publicationFailure],
      {
        code: 'REGISTRY_WRITE_FENCE_RESTORATION_FAILED',
        mutationPerformed: true,
      },
    );
  }
  if (publicationFailure !== undefined) {
    return throwWorkshopRebaselineOperationError(publicationFailure, [], {
      code: 'EMPTY_REGISTRY_PUBLICATION_FAILED',
      mutationPerformed: true,
    });
  }
}
