import 'server-only';

import {
  createVercelBlobPlatform,
  createVercelRegistryCurrentPointerStore,
  createVercelRegistryReadinessBlobPort,
} from '@/platform/blob/server/vercel-blob-adapter';
import {
  resolveWorkshopRuntimeBlobConfig,
} from '@/platform/blob/server/runtime-config';

export const resolveWorkshopBlobProviderConfig = resolveWorkshopRuntimeBlobConfig;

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
