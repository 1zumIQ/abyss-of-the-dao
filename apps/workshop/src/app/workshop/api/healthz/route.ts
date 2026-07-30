import { createHealthzHandler } from '@daoyuan/monitoring/server';

import {
  WORKSHOP_CDN_PROVIDER,
} from '#workshop/provider/cache-headers';
import {
  isWorkshopMonitoringEnabled,
} from '@/modules/monitoring/server/enablement';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = createHealthzHandler({
  component: 'workshop-runtime',
  zone: 'workshop',
  cdn: WORKSHOP_CDN_PROVIDER,
  isEnabled: isWorkshopMonitoringEnabled,
});
