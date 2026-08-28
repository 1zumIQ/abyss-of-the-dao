import 'server-only';

import {
  createVercelBlobPlatform,
  createVercelRegistryCurrentPointerStore,
  createVercelRegistryReadinessBlobPort,
} from '@/platform/blob/server/vercel-blob-adapter';
import { resolveWorkshopRuntimeBlobConfig } from '@/platform/blob/server/runtime-config';

export {
  isAuthenticWorkshopBlobProviderRuntimeConfigurationError,
  resolveWorkshopBlobProviderConfig,
  WorkshopBlobProviderRuntimeConfigurationError,
} from './blob-config';

export function createWorkshopBlobPlatform(
  config = resolveWorkshopRuntimeBlobConfig(),
) {
  return createVercelBlobPlatform(config);
}

export function createWorkshopRegistryCurrentPointerStore(
  config = resolveWorkshopRuntimeBlobConfig(),
) {
  return createVercelRegistryCurrentPointerStore(config);
}

export function createWorkshopRegistryReadinessBlobPort(
  config = resolveWorkshopRuntimeBlobConfig(),
) {
  return createVercelRegistryReadinessBlobPort(config);
}
