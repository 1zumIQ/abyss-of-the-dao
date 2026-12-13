import 'server-only';

import type { z } from 'zod';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';

import { workshopAuthoringHttpError } from './http';
import { rejectWorkshopBrowserMutation } from '../../_lib/browser-mutation';
import {
  WORKSHOP_API_JSON_MAX_BYTES,
  hasNoQueryParameters,
  parseWorkshopJson,
} from '../../_lib/http';

export type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;
export type DynamicParameters = Readonly<Record<string, string | readonly string[]>>;
/** A command body envelope; each command's own schema owns its versions. */
export type AuthoringMutationBody = Readonly<{
  schemaVersion: number;
  data: object;
}>;

export function assembleAuthoringCommand<Command>(
  schema: z.ZodType<Command>,
  body: AuthoringMutationBody,
  locator: object,
): Command {
  return schema.parse({
    schemaVersion: body.schemaVersion,
    data: { ...body.data, ...locator },
  });
}

export function readAuthoringCommand<Command>(
  request: Request,
  method: string,
  schema: z.ZodType<Command>,
  environment: WorkshopEnvironment,
  operation: string,
  maxBytes = WORKSHOP_API_JSON_MAX_BYTES,
): Promise<
  | Readonly<{ ok: true; command: Command }>
  | Readonly<{ ok: false; response: Response }>
> {
  return runPromise(Effect.gen(function* () {
    if (environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
      return { ok: false, response: workshopAuthoringHttpError('NOT_FOUND', 404) };
    }

    const rejected = rejectWorkshopBrowserMutation(
      request, environment, 'authoring', operation,
      workshopAuthoringHttpError,
    );
    if (rejected) return { ok: false, response: rejected };
    if (request.method !== method || !hasNoQueryParameters(request)) {
      return { ok: false, response: workshopAuthoringHttpError('INVALID_REQUEST', 400) };
    }

    const body = yield* parseWorkshopJson(request, schema, { maxBytes });
    return body.ok
      ? { ok: true, command: body.value }
      : { ok: false, response: workshopAuthoringHttpError(body.code, body.status) };
  }));
}
