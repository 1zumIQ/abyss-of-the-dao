import 'server-only';

import { env } from 'cloudflare:workers';

import {
  createWorkshopR2BlobPlatform,
  createWorkshopR2RegistryCurrentPointerStore,
  createWorkshopR2RegistryReadinessBlobPort,
} from '@/platform/blob/server/r2-blob-adapter';
import {
  resolveWorkshopR2RuntimeConfig,
} from '@/platform/blob/server/r2-runtime-config';

export const resolveWorkshopBlobProviderConfig = resolveWorkshopR2RuntimeConfig;

function buckets() {
  return Object.freeze({
    public: env.WORKSHOP_PUBLIC_OBJECTS,
    private: env.WORKSHOP_PRIVATE_OBJECTS,
  });
}

export function createWorkshopBlobPlatform(
  config = resolveWorkshopBlobProviderConfig(),
) {
  return createWorkshopR2BlobPlatform(config, buckets());
}

export function createWorkshopRegistryCurrentPointerStore(
  config = resolveWorkshopBlobProviderConfig(),
) {
  return createWorkshopR2RegistryCurrentPointerStore(config, buckets().private);
}

export function createWorkshopRegistryReadinessBlobPort(
  config = resolveWorkshopBlobProviderConfig(),
) {
  return createWorkshopR2RegistryReadinessBlobPort(config, buckets());
}
