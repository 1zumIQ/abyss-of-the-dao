import { createProductionReadinessHandler } from '@daoyuan/monitoring/server';
import { readFailurePhase, readRuntimeFailureFacts } from '@daoyuan/monitoring/failure-phase';
import {
  createWikiProviderCacheHeaders,
} from '#wiki/provider/cache-headers';

import {
  probeWikiCommunityReadiness,
  projectWikiReadinessFailure,
} from '@/platform/monitoring';
import { logWikiServerFailure } from '@daoyuan/wiki-observability/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = createProductionReadinessHandler({
  environment: () => process.env,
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
