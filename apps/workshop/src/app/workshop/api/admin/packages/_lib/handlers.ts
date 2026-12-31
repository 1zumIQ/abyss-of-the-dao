import 'server-only';

import type { z } from 'zod';

import {
  projectWorkshopPackageModerationHttpMutation,
  restoreWorkshopPackageCommandSchemaV1,
  softDeleteWorkshopPackageCommandSchemaV1,
  workshopPackageModerationHttpResponseCodec,
  type WorkshopPackageModerationMutationV1,
} from '@daoyuan/workshop-governance/moderation/domain';
import {
  restoreWorkshopPackage,
  softDeleteWorkshopPackage,
} from './moderation-commands';
import {
  requirePrimaryAdministrationSession,
} from '@daoyuan/workshop-administration/server/access-policy';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';

import { createWorkshopModerationCommandRunner } from './command-runner';
import {
  handleWorkshopModerationMutation,
  packageParametersSchema,
  workshopModerationJsonResponse,
  type WorkshopModerationMutationHandlerDependencies,
} from './http';

type DynamicParameters = Readonly<Record<string, string>>;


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

export function createPackageModerationHandlers(
  dependencies: WorkshopModerationMutationHandlerDependencies,
) {
  const run = createWorkshopModerationCommandRunner(dependencies.requestIdentity);
  return Object.freeze({
    softDeletePackage: (request: Request, params: Promise<DynamicParameters>) => (
      handleWorkshopModerationMutation(dependencies, request, params, {
        operation: 'soft_delete_package',
        parametersSchema: packageParametersSchema,
        commandSchema: softDeleteWorkshopPackageCommandSchemaV1,
        targetsRoute: targetsPackage,
        execute: (command) => run(
          softDeleteWorkshopPackage,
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
        execute: (command) => run(
          restoreWorkshopPackage,
          request,
          command,
          dependencies.environment,
        ),
        respond,
      })
    ),
  });
}

export const packageModerationHandlers = createPackageModerationHandlers({
  requestIdentity: createWorkshopRegistryBackedRequestIdentity(),
  requirePrimarySession: requirePrimaryAdministrationSession,
  environment: process.env,
});
