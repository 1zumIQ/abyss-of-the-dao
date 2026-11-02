import 'server-only';

import { createCloudflareRuntimeCache } from '@daoyuan/cache/cloudflare';
import type { RuntimeCache } from '@daoyuan/cache/contracts';

const cache = createCloudflareRuntimeCache('https://workshop-runtime-cache.daoyuan.invalid');

export function createWorkshopDownloadRankingRuntimeCache(): RuntimeCache {
  return cache;
}
