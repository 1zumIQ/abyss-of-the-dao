import 'server-only';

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

async function rejectResponse(response: Response): Promise<never> {
  let providerStatus: number;
  try {
    providerStatus = response.status;
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- The rejection is reported with the provider status below; a body that cannot be cancelled adds nothing.
    await response.body?.cancel().catch(() => undefined);
  } catch {
    return fail('response_read_failed');
  }
  return fail('response_rejected', providerStatus);
}

async function dispatchRequest(
  dispatch: WorkshopMaintenanceRequestDispatch,
  request: Request,
): Promise<Response> {
  try {
    return await dispatch(request);
  } catch {
    return fail('dispatch_failed');
  }
}

async function performConsumerCacheRefresh(
  dispatch: WorkshopMaintenanceRequestDispatch,
  environment: WorkshopCloudflareMaintenanceRequestEnvironment,
  target?: RegistryConsumerCacheRefreshTarget,
): Promise<void> {
  const request = createRequest(environment, target);
  const response = await dispatchRequest(dispatch, request);
  let accepted: boolean;
  try {
    accepted = response.status === 204 && !response.redirected;
  } catch {
    return fail('response_read_failed');
  }
  if (!accepted) {
    await rejectResponse(response);
  }
}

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
export async function refreshWorkshopConsumerPages(
  dispatch: WorkshopMaintenanceRequestDispatch,
  environment: WorkshopCloudflareMaintenanceRequestEnvironment,
  target?: RegistryConsumerCacheRefreshTarget,
): Promise<void> {
  try {
    await performConsumerCacheRefresh(dispatch, environment, target);
  } catch (error) {
    if (target === undefined || !isUndecodableScope(error)) throw error;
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
    await performConsumerCacheRefresh(dispatch, environment);
  }
}
