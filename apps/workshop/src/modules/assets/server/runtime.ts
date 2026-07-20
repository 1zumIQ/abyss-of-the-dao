import 'server-only';

import { workshopRequestIdentity } from '@/modules/identity/server';
import {
  createVercelBlobPlatform,
  resolveWorkshopRuntimeBlobConfig,
} from '@/platform/blob/server';
import { withWorkshopDb } from '@/platform/database/server';
import { z } from 'zod';

import { createDrizzleWorkshopImageAssetPersistence } from './drizzle-persistence';
import {
  createWorkshopImageAssetRequestService,
  workshopImageUploadCallbackUrlSchema,
  type WorkshopImageAssetRequestService,
} from './request-service';
import {
  createWorkshopImageAssetService,
  type WorkshopImageAssetService,
} from './service';

const PUBLIC_SITE_ORIGIN_VARIABLE = 'PUBLIC_SITE_ORIGIN' as const;
const WORKSHOP_IMAGE_UPLOAD_CALLBACK_PATH = '/workshop/api/assets/uploads';
const publicSiteOriginSchema = z.string().trim().min(1).max(2_048).url();

export class WorkshopImageAssetRuntimeConfigurationError extends Error {
  readonly code = 'WORKSHOP_IMAGE_ASSET_RUNTIME_CONFIGURATION_INVALID';

  constructor(readonly variableName: typeof PUBLIC_SITE_ORIGIN_VARIABLE) {
    super('Workshop image asset runtime configuration is invalid');
    this.name = 'WorkshopImageAssetRuntimeConfigurationError';
  }
}

export type WorkshopImageAssetMaintenanceService = Readonly<Pick<
  WorkshopImageAssetService<unknown>,
  'runExpiryBatch' | 'runGcBatch'
>>;

export type WorkshopImageAssetRuntime = Readonly<{
  requestService: WorkshopImageAssetRequestService;
  maintenanceService: WorkshopImageAssetMaintenanceService;
}>;

function isLoopback(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
}

export function resolveWorkshopImageUploadCallbackUrl(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): string {
  const parsed = publicSiteOriginSchema.safeParse(environment[PUBLIC_SITE_ORIGIN_VARIABLE]);
  if (!parsed.success) {
    throw new WorkshopImageAssetRuntimeConfigurationError(PUBLIC_SITE_ORIGIN_VARIABLE);
  }
  const origin = new URL(parsed.data);
  if (
    origin.pathname !== '/'
    || origin.search !== ''
    || origin.hash !== ''
    || origin.username !== ''
    || origin.password !== ''
    || (origin.protocol !== 'https:' && !(origin.protocol === 'http:' && isLoopback(origin.hostname)))
  ) {
    throw new WorkshopImageAssetRuntimeConfigurationError(PUBLIC_SITE_ORIGIN_VARIABLE);
  }
  const callbackUrl = `${origin.origin}${WORKSHOP_IMAGE_UPLOAD_CALLBACK_PATH}`;
  const callback = workshopImageUploadCallbackUrlSchema.safeParse(callbackUrl);
  if (!callback.success) {
    throw new WorkshopImageAssetRuntimeConfigurationError(PUBLIC_SITE_ORIGIN_VARIABLE);
  }
  return callback.data;
}

export function createWorkshopImageAssetRuntime(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopImageAssetRuntime {
  const blobPlatform = createVercelBlobPlatform(
    resolveWorkshopRuntimeBlobConfig(environment),
  );
  const uploadCallbackUrl = resolveWorkshopImageUploadCallbackUrl(environment);
  const imageAssets = createWorkshopImageAssetService({
    persistence: createDrizzleWorkshopImageAssetPersistence(),
    blobPlatform,
    uploadCallbackUrl,
    runTransaction: (operation) => withWorkshopDb(
      (database) => database.transaction(operation),
      environment,
    ),
  });
  const requestService = createWorkshopImageAssetRequestService(
    workshopRequestIdentity,
    imageAssets,
    blobPlatform.privateStore,
    { uploadCallbackUrl },
  );
  return Object.freeze({
    requestService,
    maintenanceService: imageAssets,
  });
}

let runtime: WorkshopImageAssetRuntime | undefined;

/** Runtime secrets and storage clients are composed once per Node process. */
export function getWorkshopImageAssetRuntime(): WorkshopImageAssetRuntime {
  runtime ??= createWorkshopImageAssetRuntime();
  return runtime;
}

/** Runtime secrets are resolved only after an enabled request reaches the asset handler. */
export function getWorkshopImageAssetRequestService(): WorkshopImageAssetRequestService {
  return getWorkshopImageAssetRuntime().requestService;
}

export function getWorkshopImageAssetMaintenanceService(): WorkshopImageAssetMaintenanceService {
  return getWorkshopImageAssetRuntime().maintenanceService;
}
