import 'server-only';

import { createProductionReadinessHandler, type ProductionReadinessRouteOptions } from '@daoyuan/monitoring/server';
import { isWorkshopZoneEnabled } from '@daoyuan/schema/workshop-runtime-environment';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import { createWorkshopProviderCacheHeaders } from '#workshop/provider/cache-headers';
import { reportStandingFailure, WorkshopRouteConfigurationInvalid } from '@/platform/observability/standing-failure';

/** A Workshop readiness route: its probe's failure answers 503, and both that and a broken configuration are reported. */
export function createWorkshopReadinessRoute({ component, operation, probe }: Pick<ProductionReadinessRouteOptions, 'component' | 'probe'> & Readonly<{
  operation: string;
}>) {
  return createProductionReadinessHandler({
    environment: () => process.env,
    component,
    zone: 'workshop',
    cdnHeaders: createWorkshopProviderCacheHeaders('no-store'),
    isEnabled: isWorkshopZoneEnabled,
    probe,
    onProbeFailure: (error, request) => reportWorkshopFailure(error, {
      boundary: 'readiness',
      subsystem: 'monitoring',
      operation,
      httpStatus: 503,
    }, request),
    onConfigurationInvalid: (reason, request) => reportStandingFailure(new WorkshopRouteConfigurationInvalid({ reason }), {
      boundary: 'readiness',
      subsystem: 'monitoring',
      operation: 'authorize_readiness_request',
      subject: component,
    }, request),
  });
}
