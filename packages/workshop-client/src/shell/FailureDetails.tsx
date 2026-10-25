'use client';

import { CopyDiagnosticsButton, DiagnosticsDisclosure } from '@daoyuan/ui/diagnostics';
import type { ReactNode } from 'react';

import { formatWorkshopFailureDetails, type WorkshopFailureDetailsData } from '@daoyuan/workshop-observability/support';

export function FailureDetails({ children, compact = false, ...failure }: WorkshopFailureDetailsData & Readonly<{
  children?: ReactNode;
  /** Only the copy action, for surfaces too small for the collapsed report. */
  compact?: boolean;
}>) {
  const report = formatWorkshopFailureDetails(failure);
  return compact
    ? <CopyDiagnosticsButton report={report} />
    : <DiagnosticsDisclosure report={report}>{children}</DiagnosticsDisclosure>;
}
