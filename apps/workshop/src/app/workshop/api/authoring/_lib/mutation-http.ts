import 'server-only';

import type { z } from 'zod';
import * as Effect from 'effect/Effect';
import type { AuthoringCommandOf, AuthoringMutationBody } from '@daoyuan/editor/domain/contracts';
import { runPromise } from '@daoyuan/effect-kit/run';
import { hasNoQueryParameters } from '@daoyuan/http/request-body';
import { isWorkshopZoneEnabled } from '@daoyuan/schema/workshop-runtime-environment';

import { workshopAuthoringHttpError } from './http';
import { rejectWorkshopBrowserMutation } from '../../_lib/browser-mutation';
import {
  WORKSHOP_API_JSON_MAX_BYTES,
  parseWorkshopJson,
} from '../../_lib/http';

export type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;
export type DynamicParameters = Readonly<Record<string, string | readonly string[]>>;

/** Joins a parsed body and locator into the command; the locator owns its fields. */
export function assembleAuthoringCommand<Body extends AuthoringMutationBody, Locator extends object>(
  body: Body,
  locator: Locator,
): AuthoringCommandOf<Body, Locator> {
  return {
    schemaVersion: body.schemaVersion,
    data: { ...body.data, ...locator },
  };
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
    if (!isWorkshopZoneEnabled(environment)) {
      return { ok: false, response: workshopAuthoringHttpError('NOT_FOUND') };
    }

    const rejected = rejectWorkshopBrowserMutation(
      request, environment, 'authoring', operation,
      workshopAuthoringHttpError,
    );
    if (rejected) return { ok: false, response: rejected };
    if (request.method !== method || !hasNoQueryParameters(request)) {
      return { ok: false, response: workshopAuthoringHttpError('INVALID_REQUEST') };
    }

    const body = yield* parseWorkshopJson(request, schema, { maxBytes });
    return body.ok
      ? { ok: true, command: body.value }
      : { ok: false, response: workshopAuthoringHttpError(body.code) };
  }));
}
