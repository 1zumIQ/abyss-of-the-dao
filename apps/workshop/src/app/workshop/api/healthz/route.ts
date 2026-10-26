import { createHealthzHandler } from '@daoyuan/monitoring/server';

import {
  createWorkshopProviderCacheHeaders,
} from '#workshop/provider/cache-headers';
import {
  isWorkshopMonitoringEnabled,
} from '@/platform/monitoring/enablement';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = createHealthzHandler({
  environment: () => process.env,
  component: 'workshop-runtime',
  zone: 'workshop',
  cdnHeaders: createWorkshopProviderCacheHeaders('no-store'),
  isEnabled: isWorkshopMonitoringEnabled,
});
