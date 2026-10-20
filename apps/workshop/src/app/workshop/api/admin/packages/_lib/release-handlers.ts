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
} from '@/modules/moderation/domain';
import {
  createWorkshopPackageReleaseModerationRuntime,
  type WorkshopPackageReleaseModerationRequestService,
} from '@/modules/moderation/server/release-moderation';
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

const releaseParametersSchema = z.object({
  packageRecordId: workshopModerationPackageRecordIdSchema,
  releaseId: workshopModerationReleaseIdSchema,
});

export type WorkshopPackageReleaseHandlerDependencies =
  WorkshopModerationMutationGateDependencies & Readonly<{
    getRequestService: () => WorkshopPackageReleaseModerationRequestService;
  }>;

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

export function createWorkshopPackageReleaseHttpHandlers(
  dependencies: WorkshopPackageReleaseHandlerDependencies,
) {
  return Object.freeze({
    yankRelease: (request: Request, params: Promise<DynamicParameters>) => (
      handleWorkshopModerationMutation(dependencies, request, params, {
        operation: 'yank_release',
        parametersSchema: releaseParametersSchema,
        commandSchema: yankWorkshopPackageReleaseCommandSchemaV1,
        targetsRoute: targetsRelease,
        execute: (command) => dependencies.getRequestService().yankRelease(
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
        execute: (command) => dependencies.getRequestService().restoreRelease(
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
let requestService: WorkshopPackageReleaseModerationRequestService | undefined;

export const workshopPackageReleaseHttpHandlers =
  createWorkshopPackageReleaseHttpHandlers({
    getRequestService: () => (
      requestService ??= createWorkshopPackageReleaseModerationRuntime(
        requestIdentity,
      )
    ),
    requirePrimarySession: requirePrimaryAdministrationSession,
    evaluateMutationRequest: evaluateWorkshopBrowserMutation,
    environment: process.env,
  });
