import 'server-only';

import {
  workshopReplacementOriginalQuerySchemaV1,
  workshopReplacementTargetsQuerySchemaV1,
} from '@daoyuan/editor/authoring/domain';
import {
  listWorkshopReplacementTargets,
  readWorkshopReplacementOriginal,
  type WorkshopReplacementOriginalReader,
} from '@daoyuan/editor/authoring/server/replacement-originals';
import { workshopDraftLocatorSchema } from '@daoyuan/editor/domain/contracts';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { z } from 'zod';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { workshopReadOnlyRequestIdentity } from '@/app/workshop/_lib/read-only-request-identity';
import { respondWorkshopRoute } from '@/app/workshop/api/_lib/http-effect';
import { workshopEditorReplacementOriginals } from '@/platform/replacements/runtime';
import { readWorkshopRouteParameters } from '../../_lib/http';

import { projectWorkshopAuthoringHttpError, workshopAuthoringHttpError } from './http';
import {
  preflightAuthoringRead,
  workshopAuthoringReadResponse,
  type DynamicParameters,
  type WorkshopDraftViewHandlerDependencies,
} from './read-http';

type WorkshopReplacementReadHandlerDependencies = WorkshopDraftViewHandlerDependencies & Readonly<{
  originals: WorkshopReplacementOriginalReader<WorkshopDatabaseTransaction>;
}>;

/** A query of exactly the schema's keys, each given once. */
function readQuery<Query>(request: Request, schema: z.ZodType<Query>): Query | null {
  const search = new URL(request.url).searchParams;
  const keys = [...search.keys()];
  if (new Set(keys).size !== keys.length) return null;
  const parsed = schema.safeParse(Object.fromEntries(search));
  return parsed.success ? parsed.data : null;
}

/**
 * The editor's reads of replacement originals. Both read public content of an
 * exact owner version, so the Draft in the path only scopes the route; the
 * editor requires the authoring capability.
 */
export function createWorkshopReplacementReadHttpHandlers(dependencies: WorkshopReplacementReadHandlerDependencies) {
  function read<Query, Result>(
    request: Request,
    params: Promise<DynamicParameters>,
    options: Readonly<{
      operation: string;
      section: string;
      querySchema: z.ZodType<Query>;
      read: (actor: WorkshopActor, transaction: WorkshopDatabaseTransaction, query: Query) => Promise<Result>;
    }>,
  ): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      const rejected = preflightAuthoringRead(request, dependencies.environment, true);
      if (rejected) return rejected;
      const parameters = yield* readWorkshopRouteParameters(params, workshopDraftLocatorSchema);
      if (!parameters) return workshopAuthoringHttpError('NOT_FOUND', 404);
      const query = readQuery(request, options.querySchema);
      if (query === null) return workshopAuthoringHttpError('INVALID_REQUEST', 400);
      return yield* portStep(() => respondWorkshopRoute('authoring', Effect.gen(function* () {
        const outcome = yield* portStep(() => dependencies.requestIdentity.withReadOnlyActor(
          request,
          (actor, transaction) => options.read(actor, transaction, query),
          dependencies.environment,
        ));
        return outcome === null
          ? workshopAuthoringHttpError('NOT_FOUND', 404)
          : workshopAuthoringReadResponse(options.section, outcome.result);
      }), {
        request,
        subsystem: 'authoring',
        operation: options.operation,
        project: projectWorkshopAuthoringHttpError,
      }));
    }));
  }

  return Object.freeze({
    getReplacementOriginal: (request: Request, params: Promise<DynamicParameters>) => read(request, params, {
      operation: 'get_replacement_original',
      section: 'replacement original',
      querySchema: workshopReplacementOriginalQuerySchemaV1,
      read: (actor, transaction, query) => readWorkshopReplacementOriginal(actor, transaction, query, dependencies.originals),
    }),
    listReplacementTargets: (request: Request, params: Promise<DynamicParameters>) => read(request, params, {
      operation: 'list_replacement_targets',
      section: 'replacement targets',
      querySchema: workshopReplacementTargetsQuerySchemaV1,
      read: (actor, transaction, query) => listWorkshopReplacementTargets(actor, transaction, query, dependencies.originals),
    }),
  });
}

export const workshopReplacementReadHttpHandlers = createWorkshopReplacementReadHttpHandlers({
  requestIdentity: workshopReadOnlyRequestIdentity,
  environment: process.env,
  originals: workshopEditorReplacementOriginals,
});
