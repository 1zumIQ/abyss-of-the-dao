import 'server-only';

import { z } from 'zod';

import {
  projectWorkshopPackageModerationHttpMutation,
  restoreWorkshopPackageCommandSchemaV1,
  softDeleteWorkshopPackageCommandSchemaV1,
  workshopModerationPackageRecordIdSchema,
  workshopPackageModerationHttpResponseCodec,
  type WorkshopPackageModerationMutationV1,
} from '@/modules/moderation/domain';
import {
  createWorkshopModerationRuntime,
  type WorkshopModerationRequestService,
} from '@/modules/moderation/server/package-moderation';
import { evaluateWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import {
  requirePrimaryAdministrationSession,
} from '@/modules/administration/server/access-policy';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';

import {
  handleWorkshopModerationMutation,
  workshopModerationJsonResponse,
  type WorkshopModerationMutationGateDependencies,
} from './http';

type DynamicParameters = Readonly<Record<string, string>>;

const packageParametersSchema = z.object({
  packageRecordId: workshopModerationPackageRecordIdSchema,
});

export type WorkshopModerationHandlerDependencies =
  WorkshopModerationMutationGateDependencies & Readonly<{
    getRequestService: () => WorkshopModerationRequestService;
  }>;

function respond(mutation: WorkshopPackageModerationMutationV1): Response {
  return workshopModerationJsonResponse(
    workshopPackageModerationHttpResponseCodec,
    projectWorkshopPackageModerationHttpMutation(mutation),
  );
}

function targetsPackage(
  command: Readonly<{ data: Readonly<{ packageRecordId: string }> }>,
  parameters: z.infer<typeof packageParametersSchema>,
): boolean {
  return command.data.packageRecordId === parameters.packageRecordId;
}

export function createWorkshopModerationHttpHandlers(
  dependencies: WorkshopModerationHandlerDependencies,
) {
  return Object.freeze({
    softDeletePackage: (request: Request, params: Promise<DynamicParameters>) => (
      handleWorkshopModerationMutation(dependencies, request, params, {
        operation: 'soft_delete_package',
        parametersSchema: packageParametersSchema,
        commandSchema: softDeleteWorkshopPackageCommandSchemaV1,
        targetsRoute: targetsPackage,
        execute: (command) => dependencies.getRequestService().softDeletePackage(
          request,
          command,
          dependencies.environment,
        ),
        respond,
      })
    ),

    restorePackage: (request: Request, params: Promise<DynamicParameters>) => (
      handleWorkshopModerationMutation(dependencies, request, params, {
        operation: 'restore_package',
        parametersSchema: packageParametersSchema,
        commandSchema: restoreWorkshopPackageCommandSchemaV1,
        targetsRoute: targetsPackage,
        execute: (command) => dependencies.getRequestService().restorePackage(
          request,
          command,
          dependencies.environment,
        ),
        respond,
      })
    ),
  });
}

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();
/** Adapters are composed lazily, after the Workshop zone gate passes. */
let requestService: WorkshopModerationRequestService | undefined;

export const workshopModerationHttpHandlers = createWorkshopModerationHttpHandlers({
  getRequestService: () => (
    requestService ??= createWorkshopModerationRuntime(requestIdentity)
  ),
  requirePrimarySession: requirePrimaryAdministrationSession,
  evaluateMutationRequest: evaluateWorkshopBrowserMutation,
  environment: process.env,
});
