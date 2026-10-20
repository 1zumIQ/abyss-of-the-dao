import 'server-only';

import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import {
  WorkshopModerationError,
  WorkshopModerationHttpErrorSchemaVersion,
  WorkshopReleaseModerationError,
  workshopModerationErrorCodeSchema,
  workshopReleaseModerationErrorCodeSchema,
  type WorkshopModerationErrorCode,
  type WorkshopReleaseModerationErrorCode,
} from '@/modules/moderation/domain';
import {
  workshopAdministrationAccessHttpErrorCode,
} from '@/modules/administration/server/http-access-error';
import {
  WORKSHOP_API_NO_STORE_HEADERS,
  hasNoQueryParameters,
  parseWorkshopJson,
  readWorkshopRouteParameters,
  workshopApiJsonErrorCodeSchema,
} from '@/app/workshop/api/_lib/http';
import type {
  WorkshopBrowserMutationGuardResult,
} from '@/app/workshop/api/_lib/browser-mutation';
import { z } from 'zod';
import { workshopBrowserJsonResponse } from '@/platform/browser-json';
import type { WorkshopHttpFailureOutcome } from '@/platform/observability';
import { mapAndReportWorkshopHttpFailure } from '@/platform/observability/server/reporter';

export const WORKSHOP_MODERATION_HTTP_SCHEMA_VERSION =
  WorkshopModerationHttpErrorSchemaVersion;

const workshopModerationTransportErrorCodeSchema = z.union([
  workshopApiJsonErrorCodeSchema,
  z.enum([
    'AUTHENTICATION_REQUIRED',
    'FORBIDDEN',
    'NOT_FOUND',
    'SERVICE_UNAVAILABLE',
  ]),
]);

const workshopModerationPublicHttpErrorCodeSchema = z.union([
  workshopModerationTransportErrorCodeSchema,
  z.enum([
    'PACKAGE_STATE_CONFLICT',
    'RELEASE_STATE_CONFLICT',
    'MUTATION_ID_CONFLICT',
  ]),
]);

export const workshopModerationHttpErrorSchemaV1 = createEnvelopeSchema(
  WORKSHOP_MODERATION_HTTP_SCHEMA_VERSION,
  z.object({
    code: workshopModerationPublicHttpErrorCodeSchema,
    message: z.string().min(1).max(256),
  }),
);

export type WorkshopModerationHttpErrorCode = z.infer<
  typeof workshopModerationTransportErrorCodeSchema
> | WorkshopModerationErrorCode | WorkshopReleaseModerationErrorCode;

type ErrorMapping = Readonly<{
  message: string;
  status: number;
}>;

const transportErrors = Object.freeze({
  INVALID_REQUEST: {
    message: 'The Workshop moderation request is invalid',
    status: 400,
  },
  PAYLOAD_TOO_LARGE: {
    message: 'The Workshop moderation request is too large',
    status: 413,
  },
  UNSUPPORTED_MEDIA_TYPE: {
    message: 'The Workshop moderation request media type is not supported',
    status: 415,
  },
  AUTHENTICATION_REQUIRED: {
    message: 'A verified Discord session is required',
    status: 401,
  },
  FORBIDDEN: {
    message: 'Workshop administration permission is required',
    status: 403,
  },
  NOT_FOUND: {
    message: 'The requested Workshop package does not exist',
    status: 404,
  },
  SERVICE_UNAVAILABLE: {
    message: 'The Workshop moderation service is temporarily unavailable',
    status: 503,
  },
} as const satisfies Record<
  z.infer<typeof workshopModerationTransportErrorCodeSchema>,
  ErrorMapping
>);

const moderationErrors = Object.freeze({
  PACKAGE_NOT_FOUND: transportErrors.NOT_FOUND,
  PACKAGE_STATE_CONFLICT: {
    message: 'The Workshop package moderation state has changed',
    status: 409,
  },
  MUTATION_ID_CONFLICT: {
    message: 'The Workshop package moderation mutation ID is already in use',
    status: 409,
  },
  MODERATION_DATA_INTEGRITY_FAILED: transportErrors.SERVICE_UNAVAILABLE,
} as const satisfies Record<WorkshopModerationErrorCode, ErrorMapping>);

