import 'server-only';

import { getCache } from '@vercel/functions';
import {
  createVercelRuntimeRankingCache,
  type ApplauseEnvironment,
  type ApplauseRankingSnapshotCache,
} from '@/modules/catalog/applause/server/ranking-cache';

export function createWikiProviderRankingCache(options: {
  environment: ApplauseEnvironment;
  featuredTopDatasetFingerprint: string;
  publishedVersionKeys: readonly string[];
}): ApplauseRankingSnapshotCache {
  return createVercelRuntimeRankingCache({
    ...options,
    getRuntimeCache: () => getCache({
      namespace: 'daoyuan-applause',
      namespaceSeparator: ':',
    }),
  });
}
