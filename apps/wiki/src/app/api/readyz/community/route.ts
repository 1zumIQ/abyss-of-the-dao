import { createRepeatedFailures } from '@daoyuan/monitoring/repeated-failures';
import { createProductionReadinessHandler } from '@daoyuan/monitoring/server';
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

const recordOnce = createRepeatedFailures<string>();

export const GET = createProductionReadinessHandler({
  environment: () => process.env,
  cdnHeaders: createWikiProviderCacheHeaders('no-store'),
  component: 'community',
  zone: 'wiki',
  probe: probeWikiCommunityReadiness,
  onConfigurationInvalid(reason) {
    recordOnce(reason, (suppressedRecords) => logWikiServerFailure({
      event: 'wiki_readiness_misconfigured', component: 'community', reason, suppressedRecords,
    }, undefined, 'warning'));
  },
  onProbeFailure(error) {
    logWikiServerFailure({
      event: 'wiki_readiness_failure',
      component: 'community',
      ...projectWikiReadinessFailure(error),
    }, error);
  },
});
