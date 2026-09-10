import { createProductionReadinessHandler } from '@daoyuan/monitoring/server';
import {
  WIKI_MONITORING_CACHE_OPTIONS,
} from '#wiki/provider/cache-headers';

import {
  probeWikiCommunityReadiness,
  projectWikiReadinessFailure,
} from '@/modules/community-monitoring/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = createProductionReadinessHandler({
  ...WIKI_MONITORING_CACHE_OPTIONS,
  component: 'community',
  zone: 'wiki',
  probe: probeWikiCommunityReadiness,
  onProbeFailure(error) {
    console.error(JSON.stringify({
      event: 'wiki_readiness_failure',
      component: 'community',
      ...projectWikiReadinessFailure(error),
    }));
  },
});
