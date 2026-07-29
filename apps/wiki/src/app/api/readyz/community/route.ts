import { createProductionReadinessHandler } from '@daoyuan/monitoring/server';

import {
  probeWikiCommunityReadiness,
} from '@/modules/community-monitoring/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = createProductionReadinessHandler({
  cdn: 'cloudflare',
  component: 'community',
  zone: 'wiki',
  probe: probeWikiCommunityReadiness,
});