const releaseModerationErrors = Object.freeze({
  RELEASE_NOT_FOUND: transportErrors.NOT_FOUND,
  RELEASE_STATE_CONFLICT: {
    message: 'The Workshop release moderation state has changed',
    status: 409,
  },
  MUTATION_ID_CONFLICT: {
    message: 'The Workshop moderation mutation ID is already in use',
    status: 409,
  },
  RELEASE_MODERATION_DATA_INTEGRITY_FAILED: transportErrors.SERVICE_UNAVAILABLE,
} as const satisfies Record<WorkshopReleaseModerationErrorCode, ErrorMapping>);

/** Hides package/release existence and internal integrity failures. */
function publicModerationCode(code: WorkshopModerationHttpErrorCode) {
  if (code === 'PACKAGE_NOT_FOUND' || code === 'RELEASE_NOT_FOUND') return 'NOT_FOUND';
  if (
    code === 'MODERATION_DATA_INTEGRITY_FAILED'
    || code === 'RELEASE_MODERATION_DATA_INTEGRITY_FAILED'
  ) {
    return 'SERVICE_UNAVAILABLE';
  }
  return code;
}

export const WORKSHOP_MODERATION_NO_STORE_HEADERS = Object.freeze({
  ...WORKSHOP_API_NO_STORE_HEADERS,
  'Cross-Origin-Resource-Policy': 'same-origin',
} satisfies Readonly<Record<string, string>>);

export function workshopModerationHttpError(
  code: WorkshopModerationHttpErrorCode,
  status?: number,
): Response {
  const mapping = (
    moderationErrors as Readonly<Partial<
      Record<WorkshopModerationHttpErrorCode, ErrorMapping>
    >>
  )[code] ?? (
    releaseModerationErrors as Readonly<Partial<
      Record<WorkshopModerationHttpErrorCode, ErrorMapping>
    >>
  )[code]
    ?? transportErrors[code as keyof typeof transportErrors]
    ?? transportErrors.SERVICE_UNAVAILABLE;
  return moderationHttpErrorResponse(code, mapping, status);
}

function moderationHttpErrorResponse(
  code: WorkshopModerationHttpErrorCode,
  mapping: ErrorMapping,
  status?: number,
): Response {
  return workshopBrowserJsonResponse(workshopModerationHttpErrorSchemaV1, {
    schemaVersion: WORKSHOP_MODERATION_HTTP_SCHEMA_VERSION,
    data: {
      code: publicModerationCode(code),
      message: mapping.message,
    },
  }, {
    status: status ?? mapping.status,
    headers: WORKSHOP_MODERATION_NO_STORE_HEADERS,
  });
}

/** Maps domain errors through their own family's table, since codes overlap. */
export function projectWorkshopModerationHttpError(
  error: unknown,
): WorkshopHttpFailureOutcome {
  let response: Response | null = null;
  let code: WorkshopModerationHttpErrorCode = 'SERVICE_UNAVAILABLE';
  if (error instanceof WorkshopModerationError) {
    const parsed = workshopModerationErrorCodeSchema.safeParse(error.code);
    if (parsed.success) {
      code = parsed.data;
      response = moderationHttpErrorResponse(code, moderationErrors[parsed.data]);
    }
  }
  else if (error instanceof WorkshopReleaseModerationError) {
    const parsed = workshopReleaseModerationErrorCodeSchema.safeParse(error.code);
    if (parsed.success) {
      code = parsed.data;
      response = moderationHttpErrorResponse(code, releaseModerationErrors[parsed.data]);
    }
  }
  else {
    const accessCode = workshopAdministrationAccessHttpErrorCode(error);
    if (accessCode) code = accessCode;
  }
  response ??= workshopModerationHttpError(code);
  return Object.freeze({
    response,
    code: publicModerationCode(code),
    status: response.status,
  });
}

export function mapWorkshopModerationHttpError(error: unknown): Response {
  return projectWorkshopModerationHttpError(error).response;
}

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

export type WorkshopModerationGateDependencies = Readonly<{
  requirePrimarySession: (
    request: Request,
    environment: WorkshopEnvironment,
  ) => Promise<void>;
  environment: WorkshopEnvironment;
}>;

