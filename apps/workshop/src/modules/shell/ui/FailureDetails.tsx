'use client';

import { DiagnosticsDisclosure } from '@daoyuan/ui/diagnostics';
import type { ReactNode } from 'react';

import { formatWorkshopFailureDetails, type WorkshopFailureDetailsData } from '@/platform/observability/support';

export function FailureDetails({ children, ...failure }: WorkshopFailureDetailsData & Readonly<{ children?: ReactNode }>) {
  return <DiagnosticsDisclosure report={formatWorkshopFailureDetails(failure)}>{children}</DiagnosticsDisclosure>;
}
