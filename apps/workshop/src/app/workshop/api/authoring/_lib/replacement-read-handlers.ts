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
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { z } from 'zod';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { workshopReadOnlyRequestIdentity } from '@/app/workshop/_lib/read-only-request-identity';
import { respondWorkshopRoute } from '@/app/workshop/api/_lib/http-effect';
import { workshopEditorReplacementOriginals } from '@/platform/replacements/runtime';

import { projectWorkshopAuthoringHttpError, workshopAuthoringHttpError } from './http';
import {
  preflightAuthoringRead,
  workshopAuthoringReadResponse,
  type WorkshopDraftViewHandlerDependencies,
} from './read-http';

type WorkshopReplacementReadHandlerDependencies = WorkshopDraftViewHandlerDependencies & Readonly<{
  originals: WorkshopReplacementOriginalReader;
}>;

/** A query of exactly the schema's keys, each given once. */
function readQuery<Query>(request: Request, schema: z.ZodType<Query>): Query | null {
  const search = new URL(request.url).searchParams;
  const keys = [...search.keys()];
  if (new Set(keys).size !== keys.length) return null;
  const parsed = schema.safeParse(Object.fromEntries(search));
  return parsed.success ? parsed.data : null;
}

/** Public originals are scoped by owner version and require the authoring capability. */
export function createWorkshopReplacementReadHttpHandlers(dependencies: WorkshopReplacementReadHandlerDependencies) {
  function read<Query, Result>(
    request: Request,
    options: Readonly<{
      operation: string;
      section: string;
      querySchema: z.ZodType<Query>;
      read: (actor: WorkshopActor, query: Query) => Promise<Result>;
    }>,
  ): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      const rejected = preflightAuthoringRead(request, dependencies.environment, true);
      if (rejected) return rejected;
      const query = readQuery(request, options.querySchema);
      if (query === null) return workshopAuthoringHttpError('INVALID_REQUEST', 400);
      return yield* portStep(() => respondWorkshopRoute('authoring', Effect.gen(function* () {
        const actor = yield* portStep(() => dependencies.requestIdentity.readActor(request, dependencies.environment));
        if (actor === null) return workshopAuthoringHttpError('NOT_FOUND', 404);
        const result = yield* portStep(() => options.read(actor, query));
        return workshopAuthoringReadResponse(options.section, result);
      }), {
        request,
        subsystem: 'authoring',
        operation: options.operation,
        project: projectWorkshopAuthoringHttpError,
      }));
    }));
  }

  return Object.freeze({
    getReplacementOriginal: (request: Request) => read(request, {
      operation: 'get_replacement_original',
      section: 'replacement original',
      querySchema: workshopReplacementOriginalQuerySchemaV1,
      read: (actor, query) => readWorkshopReplacementOriginal(actor, query, dependencies.originals),
    }),
    listReplacementTargets: (request: Request) => read(request, {
      operation: 'list_replacement_targets',
      section: 'replacement targets',
      querySchema: workshopReplacementTargetsQuerySchemaV1,
      read: (actor, query) => listWorkshopReplacementTargets(actor, query, dependencies.originals),
    }),
  });
}

export const workshopReplacementReadHttpHandlers = createWorkshopReplacementReadHttpHandlers({
  requestIdentity: workshopReadOnlyRequestIdentity,
  environment: process.env,
  originals: workshopEditorReplacementOriginals,
});
