import {
  WORKSHOP_MUTATION_OUTCOME_MISMATCH,
  WorkshopMutationError,
} from '@daoyuan/workshop-client/shell/client-http';

import type { PackageAvailability, ReleaseAvailability } from './commands';

type ExpectedModerationMutationOutcome = Readonly<{
  availability: PackageAvailability | ReleaseAvailability;
  availabilityRevision: number;
  availabilityUpdatedAt: string;
  mutationId: string;
  packageId: string;
  packageRecordId: string;
  releaseId?: string;
}>;

type ModerationMutationOutcome = Readonly<{
  availability: PackageAvailability | ReleaseAvailability;
  availabilityRevision: number | null;
  availabilityUpdatedAt: string | null;
  changed: boolean;
  mutationId: string | null;
  packageId: string;
  packageRecordId: string;
  releaseId?: string;
}>;

function mismatch(): never {
  throw new WorkshopMutationError(
    "The returned state differs from the current request. Reloading the state.",
    200,
    WORKSHOP_MUTATION_OUTCOME_MISMATCH,
    true,
    null,
    undefined,
    'response-incompatible',
  );
}

/** Confirms that a valid success Envelope is the exact outcome of this command. */
export function assertModerationMutationOutcome(
  expected: ExpectedModerationMutationOutcome,
  actual: ModerationMutationOutcome,
): void {
  const nextRevision = expected.availabilityRevision + 1;
  if (
    !Number.isSafeInteger(nextRevision)
    || actual.changed !== true
    || actual.mutationId !== expected.mutationId
    || actual.packageRecordId !== expected.packageRecordId
    || actual.packageId !== expected.packageId
    || actual.releaseId !== expected.releaseId
    || actual.availability !== expected.availability
    || actual.availabilityRevision !== nextRevision
    || actual.availabilityUpdatedAt === null
    || Date.parse(actual.availabilityUpdatedAt)
      <= Date.parse(expected.availabilityUpdatedAt)
  ) {
    mismatch();
  }
}
