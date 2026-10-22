'use client';

import { RouteErrorScreen, type RouteErrorScreenProps } from '@daoyuan/ui/route-error';

import { useWikiRouteFailureReporting } from '@/platform/observability/route-failure';

export function WikiRouteError({ operation, ...screen }: Omit<RouteErrorScreenProps, 'reporting'> & Readonly<{
  operation: string;
}>) {
  return <RouteErrorScreen {...screen} reporting={useWikiRouteFailureReporting(operation)} />;
}
