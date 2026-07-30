import { createHealthzHandler } from '@daoyuan/monitoring/server';
import {
  WIKI_MONITORING_CACHE_OPTIONS,
} from '#wiki/provider/cache-headers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = createHealthzHandler({
  ...WIKI_MONITORING_CACHE_OPTIONS,
  component: 'wiki-runtime',
  zone: 'wiki',
});
