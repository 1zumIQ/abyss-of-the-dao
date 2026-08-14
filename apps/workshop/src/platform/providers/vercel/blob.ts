import 'server-only';

import {
  createVercelBlobPlatform,
  createVercelRegistryCurrentPointerStore,
  createVercelRegistryReadinessBlobPort,
} from '@/platform/blob/server/vercel-blob-adapter';
import {
  isAuthenticWorkshopBlobConfigurationError,
  resolveWorkshopRuntimeBlobConfig,
  WorkshopBlobConfigurationError,
} from '@/platform/blob/server/runtime-config';

export const resolveWorkshopBlobProviderConfig = resolveWorkshopRuntimeBlobConfig;
export const WorkshopBlobProviderRuntimeConfigurationError =
  WorkshopBlobConfigurationError;
export const isAuthenticWorkshopBlobProviderRuntimeConfigurationError =
  isAuthenticWorkshopBlobConfigurationError;

export function createWorkshopBlobPlatform(
  config = resolveWorkshopBlobProviderConfig(),
) {
  return createVercelBlobPlatform(config);
}

export function createWorkshopRegistryCurrentPointerStore(
  config = resolveWorkshopBlobProviderConfig(),
) {
  return createVercelRegistryCurrentPointerStore(config);
}

export function createWorkshopRegistryReadinessBlobPort(
  config = resolveWorkshopBlobProviderConfig(),
) {
  return createVercelRegistryReadinessBlobPort(config);
}
