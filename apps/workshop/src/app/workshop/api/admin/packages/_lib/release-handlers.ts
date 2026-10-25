import 'server-only';

import { z } from 'zod';

import {
  projectWorkshopPackageReleaseModerationHttpMutation,
  restoreWorkshopPackageReleaseCommandSchemaV1,
  workshopModerationPackageRecordIdSchema,
  workshopModerationReleaseIdSchema,
  workshopPackageReleaseModerationHttpResponseCodec,
  yankWorkshopPackageReleaseCommandSchemaV1,
  type WorkshopPackageReleaseModerationMutationV1,
} from '@daoyuan/workshop-governance/moderation/domain';
import {
  restoreWorkshopPackageRelease,
  yankWorkshopPackageRelease,
} from './moderation-commands';
import { evaluateWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import {
  requirePrimaryAdministrationSession,
} from '@daoyuan/workshop-governance/administration/server/access-policy';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';

import { createWorkshopModerationCommandRunner } from './command-runner';
import {
  handleWorkshopModerationMutation,
  workshopModerationJsonResponse,
  type WorkshopModerationMutationHandlerDependencies,
} from './http';

type DynamicParameters = Readonly<Record<string, string>>;

const releaseParametersSchema = z.object({
  packageRecordId: workshopModerationPackageRecordIdSchema,
  releaseId: workshopModerationReleaseIdSchema,
});

function respond(mutation: WorkshopPackageReleaseModerationMutationV1): Response {
  return workshopModerationJsonResponse(
    workshopPackageReleaseModerationHttpResponseCodec,
    projectWorkshopPackageReleaseModerationHttpMutation(mutation),
  );
}

function targetsRelease(
  command: Readonly<{ data: Readonly<{ packageRecordId: string; releaseId: string }> }>,
  parameters: z.infer<typeof releaseParametersSchema>,
): boolean {
  return command.data.packageRecordId === parameters.packageRecordId
    && command.data.releaseId === parameters.releaseId;
}

export function createReleaseModerationHandlers(
  dependencies: WorkshopModerationMutationHandlerDependencies,
) {
  const run = createWorkshopModerationCommandRunner(dependencies.requestIdentity);
  return Object.freeze({
    yankRelease: (request: Request, params: Promise<DynamicParameters>) => (
      handleWorkshopModerationMutation(dependencies, request, params, {
        operation: 'yank_release',
        parametersSchema: releaseParametersSchema,
        commandSchema: yankWorkshopPackageReleaseCommandSchemaV1,
        targetsRoute: targetsRelease,
        execute: (command) => run(
          yankWorkshopPackageRelease,
          request,
          command,
          dependencies.environment,
        ),
        respond,
      })
    ),

    restoreRelease: (request: Request, params: Promise<DynamicParameters>) => (
      handleWorkshopModerationMutation(dependencies, request, params, {
        operation: 'restore_release',
        parametersSchema: releaseParametersSchema,
        commandSchema: restoreWorkshopPackageReleaseCommandSchemaV1,
        targetsRoute: targetsRelease,
        execute: (command) => run(
          restoreWorkshopPackageRelease,
          request,
          command,
          dependencies.environment,
        ),
        respond,
      })
    ),
  });
}

export const releaseModerationHandlers = createReleaseModerationHandlers({
  requestIdentity: createWorkshopRegistryBackedRequestIdentity(),
  requirePrimarySession: requirePrimaryAdministrationSession,
  evaluateMutationRequest: evaluateWorkshopBrowserMutation,
  environment: process.env,
});
