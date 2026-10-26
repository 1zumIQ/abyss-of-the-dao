import { createHealthzHandler } from '@daoyuan/monitoring/server';
import {
  createWikiProviderCacheHeaders,
} from '#wiki/provider/cache-headers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = createHealthzHandler({
  environment: () => process.env,
  cdnHeaders: createWikiProviderCacheHeaders('no-store'),
  component: 'wiki-runtime',
  zone: 'wiki',
});
