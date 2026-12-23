import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import {
  REGISTRY_CONSUMER_CACHE_REFRESH_HEADER,
  encodeRegistryConsumerCacheRefreshHeader,
  type RegistryConsumerCacheRefreshTarget,
} from '@daoyuan/registry/domain/consumer-cache-invalidation';

import { readWorkshopMaintenanceSecret, WORKSHOP_CONSUMER_CACHE_REFRESH_PATH } from '@/platform/maintenance';
import { runtimeEnvironmentSchema } from '@daoyuan/schema/runtime-environment';
import { projectWorkshopError } from '@daoyuan/workshop-observability/failure';
import type { SanitizedWorkshopError } from '@daoyuan/workshop-observability/failure/contract';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';
import { isWorkshopZoneEnabled } from '@daoyuan/schema/workshop-runtime-environment';

const INTERNAL_MAINTENANCE_ORIGIN = 'https://workshop.internal';

type WorkshopMaintenanceRequestDispatch = (
  request: Request,
) => Promise<Response>;

type WorkshopCloudflareMaintenanceRequestEnvironment = Readonly<{
  DAOYUAN_ENVIRONMENT?: string;
  DAOYUAN_WORKSHOP_ZONE_ENABLED?: string;
  DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET?: string;
  CRON_SECRET?: string;
}>;

type MaintenanceRequestFailureReason =
  | 'configuration_invalid'
  | 'request_creation_failed'
  | 'dispatch_failed'
  | 'response_read_failed'
  | 'response_rejected';

class WorkshopCloudflareMaintenanceRequestError extends Error {
  readonly _tag = 'WorkshopCloudflareMaintenanceRequestError';
  readonly code = 'WORKSHOP_CLOUDFLARE_MAINTENANCE_REQUEST_FAILED';

  constructor(
    readonly reason: MaintenanceRequestFailureReason,
    readonly providerStatus?: number,
    options?: ErrorOptions,
  ) {
    super('Workshop Cloudflare maintenance request failed', options);
    this.name = 'WorkshopCloudflareMaintenanceRequestError';
  }
}

export function projectWorkshopCloudflareMaintenanceRequestFailure(
  error: unknown,
): SanitizedWorkshopError {
  const providerStatus = error instanceof WorkshopCloudflareMaintenanceRequestError ? error.providerStatus : undefined;
  return { ...projectWorkshopError(error), ...(providerStatus === undefined ? {} : { providerStatus }) };
}

function failure(
  reason: MaintenanceRequestFailureReason,
  providerStatus?: number,
  options?: ErrorOptions,
): WorkshopCloudflareMaintenanceRequestError {
  return new WorkshopCloudflareMaintenanceRequestError(reason, providerStatus, options);
}

function createRequest(
  environment: WorkshopCloudflareMaintenanceRequestEnvironment,
  target?: RegistryConsumerCacheRefreshTarget,
): Effect.Effect<Request, WorkshopCloudflareMaintenanceRequestError> {
  const parsedEnvironment = runtimeEnvironmentSchema.safeParse(environment.DAOYUAN_ENVIRONMENT);
  if (
    !isWorkshopZoneEnabled(environment)
    || !parsedEnvironment.success
    || parsedEnvironment.data === 'development'
  ) {
    return Effect.fail(failure('configuration_invalid'));
  }
  const secret = readWorkshopMaintenanceSecret(environment, parsedEnvironment.data);
  if (secret === null) return Effect.fail(failure('configuration_invalid'));

  return Effect.try({
    try: () => new Request(`${INTERNAL_MAINTENANCE_ORIGIN}${WORKSHOP_CONSUMER_CACHE_REFRESH_PATH}`, {
      method: 'GET',
      headers: {
        Accept: '*/*',
        Authorization: `Bearer ${secret}`,
        ...(target === undefined ? {} : {
          [REGISTRY_CONSUMER_CACHE_REFRESH_HEADER]: encodeRegistryConsumerCacheRefreshHeader(target),
        }),
      },
      redirect: 'manual',
    }),
    // oxlint-disable-next-line daoyuan-errors/map-error-keeps-cause -- The runtime's error for an invalid header value quotes it, and one of them is the secret.
    catch: () => failure('request_creation_failed'),
  });
}

function rejectResponse(response: Response): Effect.Effect<never, WorkshopCloudflareMaintenanceRequestError> {
  return Effect.gen(function* () {
    const { providerStatus, body } = yield* Effect.try({
      try: () => ({ providerStatus: response.status, body: response.body }),
      catch: (cause) => failure('response_read_failed', undefined, { cause }),
    });
    if (body !== null) {
      yield* portStep(() => body.cancel()).pipe(
        // The rejection is reported with the provider status below; a body that cannot be cancelled adds nothing.
        Effect.ignore,
      );
    }
    return yield* Effect.fail(failure('response_rejected', providerStatus));
  });
}

const performConsumerCacheRefresh = Effect.fn('workshop.maintenance-request.refresh')(function* (
  dispatch: WorkshopMaintenanceRequestDispatch,
  environment: WorkshopCloudflareMaintenanceRequestEnvironment,
  target?: RegistryConsumerCacheRefreshTarget,
) {
  const request = yield* createRequest(environment, target);
  const response = yield* portStep(() => dispatch(request)).pipe(
    Effect.mapError((cause) => failure('dispatch_failed', undefined, { cause })),
  );
  const accepted = yield* Effect.try({
    try: () => response.status === 204 && !response.redirected,
    catch: (cause) => failure('response_read_failed', undefined, { cause }),
  });
  if (!accepted) {
    yield* rejectResponse(response);
  }
});

/** A receiver rejects with 400 only a scope header it cannot decode. */
function isUndecodableScope(error: unknown): boolean {
  return error instanceof WorkshopCloudflareMaintenanceRequestError
    && error.reason === 'response_rejected'
    && error.providerStatus === 400;
}

/**
 * A receiver that cannot decode the scope answers 400; only that falls back to
 * one full refresh. Any other failure reaches the caller's retry with the same
 * scope.
 */
export function refreshWorkshopConsumerPages(
  dispatch: WorkshopMaintenanceRequestDispatch,
  environment: WorkshopCloudflareMaintenanceRequestEnvironment,
  target?: RegistryConsumerCacheRefreshTarget,
): Promise<void> {
  return runPromise(performConsumerCacheRefresh(dispatch, environment, target).pipe(
    Effect.catch((error) => {
      if (target === undefined || !isUndecodableScope(error)) return Effect.fail(error);
      // Report the recovered failure so a broken scoped path cannot silently
      // turn every refresh into a full purge.
      reportWorkshopFailure(error, {
        level: 'warning',
        boundary: 'maintenance',
        subsystem: 'registry',
        operation: 'refresh_scoped_consumer_cache',
        retryable: true,
        errorProjection: projectWorkshopCloudflareMaintenanceRequestFailure(error),
      });
      return performConsumerCacheRefresh(dispatch, environment);
    }),
  ));
}
