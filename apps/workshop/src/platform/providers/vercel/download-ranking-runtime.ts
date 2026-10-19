import 'server-only';

import { getCache } from '@vercel/functions';

import type {
  DownloadRankingRuntimeCacheBoundary,
} from '@/modules/registry/server/download-rankings';

export function createWorkshopDownloadRankingRuntimeCache():
DownloadRankingRuntimeCacheBoundary {
  return getCache({
    namespace: 'daoyuan-workshop-artifact-downloads',
    namespaceSeparator: ':',
  });
}
