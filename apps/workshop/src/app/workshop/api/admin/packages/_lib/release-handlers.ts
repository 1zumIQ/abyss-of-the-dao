import 'server-only';

import { z } from 'zod';

import {
  listWorkshopPackageReleaseGovernanceQuerySchemaV1,
  projectWorkshopPackageReleaseModerationHttpMutation,
  restoreWorkshopPackageReleaseCommandSchemaV1,
  workshopModerationPackageRecordIdSchema,
  workshopModerationReleaseIdSchema,
  workshopPackageReleaseGovernanceCursorSchemaV1,
  workshopPackageReleaseGovernanceResponseCodec,
  workshopPackageReleaseModerationHttpResponseCodec,
  WorkshopPackageReleaseGovernanceSchemaVersion,
  yankWorkshopPackageReleaseCommandSchemaV1,
  type WorkshopPackageReleaseModerationMutationV1,
} from '@/modules/moderation/domain';
import {
  createWorkshopPackageReleaseModerationRuntime,
  createWorkshopPackageReleaseReadRuntime,
  type WorkshopPackageReleaseModerationRequestService,
  type WorkshopPackageReleaseReadRequestService,
} from '@/modules/moderation/server/release-moderation';
import { readWorkshopRouteParameters } from '@/app/workshop/api/_lib/http';
import { evaluateWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import {
  requirePrimaryAdministrationSession,
} from '@/modules/administration/server/access-policy';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';

import {
  handleWorkshopModerationMutation,
  openWorkshopModerationRequest,
  readWorkshopModerationQuery,
  reportWorkshopModerationFailure,
  workshopModerationHttpError,
  workshopModerationJsonResponse,
  type WorkshopModerationMutationGateDependencies,
} from './http';

type DynamicParameters = Readonly<Record<string, string>>;

const releaseParametersSchema = z.object({
  packageRecordId: workshopModerationPackageRecordIdSchema,
  releaseId: workshopModerationReleaseIdSchema,
});
const packageParametersSchema = releaseParametersSchema.pick({ packageRecordId: true });
const LIMIT_PATTERN = /^(?:[1-9]|[1-4]\d|50)$/u;
const QUERY_KEYS: ReadonlySet<string> = new Set([
  'schemaVersion',
  'cursorPublishedAt',
  'cursorReleaseId',
  'limit',
]);

export type WorkshopPackageReleaseHandlerDependencies =
  WorkshopModerationMutationGateDependencies & Readonly<{
    getModerationRequestService: () => WorkshopPackageReleaseModerationRequestService;
    getReadRequestService: () => WorkshopPackageReleaseReadRequestService;
  }>;

export function parseWorkshopPackageReleaseGovernanceQuery(request: Request) {
  const values = readWorkshopModerationQuery(request, QUERY_KEYS);
  if (!values) return null;
  const schemaVersion = values.get('schemaVersion');
  if (
    schemaVersion !== undefined
    && schemaVersion !== String(WorkshopPackageReleaseGovernanceSchemaVersion)
  ) {
    return null;
  }
  const hasCursorTime = values.has('cursorPublishedAt');
  const hasCursorId = values.has('cursorReleaseId');
  if (hasCursorTime !== hasCursorId) return null;
  const cursor = hasCursorTime
    ? workshopPackageReleaseGovernanceCursorSchemaV1.safeParse({
        publishedAt: values.get('cursorPublishedAt'),
        releaseId: values.get('cursorReleaseId'),
      })
    : null;
  if (cursor && !cursor.success) return null;
  const limit = values.get('limit');
  if (limit !== undefined && !LIMIT_PATTERN.test(limit)) return null;
  const parsed = listWorkshopPackageReleaseGovernanceQuerySchemaV1.safeParse({
    ...(cursor ? { cursor: cursor.data } : {}),
    ...(limit === undefined ? {} : { limit: Number(limit) }),
  });
  return parsed.success ? parsed.data : null;
}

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
  async function readPackageReleases(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const closed = await openWorkshopModerationRequest(
      dependencies,
      request,
      'read_package_releases',
    );
    if (closed) return closed;
    const parameters = await readWorkshopRouteParameters(params, packageParametersSchema);
    if (!parameters) return workshopModerationHttpError('NOT_FOUND');
    const query = parseWorkshopPackageReleaseGovernanceQuery(request);
    if (!query) return workshopModerationHttpError('INVALID_REQUEST');
    try {
      const model = await dependencies.getReadRequestService().readPackageReleases(
        request,
        parameters.packageRecordId,
        query,
        dependencies.environment,
      );
      if (model === null) return workshopModerationHttpError('NOT_FOUND');
      return workshopModerationJsonResponse(
        workshopPackageReleaseGovernanceResponseCodec,
        model,
      );
    } catch (error) {
      return reportWorkshopModerationFailure(error, 'read_package_releases', request);
    }
  }

  return Object.freeze({
    readPackageReleases,

    yankRelease: (request: Request, params: Promise<DynamicParameters>) => (
      handleWorkshopModerationMutation(dependencies, request, params, {
        operation: 'yank_release',
        parametersSchema: releaseParametersSchema,
        commandSchema: yankWorkshopPackageReleaseCommandSchemaV1,
        targetsRoute: targetsRelease,
        execute: (command) => dependencies.getModerationRequestService().yankRelease(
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
        execute: (command) => dependencies.getModerationRequestService().restoreRelease(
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
let moderationService: WorkshopPackageReleaseModerationRequestService | undefined;
let readService: WorkshopPackageReleaseReadRequestService | undefined;

export const workshopPackageReleaseHttpHandlers =
  createWorkshopPackageReleaseHttpHandlers({
    getModerationRequestService: () => (
      moderationService ??= createWorkshopPackageReleaseModerationRuntime(
        requestIdentity,
      )
    ),
    getReadRequestService: () => (
      readService ??= createWorkshopPackageReleaseReadRuntime(requestIdentity)
    ),
    requirePrimarySession: requirePrimaryAdministrationSession,
    evaluateMutationRequest: evaluateWorkshopBrowserMutation,
    environment: process.env,
  });
