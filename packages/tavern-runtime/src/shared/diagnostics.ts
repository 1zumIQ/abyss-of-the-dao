import {
  workshopTavernFailureDiagnosticSchemaV4,
  type WorkshopTavernFailureDiagnostic,
} from '@daoyuan/domain/tavern';
import { z } from 'zod';

type FailureReason = NonNullable<WorkshopTavernFailureDiagnostic['reason']>;
/** How long a caller waits for one host read before it reports `host-operation-timeout`. */
export const HOST_READ_TIMEOUT_MS = 30_000;
const hostFailureCode = 'DAOYUAN_WORKSHOP_HOST_FAILURE';
const hostFailureOwner = 'daoyuan-workshop-tavern-owner';
export const workshopTavernMutationNotSubmittedSchema = z.object({
  code: z.literal('DAOYUAN_WORKSHOP_MUTATION_NOT_SUBMITTED'),
  owner: z.literal(hostFailureOwner),
});
const hostFailureSchema = z.object({
  code: z.literal(hostFailureCode),
  owner: z.literal(hostFailureOwner),
  reason: workshopTavernFailureDiagnosticSchemaV4.shape.reason.unwrap(),
  providerStatus: workshopTavernFailureDiagnosticSchemaV4.shape.providerStatus,
});

/** Local typed cause. Only the fixed reason/status crosses the host boundary. */
export class WorkshopTavernHostError extends TypeError {
  readonly code = hostFailureCode;
  readonly owner = hostFailureOwner;

  constructor(
    readonly reason: FailureReason,
    message: string,
    options?: ErrorOptions,
    readonly providerStatus?: number,
  ) {
    super(message, options);
    this.name = 'WorkshopTavernHostError';
  }
}

export function diagnoseTavernHostFailure(error: unknown): Pick<
  WorkshopTavernFailureDiagnostic, 'reason' | 'providerStatus'
> {
  // Owner bridge and controller are separately bundled: their constructors
  // need not be identical even when they execute in the same Tavern window.
  try {
    // The existing owner wraps pre-submission failures once to preserve its
    // write admission proof. Inspect only that known wrapper, not arbitrary causes.
    const notSubmitted = workshopTavernMutationNotSubmittedSchema.safeParse(error);
    const cause: unknown = notSubmitted.success ? Reflect.get(error as object, 'cause') : error;
    const hostFailure = hostFailureSchema.safeParse(cause);
    if (hostFailure.success) {
      return {
        reason: hostFailure.data.reason,
        ...(hostFailure.data.providerStatus === undefined ? {} : { providerStatus: hostFailure.data.providerStatus }),
      };
    }
    if (cause instanceof z.ZodError) {
      return { reason: cause.issues.some(issue => issue.code === 'too_big')
        ? 'size-limit-exceeded' : 'schema-invalid' };
    }
  } catch {
    // A foreign error getter must not prevent delivery of the original failure.
  }
  return { reason: 'unexpected-error' };
}
