import 'server-only';

import type {
  ApplauseEnvironment,
  ApplauseRankingSnapshotCache,
} from '@/modules/catalog/applause/server/ranking-cache';

// Redis is the applause data source, not a cache layer, and Cloudflare has no
// Runtime Cache equivalent: caching is intentionally disabled on this provider
// (reads always miss, writes never persist).
export function createWikiProviderRankingCache(_options: {
  environment: ApplauseEnvironment;
  featuredTopDatasetFingerprint: string;
  publishedVersionKeys: readonly string[];
}): ApplauseRankingSnapshotCache {
  return {
    getWeekly: async () => undefined,
    setWeekly: async () => undefined,
    getFull: async () => undefined,
    setFull: async () => undefined,
  };
}
