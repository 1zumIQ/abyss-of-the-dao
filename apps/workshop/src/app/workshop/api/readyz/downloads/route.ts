import { createProductionReadinessHandler } from '@daoyuan/monitoring/server';

import {
  WORKSHOP_CDN_PROVIDER,
} from '#workshop/provider/cache-headers';
import {
  isWorkshopMonitoringEnabled,
} from '@/modules/monitoring/server/enablement';
import {
  probeWorkshopDownloadsReadiness,
} from '@/modules/monitoring/server/readiness';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = createProductionReadinessHandler({
  component: 'workshop-downloads',
  zone: 'workshop',
  cdn: WORKSHOP_CDN_PROVIDER,
  isEnabled: isWorkshopMonitoringEnabled,
  probe: probeWorkshopDownloadsReadiness,
});
