'use client';

import { useEffect, type ReactNode } from 'react';
import type { SWRResponse } from 'swr';
import { CircleAlert } from 'lucide-react';
import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { StatePanel } from '@daoyuan/ui/state-panel';

import { NotificationAdministrationClientError, type NotificationOperation } from './client';
import { useNotificationAdministration } from './host';
import { messages } from './messages';

export type AccessFailure = 'loginRequired' | 'denied';

export function accessFailureOf(error: unknown): AccessFailure | null {
  if (!(error instanceof NotificationAdministrationClientError)) return null;
  return error.code === 'UNAUTHENTICATED' ? 'loginRequired' : error.code === 'FORBIDDEN' ? 'denied' : null;
}

/** Row counts of every list, which each list response carries for the tab bar. */
export type NotificationListTabs = Readonly<Record<string, number>>;

/** The list state the URL keeps; null clears a parameter back to its default. */
export const NOTIFICATION_LIST_PARAMETERS = ['q', 'polls', 'sender', 'sent', 'read'] as const;
type NotificationListParameter = (typeof NOTIFICATION_LIST_PARAMETERS)[number];

type NotificationListUrl = Readonly<{
  values: Readonly<Record<NotificationListParameter, string | null>>;
  update(change: Partial<Record<NotificationListParameter, string | null>>): void;
}>;

/** What the page hands each list: its URL state, tab bar, the row opener and the access-failure escalation. */
export type NotificationListProps = Readonly<{
  url: NotificationListUrl;
  /** A row is being opened or acted on; the list holds its actions. */
  busy: boolean;
  onOpen(id: string, action: 'edit' | 'delete'): void;
  renderTabs(tabs: NotificationListTabs): ReactNode;
  onAccessFailure(failure: AccessFailure): void;
  /** Opens the personal list narrowed to one sender. */
  onShowSender?(senderKey: string): void;
}>;

/**
 * A list's loading and failure states. Before data arrives the host's loading layer stands in for
 * the list and a failure replaces it with a retry; afterwards a failed refresh is announced over
 * the rows it keeps.
 */
export function ListState<Data>({ state, operation, onAccessFailure, children }: Readonly<{
  state: SWRResponse<Data>;
  operation: NotificationOperation;
  onAccessFailure(failure: AccessFailure): void;
  children: ReactNode;
}>) {
  const copy = useTranslations(messages);
  const { client, host: { FailureDetails, Loading, ReturnActions } } = useNotificationAdministration();
  const failure = accessFailureOf(state.error);
  useEffect(() => { if (failure) onAccessFailure(failure); }, [failure, onAccessFailure]);
  const details = client.failureDetails(state.error, operation);

  if (state.data === undefined && !state.error) return <Loading title={copy('title')} description={copy('loading')} shape="list" />;

  if (state.data === undefined) return <StatePanel
    icon={<CircleAlert strokeWidth={1.5} />}
    tone="error"
    title={copy('title')}
    description={<span role="alert">{copy('unavailable')}</span>}
    action={<><Button onClick={() => { void state.mutate(); }}>{copy('refresh')}</Button><ReturnActions /></>}
    details={details ? <FailureDetails {...details} /> : undefined}
  />;

  return <>
    {state.error ? <p className="c-workshop-notice" data-tone="error" role="alert">{copy('refreshHint')}</p> : null}
    {state.error && details ? <FailureDetails {...details} /> : null}
    {children}
  </>;
}
