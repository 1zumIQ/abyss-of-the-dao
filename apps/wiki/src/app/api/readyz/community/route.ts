import { createProductionReadinessHandler } from '@daoyuan/monitoring/server';
import { readFailurePhase, readRuntimeFailureFacts } from '@daoyuan/monitoring/failure-phase';
import {
  createWikiProviderCacheHeaders,
} from '#wiki/provider/cache-headers';

import {
  probeWikiCommunityReadiness,
  projectWikiReadinessFailure,
} from '@/modules/community-monitoring/server';
import { logWikiServerFailure } from '@/platform/observability/server-failure';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = createProductionReadinessHandler({
  cdnHeaders: createWikiProviderCacheHeaders('no-store'),
  component: 'community',
  zone: 'wiki',
  probe: probeWikiCommunityReadiness,
  onProbeFailure(error) {
    logWikiServerFailure({
      event: 'wiki_readiness_failure',
      component: 'community',
      ...projectWikiReadinessFailure(error),
      ...readRuntimeFailureFacts(error),
      ...readFailurePhase(error),
    }, error);
  },
});
