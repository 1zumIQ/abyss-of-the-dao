import { createHealthzHandler } from '@daoyuan/monitoring/server';

import { isWorkshopMonitoringEnabled } from '@/modules/monitoring/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = createHealthzHandler({
  component: 'workshop-runtime',
  zone: 'workshop',
  isEnabled: isWorkshopMonitoringEnabled,
});
