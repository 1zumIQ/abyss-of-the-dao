'use client';
import { isWikiBrowserReportingAvailable } from '@/platform/observability/browser-reporting';

import { RouteErrorScreen, type RouteErrorScreenProps } from '@daoyuan/ui/route-error';

import { useWikiRouteFailureReporting } from '@daoyuan/wiki-observability/client/route-failure';

export function WikiRouteError({ operation, ...screen }: Omit<RouteErrorScreenProps, 'reporting'> & Readonly<{
  operation: string;
}>) {
  return <RouteErrorScreen {...screen} reporting={useWikiRouteFailureReporting(operation, isWikiBrowserReportingAvailable())} />;
}
