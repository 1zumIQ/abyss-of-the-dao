import 'server-only';

import { encodeAuthoringReadResponse } from '@daoyuan/editor/authoring/server/read-model';
import { workshopDraftLocatorSchema } from '@daoyuan/editor/domain/contracts';
import {
  WorkshopIdentityError,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopReadOnlyRequestIdentity } from '@daoyuan/workshop-governance/identity/server/read-only-identity';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import type { WorkshopHttpFailureOutcome } from '@daoyuan/workshop-observability/failure';
import { mapAndReportWorkshopHttpFailure } from '@daoyuan/workshop-observability/server/reporter';
import { workshopEncodedBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';

import {
  WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
  workshopAuthoringHttpError,
  workshopAuthoringHttpFailure,
} from './http';
import {
  WORKSHOP_API_NO_STORE_HEADERS,
  workshopApiIdentityErrorCode,
} from '../../_lib/http';
import { respondWorkshopRoute } from '@/app/workshop/api/_lib/http-effect';
import * as Effect from 'effect/Effect';
import * as Result from 'effect/Result';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { hasNoQueryParameters, hasNoRequestBody } from '@daoyuan/http/request-body';
import { isWorkshopZoneEnabled } from '@daoyuan/schema/workshop-runtime-environment';

export type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;
export type DynamicParameters = Readonly<Record<string, string | readonly string[]>>;

/**
 * Sends a read model its query already validated: serialized once and bounded
 * by exactly those bytes, without parsing it again.
 */
export function workshopAuthoringReadResponse<Data>(
  section: string,
  data: Data,
  schemaVersion: number = WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
): Response {
  return workshopEncodedBrowserJsonResponse(
    encodeAuthoringReadResponse(section, { schemaVersion, data }),
    { headers: WORKSHOP_API_NO_STORE_HEADERS },
  );
}

export function preflightAuthoringRead(
  request: Request,
  environment: WorkshopEnvironment,
  allowQuery = false,
): Response | null {
  if (!isWorkshopZoneEnabled(environment)) {
    return workshopAuthoringHttpError('NOT_FOUND');
  }
  if (
    request.method !== 'GET'
    || !hasNoRequestBody(request)
    || (!allowQuery && !hasNoQueryParameters(request))
  ) {
    return workshopAuthoringHttpError('INVALID_REQUEST');
  }
  return null;
}

function mapAuthoringReadError(error: unknown) {
  const code = error instanceof WorkshopIdentityError ? workshopApiIdentityErrorCode(error.code) : null;
  return workshopAuthoringHttpFailure(code ?? 'SERVICE_UNAVAILABLE');
}

/** Runs an authoring read core; its failures are declared by the authoring read projection. */
export function respondAuthoringRead(
  operation: string,
  request: Request,
  read: () => Promise<Response>,
): Promise<Response> {
  return respondWorkshopRoute('authoring', portStep(read), {
    request,
    subsystem: 'authoring',
    operation,
    project: mapAuthoringReadError,
  });
}

export type WorkshopDraftViewHandlerDependencies = Readonly<{
  requestIdentity: WorkshopReadOnlyRequestIdentity<WorkshopDatabaseTransaction>;
  environment: WorkshopEnvironment;
}>;

/**
 * Reads one derived Draft view; failures outside its own errors are unavailable, never identity-specific.
 * A read may answer with work that finishes after its transaction.
 */
export function readDraftView<Result>(
  request: Request,
  params: Promise<DynamicParameters>,
  dependencies: WorkshopDraftViewHandlerDependencies,
  options: Readonly<{
    operation: string;
    parametersOperation: string;
    /** The view has query parameters, which its handler has checked. */
    allowQuery?: boolean;
    read: (
      transaction: WorkshopDatabaseTransaction,
      actor: WorkshopActor,
      draftId: string,
    ) => Promise<Result | (() => Promise<Result>) | null>;
    respond: (result: Result) => Response;
    mapError: (error: unknown) => WorkshopHttpFailureOutcome;
  }>,
): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    const rejected = preflightAuthoringRead(request, dependencies.environment, options.allowQuery);
    if (rejected) return rejected;
    const rawParameters = yield* Effect.result(portStep(() => params));
    if (Result.isFailure(rawParameters)) {
      return mapAndReportWorkshopHttpFailure(
        rawParameters.failure,
        'authoring',
        options.parametersOperation,
        () => workshopAuthoringHttpFailure('NOT_FOUND'),
        request,
      );
    }
    const parsed = workshopDraftLocatorSchema.safeParse(rawParameters.success);
    if (!parsed.success) return workshopAuthoringHttpError('NOT_FOUND');

    return yield* portStep(() => respondWorkshopRoute('authoring', Effect.gen(function* () {
      const outcome = yield* portStep(() => dependencies.requestIdentity.withReadOnlyActor(
        request,
        (actor, transaction) => options.read(transaction, actor, parsed.data.draftId),
        dependencies.environment,
      ));
      const opened = outcome?.result ?? null;
      const result = typeof opened === 'function' ? yield* portStep(opened as () => Promise<Result>) : opened;
      return result === null
        ? workshopAuthoringHttpError('NOT_FOUND')
        : options.respond(result);
    }), {
      request,
      subsystem: 'authoring',
      operation: options.operation,
      project: options.mapError,
    }));
  }));
}
