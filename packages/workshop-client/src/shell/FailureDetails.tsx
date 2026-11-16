'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { CopyDiagnosticsButton, DiagnosticsDisclosure } from '@daoyuan/ui/diagnostics';
import type { ReactNode } from 'react';

import { formatWorkshopFailureDetails, type WorkshopFailureDetailsData } from '@daoyuan/workshop-observability/support';

import { messages } from './messages';

export function FailureDetails({ children, compact = false, line = false, ...failure }: WorkshopFailureDetailsData & Readonly<{
  children?: ReactNode;
  /** Only the copy action, for surfaces too small for the collapsed report. */
  compact?: boolean;
  /** One quiet line, "Diagnostics · copy for support ▸", as a failure drawn in a page's panel shows it. */
  line?: boolean;
}>) {
  const translateCopy = useTranslations(messages);
  const report = formatWorkshopFailureDetails(failure);
  if (compact) return <CopyDiagnosticsButton report={report} />;
  return line ? (
    <DiagnosticsDisclosure appearance="line" report={report} summary={translateCopy('failuredetails.line')}>
      {children}
    </DiagnosticsDisclosure>
  ) : <DiagnosticsDisclosure report={report}>{children}</DiagnosticsDisclosure>;
}
