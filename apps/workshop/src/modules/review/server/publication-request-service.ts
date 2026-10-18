import 'server-only';

import { z } from 'zod';

import { packageVersionSchema } from '@/modules/content/domain';
import {
  hasWorkshopReviewCapability,
  requireWorkshopCapability,
  WorkshopIdentityError,
  type WorkshopActor,
} from '@/modules/identity/domain';
import {
  type WorkshopRequestIdentity,
} from '@/modules/identity/server/request-actor';
import {
  commitWorkshopProfileMutation,
} from '@/modules/identity/server/profile-persistence';
import {
  WORKSHOP_PUBLICATION_STATUS_MAX_ATTEMPTS,
  packageReleaseIdSchema,
  publicationAttemptDataSchemaV1,
  publicationPackageIdSchema,
  releasePublicationIdSchema,
  releasePublicationStatusSchema,
  workshopPublicationRetryMutationSchemaV1,
  workshopPublicationStatusDataSchemaV1,
  type GetWorkshopPublicationStatusInputV1,
  type RetryWorkshopPublicationInputV1,
  type WorkshopPublicationStatusDataV1,
} from '@/modules/publication/domain';
import { publicationError } from '@/modules/publication/server/publication-error';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

const publicationStatusReadSchema = z.object({
  releasePublicationId: releasePublicationIdSchema,
  packageId: publicationPackageIdSchema,
  version: packageVersionSchema,
  status: releasePublicationStatusSchema,
  executable: z.boolean(),
  releaseId: packageReleaseIdSchema.nullable(),
  attemptCount: z.number().int().nonnegative().safe(),
  attempts: z.array(publicationAttemptDataSchemaV1)
    .max(WORKSHOP_PUBLICATION_STATUS_MAX_ATTEMPTS),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
});

const publicationDispatchPreparationSchema = z.discriminatedUnion('status', [
  // The publication service also carries the exact Workflow input. This
  // application boundary strips it because dispatch is addressed by ID.
  z.object({ status: z.literal('ready') }),
  z.strictObject({ status: z.literal('terminal') }),
]);

const manualRetryRegistrationSchema = z.strictObject({
  changed: z.boolean(),
  preparation: publicationDispatchPreparationSchema,
});

const legacyRetryConfigurationResultSchema = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('not_legacy') }),
  z.strictObject({
    status: z.literal('handled'),
    changed: z.boolean(),
    preparation: publicationDispatchPreparationSchema,
  }),
]);

type ManualRetryRegistration = z.infer<typeof manualRetryRegistrationSchema>;

