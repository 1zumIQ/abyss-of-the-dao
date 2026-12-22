import { createHealthzHandler } from '@daoyuan/monitoring/server';
import { isWorkshopZoneEnabled } from '@daoyuan/schema/workshop-runtime-environment';

import {
  createWorkshopProviderCacheHeaders,
} from '#workshop/provider/cache-headers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = createHealthzHandler({
  environment: () => process.env,
  component: 'workshop-runtime',
  zone: 'workshop',
  cdnHeaders: createWorkshopProviderCacheHeaders('no-store'),
  isEnabled: isWorkshopZoneEnabled,
});
