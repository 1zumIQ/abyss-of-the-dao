'use client';

import { CopyDiagnosticsButton } from '@daoyuan/ui/diagnostics';

import { formatWorkshopFailureDetails, type WorkshopFailureDetailsData } from '@/platform/observability/support';

export function WorkshopCopyErrorButton({ failure }: Readonly<{
  failure: WorkshopFailureDetailsData | readonly WorkshopFailureDetailsData[];
}>) {
  const failures = 'length' in failure ? failure : [failure];
  return <CopyDiagnosticsButton report={failures.map(formatWorkshopFailureDetails).filter(Boolean).join('\n\n')} />;
}