export type WorkshopModerationMutationGateDependencies =
  WorkshopModerationGateDependencies & Readonly<{
    evaluateMutationRequest: (
      request: Request,
      environment: WorkshopEnvironment,
    ) => WorkshopBrowserMutationGuardResult;
  }>;

export function reportWorkshopModerationFailure(
  error: unknown,
  operation: string,
  request: Request,
): Response {
  return mapAndReportWorkshopHttpFailure(
    error,
    'moderation',
    operation,
    projectWorkshopModerationHttpError,
    request,
  );
}

export function workshopModerationJsonResponse<Data>(
  codec: Readonly<{
    currentSchema: z.ZodType<unknown>;
    encode: (data: Data) => unknown;
  }>,
  data: Data,
): Response {
  return workshopBrowserJsonResponse(codec.currentSchema, codec.encode(data), {
    headers: WORKSHOP_MODERATION_NO_STORE_HEADERS,
  });
}

/** Applies the exact zone gate, then requires the primary administration session. */
export async function openWorkshopModerationRequest(
  dependencies: WorkshopModerationGateDependencies,
  request: Request,
  operation: string,
): Promise<Response | null> {
  if (dependencies.environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
    return workshopModerationHttpError('NOT_FOUND');
  }
  try {
    await dependencies.requirePrimarySession(request, dependencies.environment);
    return null;
  } catch (error) {
    return reportWorkshopModerationFailure(error, operation, request);
  }
}

/**
 * Returns the single-valued query parameters when every key is allowed;
 * repeated, unknown or unparsable parameters are null.
 */
export function readWorkshopModerationQuery(
  request: Request,
  allowedKeys: ReadonlySet<string>,
): ReadonlyMap<string, string> | null {
  let searchParams: URLSearchParams;
  try {
    searchParams = new URL(request.url).searchParams;
  } catch {
    return null;
  }
  const values = new Map<string, string>();
  for (const [key, value] of searchParams) {
    if (values.has(key) || !allowedKeys.has(key)) return null;
    values.set(key, value);
  }
  return values;
}

export type WorkshopModerationMutationRoute<Parameters, Command, Mutation> = Readonly<{
  operation: string;
  parametersSchema: z.ZodType<Parameters>;
  commandSchema: z.ZodType<Command>;
  /** Whether the command targets exactly the resource named by the route. */
  targetsRoute: (command: Command, parameters: Parameters) => boolean;
  execute: (command: Command) => Promise<Mutation>;
  respond: (mutation: Mutation) => Response;
}>;

/**
 * Runs every moderation mutation through the same fail-closed order: zone,
 * primary session and browser-mutation boundary before reading any input,
 * then exact route, query and body validation before the command executes.
 */
export async function handleWorkshopModerationMutation<Parameters, Command, Mutation>(
  dependencies: WorkshopModerationMutationGateDependencies,
  request: Request,
  params: Promise<unknown>,
  route: WorkshopModerationMutationRoute<Parameters, Command, Mutation>,
): Promise<Response> {
  const closed = await openWorkshopModerationRequest(
    dependencies,
    request,
    route.operation,
  );
  if (closed) return closed;
  const boundary = dependencies.evaluateMutationRequest(
    request,
    dependencies.environment,
  );
  if (!boundary.ok) {
    return workshopModerationHttpError(
      boundary.reason === 'CONFIGURATION_INVALID' ? 'SERVICE_UNAVAILABLE' : 'NOT_FOUND',
    );
  }
  const parameters = await readWorkshopRouteParameters(params, route.parametersSchema);
  if (!parameters) return workshopModerationHttpError('NOT_FOUND');
  if (!hasNoQueryParameters(request)) {
    return workshopModerationHttpError('INVALID_REQUEST');
  }
  const body = await parseWorkshopJson(request, route.commandSchema);
  if (!body.ok) return workshopModerationHttpError(body.code, body.status);
  if (!route.targetsRoute(body.value, parameters)) {
    return workshopModerationHttpError('INVALID_REQUEST');
  }
  try {
    return route.respond(await route.execute(body.value));
  } catch (error) {
    return reportWorkshopModerationFailure(error, route.operation, request);
  }
}
