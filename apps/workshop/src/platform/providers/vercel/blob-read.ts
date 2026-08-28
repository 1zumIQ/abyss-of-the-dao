import 'server-only';

import { createVercelBlobReadPlatform } from '@/platform/blob/server/vercel-blob-read';
import { resolveWorkshopRuntimeBlobConfig } from '@/platform/blob/server/runtime-config';

export function createWorkshopBlobReadPlatform(
  config = resolveWorkshopRuntimeBlobConfig(),
) {
  return createVercelBlobReadPlatform(config);
}
