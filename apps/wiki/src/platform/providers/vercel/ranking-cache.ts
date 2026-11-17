import 'server-only';

import { getCache } from '@vercel/functions';
import type { ApplauseEnvironment } from '@daoyuan/applause/application';
import {
  createApplauseRankingCache,
  type ApplauseRankingSnapshotCache,
} from '@daoyuan/applause/server/ranking-cache';

export function createWikiProviderRankingCache(options: {
  environment: ApplauseEnvironment;
}): ApplauseRankingSnapshotCache {
  return createApplauseRankingCache({
    ...options,
    cache: getCache({
      namespace: 'daoyuan-applause',
      namespaceSeparator: ':',
    }),
  });
}
