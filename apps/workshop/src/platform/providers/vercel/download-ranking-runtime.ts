import 'server-only';

import { getCache } from '@vercel/functions';
import { after } from 'next/server';

import type {
  DownloadRankingBackgroundScheduler,
  DownloadRankingRuntimeCacheBoundary,
} from '@/modules/registry/server/download-rankings';

export type WorkshopDownloadRankingRuntimePlatform = Readonly<{
  cache: DownloadRankingRuntimeCacheBoundary;
  background: DownloadRankingBackgroundScheduler;
}>;

export function createWorkshopDownloadRankingRuntimePlatform():
WorkshopDownloadRankingRuntimePlatform {
  return Object.freeze({
    cache: getCache({
      namespace: 'daoyuan-workshop-artifact-downloads',
      namespaceSeparator: ':',
    }),
    background: Object.freeze({ schedule: after }),
  });
}
