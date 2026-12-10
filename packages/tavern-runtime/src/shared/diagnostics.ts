import {
  workshopTavernFailureDiagnosticSchemaV6,
  type WorkshopTavernFailureDiagnostic,
} from '@daoyuan/domain/tavern';
import { z } from 'zod';

import {
  HOST_FAILURE_OWNER,
  MUTATION_NOT_SUBMITTED_CODE,
  readFailureReason,
  readHostFailure,
} from '../host-operations/errors';

export const workshopTavernMutationNotSubmittedSchema = z.object({
  code: z.literal(MUTATION_NOT_SUBMITTED_CODE),
  owner: z.literal(HOST_FAILURE_OWNER),
});
const failureReasonSchema = workshopTavernFailureDiagnosticSchemaV6.shape.reason.unwrap();
const providerStatusSchema = workshopTavernFailureDiagnosticSchemaV6.shape.providerStatus;

/**
 * The wire diagnostic for one failure: the reason it states, limited to the
 * reasons and statuses the host contract defines. Unlike a report, it does not
 * search arbitrary causes.
 */
export function diagnoseTavernHostFailure(error: unknown): Pick<
  WorkshopTavernFailureDiagnostic, 'reason' | 'providerStatus'
> {
  // Owner bridge and controller are separately bundled: their constructors
  // need not be identical even when they execute in the same Tavern window.
  try {
    const reason = failureReasonSchema.safeParse(readFailureReason(error));
    if (reason.success) {
      const providerStatus = providerStatusSchema.safeParse(readHostFailure(error)?.providerStatus);
      return {
        reason: reason.data,
        ...(providerStatus.success && providerStatus.data !== undefined
          ? { providerStatus: providerStatus.data }
          : {}),
      };
    }
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Only a foreign error's getter throws here; the original failure is still delivered, classified as unexpected-error.
  } catch {
    // A foreign error getter must not prevent delivery of the original failure.
  }
  return { reason: 'unexpected-error' };
}
