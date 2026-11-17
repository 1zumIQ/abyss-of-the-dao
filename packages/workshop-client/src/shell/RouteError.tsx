'use client';
import { RouteErrorScreen } from '@daoyuan/ui/route-error';

import type { WorkshopFailureSubsystem } from '@daoyuan/workshop-observability/failure/contract';
import { useWorkshopRouteFailureReporting } from '@daoyuan/workshop-observability/route-failure-reporting';

export interface RouteErrorProps {
  title: string;
  description: string;
  actionLabel: string;
  retry: () => void;
  error: Error;
  subsystem: WorkshopFailureSubsystem;
  operation: string;
  reportingAvailable: boolean;
}

export function RouteError({ subsystem, operation, reportingAvailable, ...screen }: Readonly<RouteErrorProps>) {
  return <RouteErrorScreen {...screen} reporting={useWorkshopRouteFailureReporting(subsystem, operation, reportingAvailable)} />;
}
