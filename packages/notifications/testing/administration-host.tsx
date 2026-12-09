import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import type { ComponentProps, ReactNode } from 'react';
import { SWRConfig } from 'swr';

import { EffectRunnerProvider } from '@daoyuan/effect-kit/react';
import { liveRunner, type EffectRunner } from '@daoyuan/effect-kit/run';
import { formatFailureReport } from '@daoyuan/monitoring/failure-report';

import {
  NotificationAdministrationHostProvider,
  type NotificationAdministrationFailureDetails,
  type NotificationAdministrationHost,
} from '@daoyuan/notifications/administration/ui';

export const ADMINISTRATION_TEST_API_PATH = '/api/admin/notifications';
export const ADMINISTRATION_TEST_FAILURE_ID_HEADER = 'X-Test-Failure-Id';

/** The signed-in session the test host reports; tests switch it to simulate signing in again. */
export const administrationTestSession: { key: string | null } = { key: 'admin-first-session' };

export type ReportedAdministrationFailure = Readonly<{ error: Error; failureId?: string }>;
export const reportedAdministrationFailures: ReportedAdministrationFailure[] = [];

/** Diagnostics as the canonical copied report, so tests read the facts each failure carries. */
function TestFailureDetails(details: NotificationAdministrationFailureDetails) {
  const report = formatFailureReport({
    reference: details.failureId,
    operation: details.operation,
    stage: details.stage,
    code: details.code,
    outcome: details.outcome,
    httpStatus: details.httpStatus,
    serverFailureId: details.serverFailureId,
  });
  return <details><summary>Diagnostics</summary><p>{report}</p></details>;
}

function TestFrame({ title, lead, actions, children }: Readonly<{ title: string; lead: string; actions?: ReactNode; children: ReactNode }>) {
  return <main>
    <nav aria-label="Administration navigation" />
    <h1>{title}</h1>
    <p>{lead}</p>
    {actions}
    {children}
  </main>;
}

/** The delivery's loading layer, reduced to what it announces. */
function TestLoading({ title, description }: ComponentProps<NotificationAdministrationHost['Loading']>) {
  return <div role="status" aria-label={title}>{description}</div>;
}

/** A labelled region in place of the delivery's side drawer. */
function TestDrawer({ open, onOpenChange, eyebrow, title, closeLabel, footer, children }: ComponentProps<NotificationAdministrationHost['Drawer']>) {
  if (!open) return null;
  return <section role="dialog" aria-label={title}>
    {eyebrow ? <p>{eyebrow}</p> : null}
    <h2>{title}</h2>
    <button type="button" onClick={() => onOpenChange(false)}>{closeLabel}</button>
    {children}
    {footer}
  </section>;
}

/** The delivery's failure state, reduced to the facts it is handed and its actions. */
function TestDataFailure({ failure, onRetry }: ComponentProps<NotificationAdministrationHost['DataFailure']>) {
  return <section role="alert" aria-label="Data failure">
    <p>{formatFailureReport({ code: failure.code, stage: failure.stage, httpStatus: failure.status })}</p>
    {failure.code === 'UNAUTHENTICATED' ? <button type="button">Sign in</button> : null}
    <button type="button" onClick={onRetry}>{onRetry ? 'Try again' : 'Reload page'}</button>
  </section>;
}

/** The delivery's stale note over the content it keeps, with the content's actions paused. */
function TestStaleData({ failure, subject, onRetry, children }: ComponentProps<NotificationAdministrationHost['StaleData']>) {
  return <>
    {failure ? <p role="alert">{`Couldn’t refresh the ${subject}: ${failure.code ?? 'none'}`}<button type="button" onClick={onRetry}>Retry</button></p> : null}
    <fieldset disabled={failure !== null}>{children}</fieldset>
  </>;
}

function useTestSessionKey(): string | null {
  return administrationTestSession.key;
}

export const administrationTestHost: NotificationAdministrationHost = Object.freeze({
  apiPath: ADMINISTRATION_TEST_API_PATH,
  Frame: TestFrame,
  Loading: TestLoading,
  Drawer: TestDrawer,
  DataFailure: TestDataFailure,
  StaleData: TestStaleData,
  FailureDetails: TestFailureDetails,
  useSessionKey: useTestSessionKey,
  describeFailure: (facts, operation) => ({
    failureId: facts.failureId,
    code: facts.code,
    operation,
    stage: facts.stage,
    httpStatus: facts.status,
    outcome: facts.stage === 'not-sent' ? 'not_sent' : facts.outcomeUnknown ? 'unconfirmed' : 'rejected',
  }),
  readFailureId: (headers) => headers.get(ADMINISTRATION_TEST_FAILURE_ID_HEADER),
  reportFailure: (error, context) => {
    reportedAdministrationFailures.push({ error, ...context });
  },
});

/** Notification administration under the test host, with one data cache per session. */
/** `runner` carries the clock of the search delays; tests that type a search pass a test runner. */
export function AdministrationTestHost({ children, searchParams, runner = liveRunner }: Readonly<{ children: ReactNode; searchParams?: string; runner?: EffectRunner }>) {
  // Resetting nuqs's queue happens while the adapter renders, and announces aborted keys to the
  // mounted page, so an update still queued from a tab switch would update the page mid-render.
  return <NuqsTestingAdapter hasMemory resetUrlUpdateQueueOnMount={false} searchParams={searchParams}>
    <SWRConfig key={administrationTestSession.key ?? 'anonymous'} value={{ provider: () => new Map() }}>
      <EffectRunnerProvider runner={runner}>
        <NotificationAdministrationHostProvider host={administrationTestHost}>{children}</NotificationAdministrationHostProvider>
      </EffectRunnerProvider>
    </SWRConfig>
  </NuqsTestingAdapter>;
}
