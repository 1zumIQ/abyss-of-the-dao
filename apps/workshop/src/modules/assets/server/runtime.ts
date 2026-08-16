import 'server-only';

import type {
  WorkshopRequestIdentity,
} from '@/modules/identity/server/request-actor';
import {
  createWorkshopBlobPlatform,
  resolveWorkshopBlobProviderConfig,
} from '#workshop/provider/blob';
import { deferWorkshopTask } from '#workshop/provider/request-lifecycle';
import { deferWorkshopCleanupOutbox } from '@/modules/cleanup/server';
import {
  withWorkshopDb,
  type WorkshopDatabaseTransaction,
} from '@/platform/database/server/client';
import { z } from 'zod';

import type { WorkshopImageDraftUpdatePort } from './draft-update-port';
import { createDrizzleWorkshopImageAssetPersistence } from './drizzle-persistence';
import {
  createWorkshopImageAssetRequestService,
  WORKSHOP_IMAGE_UPLOAD_CALLBACK_PATH,
  workshopImageUploadCallbackUrlSchema,
  type WorkshopImageAssetRequestService,
} from './request-service';
import {
  createWorkshopImageAssetService,
  type WorkshopImageNormalizer,
  type WorkshopImageAssetService,
} from './service';

const PUBLIC_SITE_ORIGIN_VARIABLE = 'PUBLIC_SITE_ORIGIN' as const;
const publicSiteOriginSchema = z.string().trim().min(1).max(2_048).url();

const workshopImageAssetRuntimeConfigurationErrorIdentities = new WeakSet<object>();

export class WorkshopImageAssetRuntimeConfigurationError extends Error {
  readonly code = 'WORKSHOP_IMAGE_ASSET_RUNTIME_CONFIGURATION_INVALID';

  constructor(readonly variableName: typeof PUBLIC_SITE_ORIGIN_VARIABLE) {
    super('Workshop image asset runtime configuration is invalid');
    this.name = 'WorkshopImageAssetRuntimeConfigurationError';
    workshopImageAssetRuntimeConfigurationErrorIdentities.add(this);
  }
}

export function isAuthenticWorkshopImageAssetRuntimeConfigurationError(
  error: unknown,
): error is WorkshopImageAssetRuntimeConfigurationError {
  return typeof error === 'object'
    && error !== null
    && workshopImageAssetRuntimeConfigurationErrorIdentities.has(error);
}

export type WorkshopImageAssetMaintenanceService = Readonly<Pick<
  WorkshopImageAssetService<unknown>,
  'runExpiryCleanup' | 'runGcCleanup'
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
  draftUpdates: WorkshopImageDraftUpdatePort,
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>,
  environment: Readonly<Record<string, string | undefined>> = process.env,
  normalizeImage?: WorkshopImageNormalizer,
): WorkshopImageAssetRuntime {
  const blobPlatform = createWorkshopBlobPlatform(
    resolveWorkshopBlobProviderConfig(environment),
  );
  const uploadCallbackUrl = resolveWorkshopImageUploadCallbackUrl(environment);
  const deferCleanupOutbox = (outboxId: string) => {
    deferWorkshopCleanupOutbox(outboxId, environment);
  };
  const imageAssets = createWorkshopImageAssetService({
    persistence: createDrizzleWorkshopImageAssetPersistence(draftUpdates),
    blobPlatform,
    uploadCallbackUrl,
    deferTask: deferWorkshopTask,
    deferCleanupOutbox,
    ...(normalizeImage === undefined ? {} : { normalizeImage }),
    runTransaction: (operation) => withWorkshopDb(
      (database) => database.transaction(operation),
      environment,
    ),
  });
  const requestService = createWorkshopImageAssetRequestService(
    requestIdentity,
    imageAssets,
    blobPlatform.privateStore,
    { uploadCallbackUrl, deferCleanupOutbox: deferWorkshopCleanupOutbox },
  );
  return Object.freeze({
    requestService,
    maintenanceService: imageAssets,
  });
}
