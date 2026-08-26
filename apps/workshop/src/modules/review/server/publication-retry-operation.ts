import 'server-only';

import { z } from 'zod';
import { requireWorkshopCapability } from '@/modules/identity/domain';
import type { WorkshopRequestIdentity } from '@/modules/identity/server/request-actor';
import { commitWorkshopProfileMutation } from '@/modules/identity/server/profile-persistence';
import {
  releasePublicationIdSchema,
  workshopPublicationRetryMutationSchemaV1,
} from '@/modules/publication/domain';
import {
  getWorkshopPublicationAdministrationService,
} from '@/modules/publication/server/administration-runtime';
import {
  getWorkshopPublicationAdministrationMutationService,
} from '@/modules/publication/server/request-orchestration-runtime';
import { getWorkshopWorkflowDispatchService } from '@/platform/providers/workflow-dispatch-runtime';
import type { WorkshopDatabaseTransaction } from '@/platform/database/contract';

import {
  projectPublicationStatus,
  requirePublicationReviewCapability,
} from './publication-read-operations';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

export const workshopPublicationRetryRequestSchema = z.strictObject({
  releasePublicationId: releasePublicationIdSchema,
  clientRequestId: z.uuidv7(),
});

export type WorkshopPublicationRetryRequest = z.infer<
  typeof workshopPublicationRetryRequestSchema
>;

const publicationDispatchPreparationSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('ready') }),
  z.strictObject({ status: z.literal('terminal') }),
]);
const manualRetryRegistrationSchema = z.strictObject({
  changed: z.boolean(),
  preparation: publicationDispatchPreparationSchema,
});

export async function retryWorkshopPublication(
  identity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>,
  request: Request,
  input: WorkshopPublicationRetryRequest,
  environment: WorkshopEnvironment,
): Promise<z.input<typeof workshopPublicationRetryMutationSchemaV1>> {
  const mutation = await identity.withMutationActor(
    request,
    async (actor, transaction) => {
      requireWorkshopCapability(actor, 'review_mod');
      return commitWorkshopProfileMutation(
        manualRetryRegistrationSchema.parse(
          await getWorkshopPublicationAdministrationMutationService()
            .registerManualRetry({
              actor,
              transaction,
              releasePublicationId: input.releasePublicationId,
              clientRequestId: input.clientRequestId,
            }),
        ),
      );
    },
    environment,
  );
  const registration = mutation.result;
  if (registration.changed && registration.preparation.status === 'ready') {
    await getWorkshopWorkflowDispatchService().dispatch({
      kind: 'publication',
      releasePublicationId: input.releasePublicationId,
    });
  }
  const status = projectPublicationStatus(
    await getWorkshopPublicationAdministrationService().readPublicationStatus(
      input.releasePublicationId,
    ),
  );
  requirePublicationReviewCapability(mutation.actor, status.packageId);
  return workshopPublicationRetryMutationSchemaV1.parse({
    value: status,
    changed: registration.changed,
  });
}
