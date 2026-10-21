import 'server-only';

import {
  workshopDraftIdSchema,
  type SavedAuthoringDraft,
} from '@/modules/authoring/domain/contracts';
import type { WorkshopActor } from '@/modules/identity/domain';
import type { WorkshopDatabaseTransaction } from '@/platform/database/contract';
import { commitWorkshopProfileMutation } from '@/modules/identity/server/profile-persistence';
import type { WorkshopRequestIdentity } from '@/modules/identity/server/request-actor';
import { workshopBrowserJsonResponse } from '@/platform/browser-json';
import { runFailurePhase, runFailurePhaseSync } from '@daoyuan/monitoring/failure-phase';
import { mapAndReportWorkshopHttpFailure } from '@/platform/observability/server/reporter';
import { z } from 'zod';

import {
  WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
  projectWorkshopAuthoringHttpError,
  workshopAuthoringHttpError,
  workshopSavedAuthoringDraftHttpResponseSchemaV1,
} from './http';
import {
  assembleAuthoringCommand,
  readAuthoringCommand,
  type AuthoringMutationBody,
  type DynamicParameters,
  type WorkshopEnvironment,
} from './mutation-http';
import {
  WORKSHOP_API_JSON_MAX_BYTES,
  WORKSHOP_API_NO_STORE_HEADERS,
  readWorkshopRouteParameters,
} from '../../_lib/http';

export const workshopDraftParametersSchema = z.strictObject({ draftId: workshopDraftIdSchema });

export type WorkshopSectionMutationHandlerDependencies = Readonly<{
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>;
  environment: WorkshopEnvironment;
}>;

export type WorkshopSectionMutationSpec<Body, Locator, Command, Result> = Readonly<{
  method: 'DELETE' | 'POST' | 'PUT';
  bodySchema: z.ZodType<Body>;
  parametersSchema: z.ZodType<Locator>;
  commandSchema: z.ZodType<Command>;
  operation: string;
  maxBytes?: number;
  invoke: (
    actor: WorkshopActor,
    transaction: WorkshopDatabaseTransaction,
    command: Command,
  ) => Promise<Result>;
}>;

/*
 * Named so exported declarations never serialize a `typeof` query on the local functions;
 * that inference overflows TypeScript's declaration signature builder.
 */
export type WorkshopSectionMutationExecutor = Readonly<{
  execute: <Body extends AuthoringMutationBody, Locator, Command, Result>(
    request: Request,
    params: Promise<DynamicParameters>,
    options: WorkshopSectionMutationSpec<Body, Locator, Command, Result>,
    respond: (result: Result) => Response,
  ) => Promise<Response>;
  saved: <Body extends AuthoringMutationBody, Locator, Command>(
    request: Request,
    params: Promise<DynamicParameters>,
    options: WorkshopSectionMutationSpec<Body, Locator, Command, SavedAuthoringDraft>,
  ) => Promise<Response>;
}>;

/** Runs one Draft section mutation under the mutation actor and commits its Profile change. */
export function createWorkshopSectionMutationExecutor(
  dependencies: WorkshopSectionMutationHandlerDependencies,
): WorkshopSectionMutationExecutor {
  async function execute<Body extends AuthoringMutationBody, Locator, Command, Result>(
    request: Request,
    params: Promise<DynamicParameters>,
    options: WorkshopSectionMutationSpec<Body, Locator, Command, Result>,
    respond: (result: Result) => Response,
  ): Promise<Response> {
    try {
      const parsed = await runFailurePhase('request_decode', () => readAuthoringCommand(
        request,
        options.method,
        options.bodySchema,
        dependencies.environment,
        options.operation,
        options.maxBytes ?? WORKSHOP_API_JSON_MAX_BYTES,
      ));
      if (!parsed.ok) return parsed.response;
      const parameters = await readWorkshopRouteParameters(params, options.parametersSchema);
      if (!parameters) return workshopAuthoringHttpError('NOT_FOUND', 404);
      const command = runFailurePhaseSync('request_decode', () => assembleAuthoringCommand(
        options.commandSchema,
        parsed.command,
        parameters as object,
      ));
      const outcome = await dependencies.requestIdentity.withMutationActor(
        request,
        async (actor, transaction) => commitWorkshopProfileMutation(
          await runFailurePhase('draft_persistence', () => options.invoke(
            actor, transaction, command,
          )),
        ),
        dependencies.environment,
      );
      return respond(outcome.result);
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'authoring',
        options.operation,
        projectWorkshopAuthoringHttpError,
        request,
      );
    }
  }

  async function saved<Body extends AuthoringMutationBody, Locator, Command>(
    request: Request,
    params: Promise<DynamicParameters>,
    options: WorkshopSectionMutationSpec<Body, Locator, Command, SavedAuthoringDraft>,
  ): Promise<Response> {
    return execute(request, params, options, result => workshopBrowserJsonResponse(
      workshopSavedAuthoringDraftHttpResponseSchemaV1,
      { schemaVersion: WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION, data: result },
      { headers: WORKSHOP_API_NO_STORE_HEADERS },
    ));
  }

  return Object.freeze({ execute, saved });
}
