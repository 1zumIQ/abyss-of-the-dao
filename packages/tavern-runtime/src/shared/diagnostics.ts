import {
  workshopTavernFailureDiagnosticSchemaV8,
  type WorkshopTavernFailureDiagnostic,
} from '@daoyuan/domain/tavern';
import * as z from 'zod';

import {
  HOST_FAILURE_OWNER,
  MUTATION_NOT_SUBMITTED_CODE,
  readStatedFailureReason,
} from '../host-operations/errors';
import { readHostFailureEvidence } from '../host-operations/report';

export const workshopTavernMutationNotSubmittedSchema = z.object({
  code: z.literal(MUTATION_NOT_SUBMITTED_CODE),
  owner: z.literal(HOST_FAILURE_OWNER),
});
const failureReasonSchema = workshopTavernFailureDiagnosticSchemaV8.shape.reason.unwrap();
const providerStatusSchema = workshopTavernFailureDiagnosticSchemaV8.shape.providerStatus;

/**
 * The wire diagnostic for one failure: the reason and status its report
 * states, limited to those the host contract defines.
 */
export function diagnoseTavernHostFailure(error: unknown): Pick<
  WorkshopTavernFailureDiagnostic, 'reason' | 'providerStatus'
> {
  const reason = failureReasonSchema.safeParse(readStatedFailureReason(error));
  if (!reason.success) return { reason: 'unexpected-error' };
  const providerStatus = providerStatusSchema.safeParse(readHostFailureEvidence(error).providerStatus);
  return {
    reason: reason.data,
    ...(providerStatus.success && providerStatus.data !== undefined
      ? { providerStatus: providerStatus.data }
      : {}),
  };
}
