import 'server-only';

import {
  commitWorkshopProfileMutation,
  type WorkshopRequestIdentity,
} from '@/modules/identity/server';
import type {
  RestoreWorkshopPackageCommandV1,
  SoftDeleteWorkshopPackageCommandV1,
  WorkshopPackageModerationMutationV1,
} from '@/modules/moderation/domain';

import type { WorkshopModerationService } from './service';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

export type WorkshopModerationRequestService = Readonly<{
  softDeletePackage: (
    request: Request,
    command: SoftDeleteWorkshopPackageCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopPackageModerationMutationV1>;
  restorePackage: (
    request: Request,
    command: RestoreWorkshopPackageCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopPackageModerationMutationV1>;
}>;

export function createWorkshopModerationRequestService<Transaction>(
  identity: WorkshopRequestIdentity<Transaction>,
  moderation: WorkshopModerationService<Transaction>,
): WorkshopModerationRequestService {
  async function mutate(
    request: Request,
    environment: WorkshopEnvironment | undefined,
    operation: Parameters<WorkshopRequestIdentity<Transaction>['withMutationActor']>[1],
  ): Promise<WorkshopPackageModerationMutationV1> {
    const outcome = await identity.withMutationActor(request, operation, environment);
    return outcome.result as WorkshopPackageModerationMutationV1;
  }

  return Object.freeze({
    softDeletePackage(request, command, environment) {
      return mutate(
        request,
        environment,
        async (actor, transaction) => commitWorkshopProfileMutation(
          await moderation.softDeletePackage(actor, transaction, command),
        ),
      );
    },

    restorePackage(request, command, environment) {
      return mutate(
        request,
        environment,
        async (actor, transaction) => commitWorkshopProfileMutation(
          await moderation.restorePackage(actor, transaction, command),
        ),
      );
    },
  });
}
