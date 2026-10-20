'use client';

import { DiagnosticsDisclosure } from '@daoyuan/ui/diagnostics';

import { formatWorkshopFailureDetails, type WorkshopFailureDetailsData } from '@/platform/observability/support';

export function WorkshopFailureDetails(props: WorkshopFailureDetailsData) {
  return <DiagnosticsDisclosure report={formatWorkshopFailureDetails(props)} />;
}
