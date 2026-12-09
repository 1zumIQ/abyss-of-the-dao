'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { CopyDiagnosticsButton, DiagnosticsDisclosure } from '@daoyuan/ui/diagnostics';
import { FailureUploadSwitch } from '@daoyuan/ui/diagnostics-upload';
import { useSyncExternalStore, type ReactNode } from 'react';

import { formatWorkshopFailureDetails, type WorkshopFailureDetailsData } from '@daoyuan/workshop-observability/support';

import { messages } from './messages';

const firstShown = new Map<string, number>();
const FIRST_SHOWN_LIMIT = 64;

function firstShownAt(identity: string): number {
  let at = firstShown.get(identity);
  if (at === undefined) {
    at = Date.now();
    firstShown.set(identity, at);
    if (firstShown.size > FIRST_SHOWN_LIMIT) firstShown.delete(firstShown.keys().next().value!);
  }
  return at;
}

const subscribeNothing = () => () => {};

/**
 * When the browser first showed a failure that carries no time of its own,
 * keyed by its report without a time.
 */
function useFirstShown(identity: string, occurredAt: number | null | undefined): number | null {
  const shown = useSyncExternalStore(subscribeNothing, () => firstShownAt(identity), () => null);
  return occurredAt ?? shown;
}

/**
 * False on the server and while hydrating. A report's browser reference and
 * time come from this browser, so server markup carries no report and
 * hydration cannot disagree with it; the report appears right after.
 */
function useHydrated(): boolean {
  return useSyncExternalStore(subscribeNothing, () => true, () => false);
}

/**
 * The canonical copied report of a Workshop failure, collapsed under
 * "Diagnostics". When the failure can be sent and the deployment reports,
 * the disclosure also offers the per-failure upload switch.
 */
export function FailureDetails({ children, compact = false, line = false, ...failure }: WorkshopFailureDetailsData & Readonly<{
  children?: ReactNode;
  /** Only the copy action, for surfaces too small for the collapsed report. */
  compact?: boolean;
  /** One quiet line, "Diagnostics · copy for support ▸", as a failure drawn in a page's panel shows it. */
  line?: boolean;
}>) {
  const translateCopy = useTranslations(messages);
  const hydrated = useHydrated();
  const occurredAt = useFirstShown(formatWorkshopFailureDetails(failure), failure.occurredAt);
  const report = hydrated ? formatWorkshopFailureDetails({ ...failure, occurredAt }) : '';
  if (compact) return <CopyDiagnosticsButton report={report} />;
  const controls = <>
    <FailureUploadSwitch upload={failure.upload} />
    {children}
  </>;
  return line ? (
    <DiagnosticsDisclosure appearance="line" report={report} summary={translateCopy('failuredetails.line')}>
      {controls}
    </DiagnosticsDisclosure>
  ) : <DiagnosticsDisclosure report={report}>{controls}</DiagnosticsDisclosure>;
}
