import 'server-only';

import { env } from 'cloudflare:workers';

import { createWorkshopR2BlobReadPlatform } from './r2-blob-read';
import { resolveWorkshopR2RuntimeConfig } from '@daoyuan/blob/workshop/server/r2-runtime-config';

export function createWorkshopBlobReadPlatform(
  config = resolveWorkshopR2RuntimeConfig(),
) {
  return createWorkshopR2BlobReadPlatform(config, {
    public: env.WORKSHOP_PUBLIC_OBJECTS,
    private: env.WORKSHOP_PRIVATE_OBJECTS,
  });
}
