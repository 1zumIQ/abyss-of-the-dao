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
  readAuthoringParameters,
  type DynamicParameters,
  type WorkshopEnvironment,
} from './authoring-mutation-http';
import { WORKSHOP_API_NO_STORE_HEADERS } from './http';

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
    const parsed = await readAuthoringCommand(
      request,
      'POST',
      createNextVersionDraftBodySchemaV1,
      dependencies.environment,
    );
    if (!parsed.ok) return parsed.response;
    const parameters = await readAuthoringParameters(params, packageParametersSchema);
    if (!parameters) return workshopAuthoringHttpError('NOT_FOUND', 404);
    const command = assembleAuthoringCommand(
      createNextVersionDraftCommandSchemaV1,
      parsed.command,
      parameters,
    );
    try {
      const result = await dependencies.getRequestService().createNextVersionDraft(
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
    const parsed = await readAuthoringCommand(
      request,
      'DELETE',
      deleteUnpublishedPackageBodySchemaV1,
      dependencies.environment,
    );
    if (!parsed.ok) return parsed.response;
    const parameters = await readAuthoringParameters(params, packageParametersSchema);
    if (!parameters) return workshopAuthoringHttpError('NOT_FOUND', 404);
    const command = assembleAuthoringCommand(
      deleteUnpublishedPackageCommandSchemaV1,
      parsed.command,
      parameters,
    );
    try {
      const result = await dependencies.getRequestService().deleteUnpublishedPackage(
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
    const parsed = await readAuthoringCommand(
      request,
      'PUT',
      updateDraftRelationsBodySchemaV1,
      dependencies.environment,
    );
    if (!parsed.ok) return parsed.response;
    const parameters = await readAuthoringParameters(params, draftParametersSchema);
    if (!parameters) return workshopAuthoringHttpError('NOT_FOUND', 404);
    const command = assembleAuthoringCommand(
      updateDraftRelationsCommandSchemaV1,
      parsed.command,
      parameters,
    );
    try {
      const result = await dependencies.getRequestService().updateRelations(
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
