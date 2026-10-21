'use client';

import { DiagnosticsDisclosure } from '@daoyuan/ui/diagnostics';

import { formatWorkshopFailureDetails, type WorkshopFailureDetailsData } from '@/platform/observability/support';

export function FailureDetails(props: WorkshopFailureDetailsData) {
  return <DiagnosticsDisclosure report={formatWorkshopFailureDetails(props)} />;
}
