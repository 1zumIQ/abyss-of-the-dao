'use client';
import { RouteErrorScreen } from '@daoyuan/ui/route-error';

import type { WorkshopFailureSubsystem } from '@daoyuan/workshop-observability/failure';
import { useWorkshopRouteFailureReporting } from '@daoyuan/workshop-observability/route-failure-reporting';

export interface RouteErrorProps {
  title: string;
  description: string;
  actionLabel: string;
  retry: () => void;
  error: Error;
  subsystem: WorkshopFailureSubsystem;
  operation: string;
}

export function RouteError({ subsystem, operation, ...screen }: Readonly<RouteErrorProps>) {
  return <RouteErrorScreen {...screen} reporting={useWorkshopRouteFailureReporting(subsystem, operation)} />;
}
