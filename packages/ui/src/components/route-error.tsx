'use client';

import { CircleAlert } from 'lucide-react';
import * as Effect from 'effect/Effect';
import { Suspense, useEffect, useMemo, useState, type ReactNode } from 'react';

import { portStep } from '@daoyuan/effect-kit/ports';
import { fork } from '@daoyuan/effect-kit/run';

import { useAppEntranceReadiness } from '@daoyuan/ui/app-entrance';
import { Button } from '@daoyuan/ui/button';
import { DiagnosticsDisclosure } from '@daoyuan/ui/diagnostics';
import type { DiagnosticsUploadOutcome } from '@daoyuan/ui/diagnostics-upload';
import { lazyWithFallback } from '@daoyuan/ui/lazy-with-fallback';
import { StatePanel } from '@daoyuan/ui/state-panel';

// The global error boundary loads with every document. Its retry and copy actions
// stay usable even when the optional upload control cannot load.
const DiagnosticsUploadSwitch = lazyWithFallback(
  () => import('@daoyuan/ui/diagnostics-upload'),
  (module) => module.DiagnosticsUploadSwitch,
  () => () => null,
);

/**
 * How an app reports the failure a route error screen shows. Each app
 * implements it once in its observability layer, keeps its reporter out of the
 * screen's initial render path and keeps one identity per failure context.
 */
export type RouteFailureReporting = Readonly<{
  /** Diagnostics shown until `report` resolves; empty or absent shows none. */
  initialDiagnostics?: string;
  /** Reports the error once and resolves its diagnostics; a rejection keeps the initial diagnostics. */
  report: (error: Error) => Promise<string>;
  /** Present only when this deployment can send diagnostics. */
  upload?: (error: Error) => Promise<DiagnosticsUploadOutcome>;
}>;

/** Reports a route boundary's error once and returns the diagnostics to show for it. */
export function useRouteFailureDiagnostics(error: Error, reporting: RouteFailureReporting): string {
  const [result, setResult] = useState<Readonly<{
    error: Error;
    reporting: RouteFailureReporting;
    diagnostics: string;
  }> | null>(null);
  // A route error replaces the page, so a pending site preloader must not hide its actions.
  useAppEntranceReadiness({ ready: false, failed: true });
  useEffect(() => {
    const reported = fork(portStep(() => reporting.report(error)).pipe(Effect.match({
      onSuccess: (diagnostics) => { setResult({ error, reporting, diagnostics }); },
      onFailure: (reportFailure) => {
        // Error UI must remain usable when observability is unavailable: the
        // screen keeps its initial diagnostics, and the console keeps the cause.
        console.warn('The route failure report did not complete.', reportFailure);
      },
    })));
    return () => { reported.interruptUnsafe(); };
  }, [error, reporting]);
  return result?.error === error && result.reporting === reporting
    ? result.diagnostics
    : reporting.initialDiagnostics ?? '';
}

export type RouteErrorScreenProps = Readonly<{
  title: ReactNode;
  description: ReactNode;
  actionLabel: ReactNode;
  retry(): void;
  error: Error;
  reporting: RouteFailureReporting;
}>;

/**
 * The full-page screen a route or root error boundary renders: the message, a
 * retry action and the failure's diagnostics, with the diagnostics upload
 * switch when the deployment can send them.
 */
export function RouteErrorScreen({
  title,
  description,
  actionLabel,
  retry,
  error,
  reporting,
}: RouteErrorScreenProps) {
  const diagnostics = useRouteFailureDiagnostics(error, reporting);
  const { upload: uploadFailure } = reporting;
  // The switch sends again whenever its callback changes, so keep one per failure.
  const upload = useMemo(() => uploadFailure && (() => uploadFailure(error)), [error, uploadFailure]);

  return (
    <div role="alert" aria-live="assertive" aria-atomic="true">
      <StatePanel
        icon={<CircleAlert strokeWidth={1.5} />}
        tone="error"
        title={title}
        description={description}
        action={<Button type="button" onClick={retry}>{actionLabel}</Button>}
        details={(
          <DiagnosticsDisclosure report={diagnostics}>
            {upload ? (
              <Suspense fallback={null}>
                <DiagnosticsUploadSwitch upload={upload} />
              </Suspense>
            ) : null}
          </DiagnosticsDisclosure>
        )}
      />
    </div>
  );
}
