import 'server-only';

import { z } from 'zod';

import {
  WorkshopIdentityError,
  requireWorkshopCapability,
  type WorkshopActor,
} from '@/modules/identity/domain';
import type {
  WorkshopRequestIdentity,
} from '@/modules/identity/server/request-actor';
import {
  workshopValidationRestartDataSchemaV1,
  workshopValidationRestartMutationSchemaV1,
  type RestartWorkshopValidationInputV1,
} from '@/modules/validation/domain';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

const manualRestartRegistrationSchema = z.strictObject({
  value: workshopValidationRestartDataSchemaV1,
  changed: z.boolean(),
  dispatch: z.boolean(),
});

export type WorkshopValidationManualRestartAdministration = Readonly<{
  registerManualRestart: (record: Readonly<{
    actor: WorkshopActor;
    sourceValidationRunId: string;
    clientRequestId: string;
    successorValidationRunId: string;
  }>) => Promise<unknown>;
}>;

export type WorkshopValidationManualRestartDispatcher = Readonly<{
  dispatchValidationRun: (validationRunId: string) => Promise<void>;
}>;

export type WorkshopValidationManualRestartRequestService = Readonly<{
  restartValidation: (
    request: Request,
    input: RestartWorkshopValidationInputV1,
    environment?: WorkshopEnvironment,
  ) => Promise<z.input<typeof workshopValidationRestartMutationSchemaV1>>;
}>;

export type CreateWorkshopValidationManualRestartRequestServiceOptions =
Readonly<{
  identity: Pick<WorkshopRequestIdentity<unknown>, 'readActor'>;
  administration: WorkshopValidationManualRestartAdministration;
  dispatcher: WorkshopValidationManualRestartDispatcher;
  generateId: () => string;
}>;

function authenticationRequired(): WorkshopIdentityError {
  return new WorkshopIdentityError(
    'AUTHENTICATION_REQUIRED',
    'A verified Discord session is required for Workshop validation review',
  );
}

export function createWorkshopValidationManualRestartRequestService(
  options: CreateWorkshopValidationManualRestartRequestServiceOptions,
): WorkshopValidationManualRestartRequestService {
  return Object.freeze({
    async restartValidation(request, input, environment) {
      const actor = await options.identity.readActor(request, environment);
      if (!actor) throw authenticationRequired();
      // Reject ordinary publishers before resolving a reviewer-only run.
      requireWorkshopCapability(actor, 'review_mod');

      const registration = manualRestartRegistrationSchema.parse(
        await options.administration.registerManualRestart({
          actor,
          sourceValidationRunId: input.validationRunId,
          clientRequestId: input.clientRequestId,
          successorValidationRunId: options.generateId(),
        }),
      );
      // The administration transaction commits before any provider call.
      if (registration.dispatch) {
        try {
          await options.dispatcher.dispatchValidationRun(
            registration.value.validationRunId,
          );
        } catch {
          // The successor and audit event are durable. The dispatcher persists
          // safe start failures; another explicit reviewer action owns recovery.
        }
      }
      return workshopValidationRestartMutationSchemaV1.parse({
        value: registration.value,
        changed: registration.changed,
      });
    },
  });
}
