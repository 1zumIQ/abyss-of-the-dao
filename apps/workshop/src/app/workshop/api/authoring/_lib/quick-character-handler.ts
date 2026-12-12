import 'server-only';

import { createWorkshopRegistryBackedRequestIdentity } from '@/app/workshop/_lib/request-identity-runtime';
import { createQuickCharacterCommandSchemaV1 } from '@daoyuan/editor/domain/quick-character-contracts';
import { createWorkshopQuickCharacterDraft } from '@daoyuan/editor/authoring/server/quick-character-create';
import {
  runCommittedWorkshopMutation,
  type WorkshopRequestIdentity,
} from '@daoyuan/workshop-governance/identity/server/request-actor';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';

import {
  WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
  projectWorkshopAuthoringHttpError,
  workshopCreatedPackageDraftHttpResponseSchemaV1,
} from './http';
import { readAuthoringCommand, type WorkshopEnvironment } from './mutation-http';
import { WORKSHOP_API_NO_STORE_HEADERS } from '../../_lib/http';
import { respondWorkshopRoute } from '@/app/workshop/api/_lib/http-effect';

export function createWorkshopQuickCharacterHttpHandler(dependencies: Readonly<{
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>;
  environment: WorkshopEnvironment;
}>) {
  return async function createCharacter(request: Request): Promise<Response> {
    const parsed = await readAuthoringCommand(
      request, 'POST', createQuickCharacterCommandSchemaV1, dependencies.environment, 'create_mod',
    );
    if (!parsed.ok) return parsed.response;
    return respondWorkshopRoute('authoring', async () => {
      const created = await runCommittedWorkshopMutation(
        dependencies.requestIdentity,
        request,
        (actor, transaction) => createWorkshopQuickCharacterDraft(actor, transaction, parsed.command),
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(workshopCreatedPackageDraftHttpResponseSchemaV1, {
        schemaVersion: WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
        data: created,
      }, { status: 201, headers: WORKSHOP_API_NO_STORE_HEADERS });
    }, {
      request,
      subsystem: 'authoring',
      operation: 'create_mod',
      project: projectWorkshopAuthoringHttpError,
    });
  };
}

export const workshopQuickCharacterHttpHandler = createWorkshopQuickCharacterHttpHandler({
  requestIdentity: createWorkshopRegistryBackedRequestIdentity(),
  environment: process.env,
});
