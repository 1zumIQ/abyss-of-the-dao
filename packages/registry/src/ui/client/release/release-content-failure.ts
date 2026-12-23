import { RegistryClientProfileLimitExceededError } from '@daoyuan/domain/registry/snapshot';
import { WorkshopConsumerReleaseContentError } from '@daoyuan/registry/client';
import { workshopClientFailureDetails } from '@daoyuan/workshop-observability/browser-reporter';
import type { WorkshopFailureDetailsData } from '@daoyuan/workshop-observability/support';

/** The copyable details of a release read, with the budget that refused it when one did. */
export function releaseContentFailureDetails(
  error: unknown,
  operation: 'load_release_document' | 'query_release_document',
  packageId: string,
): WorkshopFailureDetailsData {
  const violation = error instanceof WorkshopConsumerReleaseContentError
    && error.cause instanceof RegistryClientProfileLimitExceededError ? error.cause : null;
  return {
    ...workshopClientFailureDetails(error, { subsystem: 'registry', operation }),
    packageId,
    profileViolation: violation && { budget: violation.budget, actual: violation.actual, limit: violation.limit },
  };
}
