import 'server-only';

import { createWorkshopRegistryBackedRequestIdentity } from '@/app/workshop/_lib/request-identity-runtime';
import type { WorkshopAuthoringCommand } from '@daoyuan/editor/authoring/server/section-commands';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  runCommittedWorkshopMutation,
  type WorkshopRequestIdentity,
} from '@daoyuan/workshop-governance/identity/server/request-actor';
import { runFailurePhase, runFailurePhaseSync } from '@daoyuan/monitoring/failure-phase';
import { mapAndReportWorkshopHttpFailure } from '@daoyuan/workshop-observability/server/reporter';

import {
  projectWorkshopAuthoringHttpError,
  workshopAuthoringDataResponse,
  workshopAuthoringHttpError,
} from './http';
import {
  assembleAuthoringCommand,
  readAuthoringCommand,
  type AuthoringMutationBody,
  type DynamicParameters,
  type WorkshopEnvironment,
} from './mutation-http';
import { readWorkshopRouteParameters } from '../../_lib/http';

export type WorkshopSectionMutationHandlerDependencies = Readonly<{
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>;
  environment: WorkshopEnvironment;
}>;

type WorkshopMutationMethod = 'DELETE' | 'PATCH' | 'POST' | 'PUT';

/*
 * Named so exported declarations never serialize a `typeof` query on the local functions;
 * that inference overflows TypeScript's declaration signature builder.
 */
export type WorkshopSectionMutationExecutor = Readonly<{
  /** Runs `command` for the route's `method` and answers with `respond`. */
  execute: <Body extends AuthoringMutationBody, Locator, Command, Result>(
    request: Request,
    params: Promise<DynamicParameters>,
    method: WorkshopMutationMethod,
    command: Omit<WorkshopAuthoringCommand<Body, Locator, Command, Result>, 'resultSchema'>,
    respond: (result: Result) => Response,
  ) => Promise<Response>;
  /** Runs `command` for the route's `method` and answers with its committed result. */
  run: <Body extends AuthoringMutationBody, Locator, Command, Result>(
    request: Request,
    params: Promise<DynamicParameters>,
    method: WorkshopMutationMethod,
    command: WorkshopAuthoringCommand<Body, Locator, Command, Result>,
    status?: 200 | 201,
  ) => Promise<Response>;
}>;

/** Runs one authoring command under the mutation actor and commits its Profile change. */
export function createWorkshopSectionMutationExecutor(
  dependencies: WorkshopSectionMutationHandlerDependencies,
): WorkshopSectionMutationExecutor {
  async function execute<Body extends AuthoringMutationBody, Locator, Command, Result>(
    request: Request,
    params: Promise<DynamicParameters>,
    method: WorkshopMutationMethod,
    command: Omit<WorkshopAuthoringCommand<Body, Locator, Command, Result>, 'resultSchema'>,
    respond: (result: Result) => Response,
  ): Promise<Response> {
    try {
      const parsed = await runFailurePhase('request_decode', () => readAuthoringCommand(
        request,
        method,
        command.bodySchema,
        dependencies.environment,
        command.operation,
        command.maxBytes,
      ));
      if (!parsed.ok) return parsed.response;
      const parameters = await readWorkshopRouteParameters(params, command.parametersSchema);
      if (!parameters) return workshopAuthoringHttpError('NOT_FOUND', 404);
      const assembled = runFailurePhaseSync('request_decode', () => assembleAuthoringCommand(
        command.commandSchema,
        parsed.command,
        parameters as object,
      ));
      const result = await runCommittedWorkshopMutation(
        dependencies.requestIdentity,
        request,
        (actor, transaction) => runFailurePhase('draft_persistence', () => (
          command.invoke(actor, transaction, assembled)
        )),
        dependencies.environment,
      );
      return respond(result);
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'authoring',
        command.operation,
        projectWorkshopAuthoringHttpError,
        request,
      );
    }
  }

  async function run<Body extends AuthoringMutationBody, Locator, Command, Result>(
    request: Request,
    params: Promise<DynamicParameters>,
    method: WorkshopMutationMethod,
    command: WorkshopAuthoringCommand<Body, Locator, Command, Result>,
    status: 200 | 201 = 200,
  ): Promise<Response> {
    return execute(request, params, method, command, result => (
      workshopAuthoringDataResponse(command.resultSchema, result, status)
    ));
  }

  return Object.freeze({ execute, run });
}

/** Runs a Draft section command under the Registry-backed request identity. */
export const runWorkshopDraftSectionCommand = createWorkshopSectionMutationExecutor({
  requestIdentity: createWorkshopRegistryBackedRequestIdentity(),
  environment: process.env,
}).run;
