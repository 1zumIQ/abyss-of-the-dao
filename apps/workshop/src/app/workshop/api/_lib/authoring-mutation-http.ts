import 'server-only';

import {
  WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES,
  WORKSHOP_AUTHORING_OPENING_PRESETS_SOURCE_MAX_BYTES,
  WORKSHOP_AUTHORING_README_SOURCE_MAX_BYTES,
  WORKSHOP_AUTHORING_STYLE_SOURCE_MAX_BYTES,
} from '@/modules/authoring/domain/section-size';
import { WORKSHOP_TAVERN_JSON_IMPORT_MAX_COMMAND_BYTES } from '@/modules/authoring/domain/tavern-json-import';
import type { z } from 'zod';

import { workshopAuthoringHttpError } from './authoring-http';
import {
  evaluateWorkshopBrowserMutation,
  reportWorkshopBrowserMutationConfigurationFailure,
} from './browser-mutation';
import {
  WORKSHOP_API_JSON_MAX_BYTES,
  hasNoQueryParameters,
  parseWorkshopJson,
} from './http';

export const WORKSHOP_AUTHORING_COMMAND_OVERHEAD_BYTES = WORKSHOP_API_JSON_MAX_BYTES;
export const WORKSHOP_ENTRY_COMMAND_JSON_MAX_BYTES =
  WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES + WORKSHOP_AUTHORING_COMMAND_OVERHEAD_BYTES;
export const WORKSHOP_README_COMMAND_JSON_MAX_BYTES =
  WORKSHOP_AUTHORING_README_SOURCE_MAX_BYTES + WORKSHOP_AUTHORING_COMMAND_OVERHEAD_BYTES;
export const WORKSHOP_OPENING_PRESETS_COMMAND_JSON_MAX_BYTES =
  WORKSHOP_AUTHORING_OPENING_PRESETS_SOURCE_MAX_BYTES + WORKSHOP_AUTHORING_COMMAND_OVERHEAD_BYTES;
export const WORKSHOP_STYLE_COMMAND_JSON_MAX_BYTES =
  WORKSHOP_AUTHORING_STYLE_SOURCE_MAX_BYTES + WORKSHOP_AUTHORING_COMMAND_OVERHEAD_BYTES;
export const WORKSHOP_TAVERN_IMPORT_COMMAND_JSON_MAX_BYTES =
  WORKSHOP_TAVERN_JSON_IMPORT_MAX_COMMAND_BYTES + WORKSHOP_AUTHORING_COMMAND_OVERHEAD_BYTES;

export type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;
export type DynamicParameters = Readonly<Record<string, string | readonly string[]>>;
export type AuthoringMutationBody = Readonly<{
  schemaVersion: 1 | 2;
  data: object;
}>;

export async function readAuthoringParameters<Parameters>(
  params: Promise<DynamicParameters>,
  schema: z.ZodType<Parameters>,
): Promise<Parameters | null> {
  try {
    const parsed = schema.safeParse(await params);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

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

export async function readAuthoringCommand<Command>(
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
  if (environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
    return { ok: false, response: workshopAuthoringHttpError('NOT_FOUND', 404) };
  }

  const guard = evaluateWorkshopBrowserMutation(request, environment);
  if (!guard.ok) {
    return {
      ok: false,
      response: guard.reason === 'CONFIGURATION_INVALID'
        ? reportWorkshopBrowserMutationConfigurationFailure(
          request,
          workshopAuthoringHttpError('SERVICE_UNAVAILABLE', 503),
          'authoring',
          operation,
        )
        : workshopAuthoringHttpError('FORBIDDEN', 403),
    };
  }
  if (request.method !== method || !hasNoQueryParameters(request)) {
    return { ok: false, response: workshopAuthoringHttpError('INVALID_REQUEST', 400) };
  }

  const body = await parseWorkshopJson(request, schema, { maxBytes });
  return body.ok
    ? { ok: true, command: body.value }
    : { ok: false, response: workshopAuthoringHttpError(body.code, body.status) };
}
