import 'server-only';

import { createCloudflareRuntimeCache } from '@daoyuan/cache/cloudflare';
import type { ApplauseEnvironment } from '@daoyuan/applause/application';
import {
  createApplauseRankingCache,
  type ApplauseRankingSnapshotCache,
} from '@daoyuan/applause/server/ranking-cache';

const cache = createCloudflareRuntimeCache('https://wiki-runtime-cache.daoyuan.invalid');

export function createWikiProviderRankingCache(options: {
  environment: ApplauseEnvironment;
}): ApplauseRankingSnapshotCache {
  return createApplauseRankingCache({ ...options, cache });
}