export type WorkshopPublicationRequestService = Readonly<{
  getPublicationStatus: (
    request: Request,
    input: GetWorkshopPublicationStatusInputV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopPublicationStatusDataV1>;
  retryPublication: (
    request: Request,
    input: RetryWorkshopPublicationInputV1,
    environment?: WorkshopEnvironment,
  ) => Promise<z.input<typeof workshopPublicationRetryMutationSchemaV1>>;
}>;

export type WorkshopPublicationAdministrationPort = Readonly<{
  readPublicationStatus: (releasePublicationId: string) => Promise<unknown>;
}>;

export type WorkshopPublicationAdministrationMutationPort<Transaction> = Readonly<{
  registerManualRetry: (record: Readonly<{
    actor: WorkshopActor;
    transaction: Transaction;
    releasePublicationId: string;
    clientRequestId: string;
  }>) => Promise<unknown>;
}>;

export type WorkshopPublicationAttemptDispatcher = Readonly<{
  dispatchRegisteredAttempt: (releasePublicationId: string) => Promise<void>;
}>;

export type WorkshopLegacyPublicationRetryConfigurationPort<Transaction> = Readonly<{
  configureForRetry: (record: Readonly<{
    actor: WorkshopActor;
    transaction: Transaction;
    releasePublicationId: string;
    clientRequestId: string;
  }>) => Promise<unknown>;
}>;

export type CreateWorkshopPublicationRequestServiceOptions<Transaction> = Readonly<{
  identity: WorkshopRequestIdentity<Transaction>;
  administration: WorkshopPublicationAdministrationPort;
  administrationMutation: WorkshopPublicationAdministrationMutationPort<Transaction>;
  legacyConfiguration: WorkshopLegacyPublicationRetryConfigurationPort<Transaction>;
  dispatcher: WorkshopPublicationAttemptDispatcher;
}>;

function authenticationRequired(): WorkshopIdentityError {
  return new WorkshopIdentityError(
    'AUTHENTICATION_REQUIRED',
    'A verified Discord session is required for Workshop publication review',
  );
}

function requirePublicationReviewCapability(
  actor: WorkshopActor,
  packageId: string,
): void {
  const packageType = packageId.startsWith('dlc:') ? 'dlc' : 'mod';
  if (hasWorkshopReviewCapability(actor, packageType)) return;
  throw publicationError('PUBLICATION_NOT_FOUND', {
    classification: 'publication_terminated',
    retryable: false,
  });
}

function projectPublicationStatus(rawStatus: unknown): WorkshopPublicationStatusDataV1 {
  const status = publicationStatusReadSchema.parse(rawStatus);
  return workshopPublicationStatusDataSchemaV1.parse({
    releasePublicationId: status.releasePublicationId,
    packageId: status.packageId,
    version: status.version,
    status: status.status,
    // A lineage-only legacy pending publication is not directly executable,
    // but this reviewer endpoint can configure it exactly once before dispatch.
    canRetry: status.status === 'pending' || status.executable,
    releaseId: status.releaseId,
    attemptCount: status.attemptCount,
    attempts: status.attempts.map((attempt) => ({
      attemptId: attempt.attemptId,
      reason: attempt.reason,
      status: attempt.status,
      createdAt: attempt.createdAt,
      startedAt: attempt.startedAt,
      finishedAt: attempt.finishedAt,
      failure: attempt.failure === null ? null : attempt.failure.data,
    })),
    createdAt: status.createdAt,
    updatedAt: status.updatedAt,
  });
}

export function createWorkshopPublicationRequestService<Transaction>(
  options: CreateWorkshopPublicationRequestServiceOptions<Transaction>,
): WorkshopPublicationRequestService {
  async function authorizeAndRead(
    request: Request,
    releasePublicationId: string,
    environment: WorkshopEnvironment | undefined,
  ): Promise<Readonly<{
    actor: WorkshopActor;
    status: WorkshopPublicationStatusDataV1;
  }>> {
    const actor = await options.identity.readActor(request, environment);
    if (!actor) throw authenticationRequired();
    // Reject ordinary publishers before resolving a reviewer-only resource.
    // The package-specific check below keeps DLC access admin-only.
    requireWorkshopCapability(actor, 'review_mod');
    const status = projectPublicationStatus(
      await options.administration.readPublicationStatus(releasePublicationId),
    );
    requirePublicationReviewCapability(actor, status.packageId);
    return Object.freeze({ actor, status });
  }

  return Object.freeze({
    async getPublicationStatus(request, input, environment) {
      return (await authorizeAndRead(
        request,
        input.releasePublicationId,
        environment,
      )).status;
    },

    async retryPublication(request, input, environment) {
      const mutation = await options.identity.withMutationActor(
        request,
        async (actor, transaction) => {
          requireWorkshopCapability(actor, 'review_mod');
          const legacy = legacyRetryConfigurationResultSchema.parse(
            await options.legacyConfiguration.configureForRetry({
              actor,
              transaction,
              releasePublicationId: input.releasePublicationId,
              clientRequestId: input.clientRequestId,
            }),
          );
          return commitWorkshopProfileMutation(
            manualRetryRegistrationSchema.parse(
              legacy.status === 'handled'
                ? {
                    changed: legacy.changed,
                    preparation: legacy.preparation,
                  }
                : await options.administrationMutation.registerManualRetry({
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
      const registration: ManualRetryRegistration = mutation.result;
      /* The identity/profile transaction has committed before any Workflow start. */
      if (registration.preparation.status === 'ready') {
        try {
          await options.dispatcher.dispatchRegisteredAttempt(input.releasePublicationId);
        } catch {
          // Registration is committed. The dispatcher owns safe start failure
          // persistence, and the same idempotency key can resume it.
        }
      }
      const status = projectPublicationStatus(
        await options.administration.readPublicationStatus(
          input.releasePublicationId,
        ),
      );
      requirePublicationReviewCapability(mutation.actor, status.packageId);
      return Object.freeze({ value: status, changed: registration.changed });
    },
  });
}
