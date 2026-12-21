import 'server-only';

import { WorkshopAuthoringError } from '@daoyuan/editor/domain/contracts';
import { createWorkshopRegistryBackedRequestIdentity } from '@/app/workshop/_lib/request-identity-runtime';
import type { WorkshopAuthoringCommand } from '@daoyuan/editor/authoring/server/section-commands';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  runCommittedWorkshopMutation,
  type WorkshopRequestIdentity,
} from '@daoyuan/workshop-governance/identity/server/request-actor';
import { withFailurePhase } from '@daoyuan/monitoring/effect';
import { runFailurePhase, runFailurePhaseSync } from '@daoyuan/monitoring/failure-phase';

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
import { respondWorkshopRoute } from '@/app/workshop/api/_lib/http-effect';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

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
  function execute<Body extends AuthoringMutationBody, Locator, Command, Result>(
    request: Request,
    params: Promise<DynamicParameters>,
    method: WorkshopMutationMethod,
    command: Omit<WorkshopAuthoringCommand<Body, Locator, Command, Result>, 'resultSchema'>,
    respond: (result: Result) => Response,
  ): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      return yield* portStep(() => respondWorkshopRoute('authoring', Effect.gen(function* () {
        const parsed = yield* portStep(() => readAuthoringCommand(
          request,
          method,
          command.bodySchema,
          dependencies.environment,
          command.operation,
          command.maxBytes,
        )).pipe(withFailurePhase('request_decode'));
        if (!parsed.ok) return parsed.response;
        const parameters = yield* readWorkshopRouteParameters(params, command.parametersSchema);
        if (!parameters) return workshopAuthoringHttpError('NOT_FOUND', 404);
        const assembled = runFailurePhaseSync('request_decode', () => assembleAuthoringCommand(
          command.commandSchema,
          parsed.command,
          parameters as object,
        ));
        const prepared = command.prepare
          ? yield* portStep(() => command.prepare!(assembled, check => runPromise(Effect.gen(function* () {
            const outcome = yield* portStep(() => dependencies.requestIdentity.withExistingActor(
              request, check, dependencies.environment,
            ));
            if (!outcome) throw new WorkshopAuthoringError('DRAFT_NOT_FOUND', 'The Workshop Draft does not exist');
            return outcome.actor;
          }))))
          : null;
        const result = yield* portStep(() => runCommittedWorkshopMutation(
          dependencies.requestIdentity,
          request,
          (actor, transaction) => runFailurePhase('draft_persistence', () => (
            prepared ? prepared(actor, transaction) : command.invoke(actor, transaction, assembled)
          )),
          dependencies.environment,
        ));
        return respond(result);
      }), {
        request,
        subsystem: 'authoring',
        operation: command.operation,
        project: projectWorkshopAuthoringHttpError,
      }));
    }));
  }

  function run<Body extends AuthoringMutationBody, Locator, Command, Result>(
    request: Request,
    params: Promise<DynamicParameters>,
    method: WorkshopMutationMethod,
    command: WorkshopAuthoringCommand<Body, Locator, Command, Result>,
    status: 200 | 201 = 200,
  ): Promise<Response> {
    return runPromise(portStep(() => execute(request, params, method, command, result => (
        workshopAuthoringDataResponse(command.resultSchema, result, status)
      ))));
  }

  return Object.freeze({ execute, run });
}

/** Runs a Draft section command under the Registry-backed request identity. */
export const runWorkshopDraftSectionCommand = createWorkshopSectionMutationExecutor({
  requestIdentity: createWorkshopRegistryBackedRequestIdentity(),
  environment: process.env,
}).run;
