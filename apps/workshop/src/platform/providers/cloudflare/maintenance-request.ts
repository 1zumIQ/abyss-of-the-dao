import 'server-only';

import {
  workshopRegistryMaintenanceSummarySchemaV1,
  type WorkshopRegistryMaintenanceExecution,
} from '@/modules/registry/domain';
import {
  workshopMaintenanceExecutionEnvironmentSchema,
  workshopMaintenanceSecretSchema,
} from '@/platform/maintenance';

const INTERNAL_MAINTENANCE_ORIGIN = 'https://workshop.internal';
const CONSUMER_CACHE_PATH = (
  '/workshop/api/internal/maintenance/consumer-cache'
) as const;
const REGISTRY_MAINTENANCE_PATH = (
  '/workshop/api/internal/maintenance/registry'
) as const;

export type WorkshopMaintenanceRequestDispatch = (
  request: Request,
) => Promise<Response>;

export type WorkshopCloudflareMaintenanceRequestEnvironment = Readonly<{
  DAOYUAN_ENVIRONMENT?: string;
  DAOYUAN_WORKSHOP_ZONE_ENABLED?: string;
  DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET?: string;
  CRON_SECRET?: string;
}>;

export class WorkshopCloudflareMaintenanceRequestError extends Error {
  readonly code = 'WORKSHOP_CLOUDFLARE_MAINTENANCE_REQUEST_FAILED';

  constructor() {
    super('Workshop Cloudflare maintenance request failed');
    this.name = 'WorkshopCloudflareMaintenanceRequestError';
  }
}

function fail(): never {
  throw new WorkshopCloudflareMaintenanceRequestError();
}

function createRequest(
  path: typeof CONSUMER_CACHE_PATH | typeof REGISTRY_MAINTENANCE_PATH,
  environment: WorkshopCloudflareMaintenanceRequestEnvironment,
): Readonly<{
  executionEnvironment: 'preview' | 'production';
  request: Request;
}> {
  const parsedEnvironment = workshopMaintenanceExecutionEnvironmentSchema.safeParse(
    environment.DAOYUAN_ENVIRONMENT,
  );
  if (
    environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true'
    || !parsedEnvironment.success
    || parsedEnvironment.data === 'development'
  ) {
    return fail();
  }
  const secret = workshopMaintenanceSecretSchema.safeParse(
    parsedEnvironment.data === 'preview'
      ? environment.DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET
      : environment.CRON_SECRET,
  );
  if (!secret.success) return fail();

  return Object.freeze({
    executionEnvironment: parsedEnvironment.data,
    request: new Request(`${INTERNAL_MAINTENANCE_ORIGIN}${path}`, {
      method: 'GET',
      headers: {
        Accept: path === REGISTRY_MAINTENANCE_PATH
          ? 'application/json'
          : '*/*',
        Authorization: `Bearer ${secret.data}`,
      },
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    }),
  });
}

async function rejectResponse(response: Response): Promise<never> {
  await response.body?.cancel().catch(() => undefined);
  return fail();
}

async function dispatchRequest(
  dispatch: WorkshopMaintenanceRequestDispatch,
  request: Request,
): Promise<Response> {
  try {
    return await dispatch(request);
  } catch {
    return fail();
  }
}

export async function refreshWorkshopConsumerPages(
  dispatch: WorkshopMaintenanceRequestDispatch,
  environment: WorkshopCloudflareMaintenanceRequestEnvironment,
): Promise<void> {
  const { request } = createRequest(CONSUMER_CACHE_PATH, environment);
  const response = await dispatchRequest(dispatch, request);
  if (response.status !== 204 || response.redirected) {
    await rejectResponse(response);
  }
}

export async function runWorkshopRegistryMaintenanceInRequestContext(
  dispatch: WorkshopMaintenanceRequestDispatch,
  environment: WorkshopCloudflareMaintenanceRequestEnvironment,
): Promise<WorkshopRegistryMaintenanceExecution> {
  const { executionEnvironment, request } = createRequest(
    REGISTRY_MAINTENANCE_PATH,
    environment,
  );
  const response = await dispatchRequest(dispatch, request);
  const contentType = response.headers.get('content-type')
    ?.split(';', 1)[0]
    ?.trim()
    .toLowerCase();
  if (
    response.status !== 200
    || response.redirected
    || contentType !== 'application/json'
  ) {
    return rejectResponse(response);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return fail();
  }
  const parsed = workshopRegistryMaintenanceSummarySchemaV1.safeParse(payload);
  if (
    !parsed.success
    || parsed.data.data.environment !== executionEnvironment
    || parsed.data.data.relayedPreview !== null
  ) {
    return fail();
  }
  return parsed.data.data.local;
}
