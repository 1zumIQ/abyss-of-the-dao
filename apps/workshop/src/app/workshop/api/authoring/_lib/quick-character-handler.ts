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
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

export function createWorkshopQuickCharacterHttpHandler(dependencies: Readonly<{
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>;
  environment: WorkshopEnvironment;
}>) {
  return function createCharacter(request: Request): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      const parsed = yield* portStep(() => readAuthoringCommand(
        request, 'POST', createQuickCharacterCommandSchemaV1, dependencies.environment, 'create_mod',
      ));
      if (!parsed.ok) return parsed.response;
      return yield* portStep(() => respondWorkshopRoute('authoring', Effect.gen(function* () {
        const created = yield* portStep(() => runCommittedWorkshopMutation(
          dependencies.requestIdentity,
          request,
          (actor, transaction) => createWorkshopQuickCharacterDraft(actor, transaction, parsed.command),
          dependencies.environment,
        ));
        return workshopBrowserJsonResponse(workshopCreatedPackageDraftHttpResponseSchemaV1, {
          schemaVersion: WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
          data: created,
        }, { status: 201, headers: WORKSHOP_API_NO_STORE_HEADERS });
      }), {
        request,
        subsystem: 'authoring',
        operation: 'create_mod',
        project: projectWorkshopAuthoringHttpError,
      }));
    }));
  };
}

export const workshopQuickCharacterHttpHandler = createWorkshopQuickCharacterHttpHandler({
  requestIdentity: createWorkshopRegistryBackedRequestIdentity(),
  environment: process.env,
});
