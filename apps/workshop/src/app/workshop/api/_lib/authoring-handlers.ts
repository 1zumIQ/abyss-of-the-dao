import 'server-only';

import {
  createNextVersionDraftBodySchemaV1,
  createNextVersionDraftCommandSchemaV1,
  deleteUnpublishedPackageBodySchemaV1,
  deleteUnpublishedPackageCommandSchemaV1,
  workshopDraftIdSchema,
  workshopPackageRecordIdSchema,
} from '@/modules/authoring/domain/contracts';
import {
  updateDraftRelationsBodySchemaV1,
  updateDraftRelationsCommandSchemaV1,
} from '@/modules/authoring/domain/section-mutations';
import type { WorkshopAuthoringRequestService } from '@/modules/authoring/server/request-service';
import { workshopBrowserJsonResponse } from '@/platform/browser-json';
import { runFailurePhase, runFailurePhaseSync } from '@daoyuan/monitoring/failure-phase';
import { mapAndReportWorkshopHttpFailure } from '@/platform/observability/server/reporter';
import { z } from 'zod';

import {
  WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
  projectWorkshopAuthoringHttpError,
  workshopAuthoringHttpError,
  workshopCreatedNextVersionDraftHttpResponseSchemaV1,
  workshopDeletedUnpublishedPackageHttpResponseSchemaV1,
  workshopSavedAuthoringDraftHttpResponseSchemaV1,
} from './authoring-http';
import {
  assembleAuthoringCommand,
  readAuthoringCommand,
  type DynamicParameters,
  type WorkshopEnvironment,
} from './authoring-mutation-http';
import {
  WORKSHOP_API_NO_STORE_HEADERS,
  readWorkshopRouteParameters,
} from './http';
import {
  createWorkshopAuthoringRequestRuntime,
} from '@/modules/authoring/server/runtime';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';

const packageParametersSchema = z.strictObject({
  packageRecordId: workshopPackageRecordIdSchema,
});
const draftParametersSchema = z.strictObject({ draftId: workshopDraftIdSchema });

export type WorkshopAuthoringHandlerDependencies = Readonly<{
  getRequestService: () => WorkshopAuthoringRequestService;
  environment: WorkshopEnvironment;
}>;

export function createWorkshopAuthoringHttpHandlers(
  dependencies: WorkshopAuthoringHandlerDependencies,
) {
  async function createNextVersion(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    try {
      const parsed = await runFailurePhase('request_decode', () => readAuthoringCommand(
        request,
        'POST',
        createNextVersionDraftBodySchemaV1,
        dependencies.environment,
        'create_next_version',
      ));
      if (!parsed.ok) return parsed.response;
      const parameters = await readWorkshopRouteParameters(params, packageParametersSchema);
      if (!parameters) return workshopAuthoringHttpError('NOT_FOUND', 404);
      const command = runFailurePhaseSync('request_decode', () => assembleAuthoringCommand(
        createNextVersionDraftCommandSchemaV1,
        parsed.command,
        parameters,
      ));
      const service = runFailurePhaseSync(
        'runtime_initialization', () => dependencies.getRequestService(),
      );
      const result = await service.createNextVersionDraft(
        request,
        command,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(workshopCreatedNextVersionDraftHttpResponseSchemaV1, {
        schemaVersion: WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
        data: result,
      }, { status: 201, headers: WORKSHOP_API_NO_STORE_HEADERS });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'authoring',
        'create_next_version',
        projectWorkshopAuthoringHttpError,
        request,
      );
    }
  }

  async function deleteUnpublishedPackage(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    try {
      const parsed = await runFailurePhase('request_decode', () => readAuthoringCommand(
        request,
        'DELETE',
        deleteUnpublishedPackageBodySchemaV1,
        dependencies.environment,
        'delete_unpublished_package',
      ));
      if (!parsed.ok) return parsed.response;
      const parameters = await readWorkshopRouteParameters(params, packageParametersSchema);
      if (!parameters) return workshopAuthoringHttpError('NOT_FOUND', 404);
      const command = runFailurePhaseSync('request_decode', () => assembleAuthoringCommand(
        deleteUnpublishedPackageCommandSchemaV1,
        parsed.command,
        parameters,
      ));
      const service = runFailurePhaseSync(
        'runtime_initialization', () => dependencies.getRequestService(),
      );
      const result = await service.deleteUnpublishedPackage(
        request,
        command,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(workshopDeletedUnpublishedPackageHttpResponseSchemaV1, {
        schemaVersion: WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
        data: result,
      }, { headers: WORKSHOP_API_NO_STORE_HEADERS });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'authoring',
        'delete_unpublished_package',
        projectWorkshopAuthoringHttpError,
        request,
      );
    }
  }

  async function updateRelations(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    try {
      const parsed = await runFailurePhase('request_decode', () => readAuthoringCommand(
        request,
        'PUT',
        updateDraftRelationsBodySchemaV1,
        dependencies.environment,
        'updateRelations',
      ));
      if (!parsed.ok) return parsed.response;
      const parameters = await readWorkshopRouteParameters(params, draftParametersSchema);
      if (!parameters) return workshopAuthoringHttpError('NOT_FOUND', 404);
      const command = runFailurePhaseSync('request_decode', () => assembleAuthoringCommand(
        updateDraftRelationsCommandSchemaV1,
        parsed.command,
        parameters,
      ));
      const service = runFailurePhaseSync(
        'runtime_initialization', () => dependencies.getRequestService(),
      );
      const result = await service.updateRelations(
        request,
        command,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(workshopSavedAuthoringDraftHttpResponseSchemaV1, {
        schemaVersion: WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
        data: result,
      }, { headers: WORKSHOP_API_NO_STORE_HEADERS });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'authoring',
        'updateRelations',
        projectWorkshopAuthoringHttpError,
        request,
      );
    }
  }

  return Object.freeze({
    createNextVersion,
    deleteUnpublishedPackage,
    updateRelations,
  });
}

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();
/** Adapters are composed lazily, after the Workshop zone gate passes. */
let requestService: ReturnType<typeof createWorkshopAuthoringRequestRuntime> | undefined;

export const workshopAuthoringHttpHandlers = createWorkshopAuthoringHttpHandlers({
  getRequestService: () => (
    requestService ??= createWorkshopAuthoringRequestRuntime(requestIdentity)
  ),
  environment: process.env,
});
