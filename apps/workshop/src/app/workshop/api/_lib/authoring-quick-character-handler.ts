import 'server-only';

import { createWorkshopRegistryBackedRequestIdentity } from '@/app/workshop/_lib/request-identity-runtime';
import { createQuickCharacterCommandSchemaV1 } from '@/modules/authoring/domain/quick-character-contracts';
import { createWorkshopQuickCharacterDraft } from '@/modules/authoring/server/quick-character-create';
import { commitWorkshopProfileMutation } from '@/modules/identity/server/profile-persistence';
import type { WorkshopRequestIdentity } from '@/modules/identity/server/request-actor';
import type { WorkshopDatabaseTransaction } from '@/platform/database/contract';
import { workshopBrowserJsonResponse } from '@/platform/browser-json';
import { mapAndReportWorkshopHttpFailure } from '@/platform/observability/server/reporter';

import {
  WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
  projectWorkshopAuthoringHttpError,
  workshopCreatedPackageDraftHttpResponseSchemaV1,
} from './authoring-http';
import { readAuthoringCommand, type WorkshopEnvironment } from './authoring-mutation-http';
import { WORKSHOP_API_NO_STORE_HEADERS } from './http';

export function createWorkshopQuickCharacterHttpHandler(dependencies: Readonly<{
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>;
  environment: WorkshopEnvironment;
}>) {
  return async function createCharacter(request: Request): Promise<Response> {
    const parsed = await readAuthoringCommand(
      request, 'POST', createQuickCharacterCommandSchemaV1, dependencies.environment, 'create_mod',
    );
    if (!parsed.ok) return parsed.response;
    try {
      const outcome = await dependencies.requestIdentity.withMutationActor(
        request,
        async (actor, transaction) => commitWorkshopProfileMutation(
          await createWorkshopQuickCharacterDraft(actor, transaction, parsed.command),
        ),
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(workshopCreatedPackageDraftHttpResponseSchemaV1, {
        schemaVersion: WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
        data: outcome.result,
      }, { status: 201, headers: WORKSHOP_API_NO_STORE_HEADERS });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error, 'authoring', 'create_mod', projectWorkshopAuthoringHttpError, request,
      );
    }
  };
}

export const workshopQuickCharacterHttpHandler = createWorkshopQuickCharacterHttpHandler({
  requestIdentity: createWorkshopRegistryBackedRequestIdentity(),
  environment: process.env,
});
