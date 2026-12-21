import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import {
  REGISTRY_CONSUMER_CACHE_REFRESH_HEADER,
  encodeRegistryConsumerCacheRefreshHeader,
  type RegistryConsumerCacheRefreshTarget,
} from '@daoyuan/registry/domain/consumer-cache-invalidation';

import {
  workshopMaintenanceExecutionEnvironmentSchema,
  workshopMaintenanceSecretSchema,
} from '@/platform/maintenance';
import {
  sanitizedWorkshopErrorSchema,
  type SanitizedWorkshopError,
} from '@daoyuan/workshop-observability/failure/contract';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

const INTERNAL_MAINTENANCE_ORIGIN = 'https://workshop.internal';
const CONSUMER_CACHE_PATH = (
  '/workshop/api/internal/maintenance/consumer-cache'
) as const;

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

const unknownFailure = Object.freeze({
  kind: 'UnknownFailure',
} satisfies SanitizedWorkshopError);
const errorIdentities = new WeakSet<object>();
const errorProjections = new WeakMap<object, SanitizedWorkshopError>();

class WorkshopCloudflareMaintenanceRequestError extends Error {
  readonly code = 'WORKSHOP_CLOUDFLARE_MAINTENANCE_REQUEST_FAILED';
  readonly reason: MaintenanceRequestFailureReason;
  readonly providerStatus: number | undefined;

  constructor(
    reason: MaintenanceRequestFailureReason,
    providerStatus?: number,
    options?: ErrorOptions,
  ) {
    super('Workshop Cloudflare maintenance request failed', options);
    this.name = 'WorkshopCloudflareMaintenanceRequestError';
    this.reason = reason;
    this.providerStatus = providerStatus;
    const projection = sanitizedWorkshopErrorSchema.safeParse({
      kind: 'WorkshopCloudflareMaintenanceRequestError',
      code: this.code,
      reason,
      ...(providerStatus === undefined ? {} : { providerStatus }),
    });
    errorIdentities.add(this);
    errorProjections.set(
      this,
      projection.success ? Object.freeze(projection.data) : unknownFailure,
    );
  }
}

export function projectWorkshopCloudflareMaintenanceRequestFailure(
  error: unknown,
): SanitizedWorkshopError {
  try {
    if (
      typeof error !== 'object'
      || error === null
      || !errorIdentities.has(error)
    ) {
      return unknownFailure;
    }
    return errorProjections.get(error) ?? unknownFailure;
  } catch {
    return unknownFailure;
  }
}

function fail(
  reason: MaintenanceRequestFailureReason,
  providerStatus?: number,
): never {
  throw new WorkshopCloudflareMaintenanceRequestError(reason, providerStatus);
}

function createRequest(
  environment: WorkshopCloudflareMaintenanceRequestEnvironment,
  target?: RegistryConsumerCacheRefreshTarget,
): Request {
  const parsedEnvironment = workshopMaintenanceExecutionEnvironmentSchema.safeParse(
    environment.DAOYUAN_ENVIRONMENT,
  );
  if (
    environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true'
    || !parsedEnvironment.success
    || parsedEnvironment.data === 'development'
  ) {
    return fail('configuration_invalid');
  }
  const secret = workshopMaintenanceSecretSchema.safeParse(
    parsedEnvironment.data === 'preview'
      ? environment.DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET
      : environment.CRON_SECRET,
  );
  if (!secret.success) return fail('configuration_invalid');

  try {
    return new Request(`${INTERNAL_MAINTENANCE_ORIGIN}${CONSUMER_CACHE_PATH}`, {
      method: 'GET',
      headers: {
        Accept: '*/*',
        Authorization: `Bearer ${secret.data}`,
        ...(target === undefined ? {} : {
          [REGISTRY_CONSUMER_CACHE_REFRESH_HEADER]: encodeRegistryConsumerCacheRefreshHeader(target),
        }),
      },
      redirect: 'manual',
    });
  } catch {
    return fail('request_creation_failed');
  }
}

function failure(
  reason: MaintenanceRequestFailureReason,
  providerStatus?: number,
  options?: ErrorOptions,
): WorkshopCloudflareMaintenanceRequestError {
  return new WorkshopCloudflareMaintenanceRequestError(reason, providerStatus, options);
}

function rejectResponse(response: Response): Effect.Effect<never, WorkshopCloudflareMaintenanceRequestError> {
  return Effect.gen(function* () {
    const { providerStatus, body } = yield* Effect.try({
      try: () => ({ providerStatus: response.status, body: response.body }),
      catch: () => failure('response_read_failed'),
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
  const request = createRequest(environment, target);
  const response = yield* portStep(() => dispatch(request)).pipe(
    Effect.mapError((cause) => failure('dispatch_failed', undefined, { cause })),
  );
  const accepted = yield* Effect.try({
    try: () => response.status === 204 && !response.redirected,
    catch: () => failure('response_read_failed'),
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
    // The request's own checks throw their failure; it is the refresh's failure.
    Effect.catchDefect(Effect.fail),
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
