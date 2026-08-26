import 'server-only';

import {
  workshopMaintenanceExecutionEnvironmentSchema,
  workshopMaintenanceSecretSchema,
} from '@/platform/maintenance';

const INTERNAL_MAINTENANCE_ORIGIN = 'https://workshop.internal';
const CONSUMER_CACHE_PATH = (
  '/workshop/api/internal/maintenance/consumer-cache'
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
  environment: WorkshopCloudflareMaintenanceRequestEnvironment,
): Request {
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

  return new Request(`${INTERNAL_MAINTENANCE_ORIGIN}${CONSUMER_CACHE_PATH}`, {
    method: 'GET',
    headers: {
      Accept: '*/*',
      Authorization: `Bearer ${secret.data}`,
    },
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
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
  const request = createRequest(environment);
  const response = await dispatchRequest(dispatch, request);
  if (response.status !== 204 || response.redirected) {
    await rejectResponse(response);
  }
}
