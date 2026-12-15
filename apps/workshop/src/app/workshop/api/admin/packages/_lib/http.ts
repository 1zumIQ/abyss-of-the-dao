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
} from '@daoyuan/workshop-governance/moderation/domain';
import {
  workshopAdministrationAccessHttpErrorCode,
} from '@daoyuan/workshop-administration/server/http-access-error';
import {
  WORKSHOP_ADMIN_API_NO_STORE_HEADERS,
  hasNoQueryParameters,
  parseWorkshopJson,
  readWorkshopRouteParameters,
  workshopApiErrorMapping,
  workshopApiTransportErrorCodeSchema,
  workshopApiTransportErrors,
  type WorkshopApiErrorMapping,
  type WorkshopApiTransportErrorCode,
} from '@/app/workshop/api/_lib/http';
import type {
  WorkshopBrowserMutationGuardResult,
} from '@/app/workshop/api/_lib/browser-mutation';
import type {
  WorkshopCallerLockedRequestIdentity,
  WorkshopRequestIdentity,
} from '@daoyuan/workshop-governance/identity/server/request-actor';
import { z } from 'zod';
import {
  workshopBrowserJsonResponse,
  workshopValidatedBrowserJsonResponse,
} from '@daoyuan/workshop-client/server/browser-json';
import type { WorkshopHttpFailureOutcome } from '@daoyuan/workshop-observability/failure';
import { respondWorkshopRoute } from '@/app/workshop/api/_lib/http-effect';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

const workshopModerationPublicHttpErrorCodeSchema = z.union([
  workshopApiTransportErrorCodeSchema,
  z.enum([
    'PACKAGE_STATE_CONFLICT',
    'RELEASE_STATE_CONFLICT',
    'MUTATION_ID_CONFLICT',
  ]),
]);

const workshopModerationHttpErrorSchemaV1 = createEnvelopeSchema(
  WorkshopModerationHttpErrorSchemaVersion,
  z.object({
    code: workshopModerationPublicHttpErrorCodeSchema,
    message: z.string().min(1).max(256),
  }),
);

export type WorkshopModerationHttpErrorCode = WorkshopApiTransportErrorCode
  | WorkshopModerationErrorCode
  | WorkshopReleaseModerationErrorCode;

const transportErrors = workshopApiTransportErrors('moderation', {
  FORBIDDEN: 'Workshop administration permission is required',
  NOT_FOUND: 'The requested Workshop package does not exist',
});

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
} satisfies Record<WorkshopModerationErrorCode, WorkshopApiErrorMapping>);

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
} satisfies Record<WorkshopReleaseModerationErrorCode, WorkshopApiErrorMapping>);

/** A bare MUTATION_ID_CONFLICT code uses the package family's wording. */
const moderationCodeErrors = Object.freeze({
  ...releaseModerationErrors,
  ...moderationErrors,
});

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

export function workshopModerationHttpError(
  code: WorkshopModerationHttpErrorCode,
  status?: number,
): Response {
  return moderationHttpErrorResponse(
    code,
    workshopApiErrorMapping(code, moderationCodeErrors, transportErrors),
    status,
  );
}

function moderationHttpErrorResponse(
  code: WorkshopModerationHttpErrorCode,
  mapping: WorkshopApiErrorMapping,
  status?: number,
): Response {
  return workshopBrowserJsonResponse(workshopModerationHttpErrorSchemaV1, {
    schemaVersion: WorkshopModerationHttpErrorSchemaVersion,
    data: {
      code: publicModerationCode(code),
      message: mapping.message,
    },
  }, {
    status: status ?? mapping.status,
    headers: WORKSHOP_ADMIN_API_NO_STORE_HEADERS,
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

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

type WorkshopModerationGateDependencies = Readonly<{
  requirePrimarySession: (
    request: Request,
    environment: WorkshopEnvironment,
  ) => Promise<void>;
  environment: WorkshopEnvironment;
}>;

export type WorkshopModerationHandlerDependencies =
  WorkshopModerationGateDependencies & Readonly<{
    requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>;
  }>;

export type WorkshopModerationMutationHandlerDependencies =
  WorkshopModerationHandlerDependencies & Readonly<{
    requestIdentity: WorkshopCallerLockedRequestIdentity<WorkshopDatabaseTransaction>;
    evaluateMutationRequest: (
      request: Request,
      environment: WorkshopEnvironment,
    ) => WorkshopBrowserMutationGuardResult;
  }>;

/** Runs a moderation route core; its failures are declared by the moderation projection. */
export function respondWorkshopModerationRoute<Result extends Response | null>(
  operation: string,
  request: Request,
  read: () => Promise<Result>,
): Promise<Result | Response> {
  return respondWorkshopRoute('moderation', portStep(read), {
    request,
    subsystem: 'moderation',
    operation,
    project: projectWorkshopModerationHttpError,
  });
}

/** The codec validates while it encodes; the response only serializes and bounds the result. */
export function workshopModerationJsonResponse<Data>(
  codec: Readonly<{ encode: (data: Data) => unknown }>,
  data: Data,
): Response {
  return workshopValidatedBrowserJsonResponse(codec.encode(data), {
    headers: WORKSHOP_ADMIN_API_NO_STORE_HEADERS,
  });
}

/** Sends a read model its producer already validated in its codec's current Envelope. */
export function workshopModerationValidatedJsonResponse<Data>(
  codec: Readonly<{ schemaVersion: number }>,
  data: Data,
): Response {
  return workshopValidatedBrowserJsonResponse({ schemaVersion: codec.schemaVersion, data }, {
    headers: WORKSHOP_ADMIN_API_NO_STORE_HEADERS,
  });
}

/** Applies the exact zone gate, then requires the primary administration session. */
export function openWorkshopModerationRequest(
  dependencies: WorkshopModerationGateDependencies,
  request: Request,
  operation: string,
): Promise<Response | null> {
  return runPromise(Effect.gen(function* () {
    if (dependencies.environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
      return workshopModerationHttpError('NOT_FOUND');
    }
    return yield* portStep(() => respondWorkshopModerationRoute(operation, request, () => runPromise(Effect.gen(function* () {
      yield* portStep(() => dependencies.requirePrimarySession(request, dependencies.environment));
      return null;
    }))));
  }));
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
export function handleWorkshopModerationMutation<Parameters, Command, Mutation>(
  dependencies: WorkshopModerationMutationHandlerDependencies,
  request: Request,
  params: Promise<unknown>,
  route: WorkshopModerationMutationRoute<Parameters, Command, Mutation>,
): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    const closed = yield* portStep(() => openWorkshopModerationRequest(
      dependencies,
      request,
      route.operation,
    ));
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
    const parameters = yield* readWorkshopRouteParameters(params, route.parametersSchema);
    if (!parameters) return workshopModerationHttpError('NOT_FOUND');
    if (!hasNoQueryParameters(request)) {
      return workshopModerationHttpError('INVALID_REQUEST');
    }
    const body = yield* parseWorkshopJson(request, route.commandSchema);
    if (!body.ok) return workshopModerationHttpError(body.code, body.status);
    if (!route.targetsRoute(body.value, parameters)) {
      return workshopModerationHttpError('INVALID_REQUEST');
    }
    return yield* portStep(() => respondWorkshopModerationRoute(route.operation, request, () => runPromise(Effect.gen(function* () {
      return route.respond((yield* portStep(() => route.execute(body.value))));
    }))));
  }));
}
