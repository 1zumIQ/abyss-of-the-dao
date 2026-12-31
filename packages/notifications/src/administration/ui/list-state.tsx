'use client';

import { useEffect, type ReactNode } from 'react';
import type { SWRResponse } from 'swr';
import { useTranslations } from '@daoyuan/i18n/react';
import type { AdminAnnouncementPage } from '@daoyuan/notifications/contracts';

import { NotificationAdministrationClientError } from './client';
import { useNotificationAdministration } from './host';
import { messages } from './messages';

export type AccessFailure = 'loginRequired' | 'denied';

export function accessFailureOf(error: unknown): AccessFailure | null {
  if (!(error instanceof NotificationAdministrationClientError)) return null;
  return error.code === 'UNAUTHENTICATED' ? 'loginRequired' : error.code === 'FORBIDDEN' ? 'denied' : null;
}

/** An access failure as the refused request's facts, for the delivery's state. */
export function accessFailureError(failure: AccessFailure): NotificationAdministrationClientError {
  return failure === 'loginRequired'
    ? new NotificationAdministrationClientError('UNAUTHENTICATED', undefined, null, 401)
    : new NotificationAdministrationClientError('FORBIDDEN', undefined, null, 403);
}

/** Row counts of every list, which each list response carries for the tab bar. */
export type NotificationListTabs = AdminAnnouncementPage['tabs'];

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
 * the list and the host's failure state replaces it with a retry; afterwards a failed refresh keeps
 * the rows readable under the host's note, with their actions paused. The head (tabs, search and
 * filters) stays usable, so the reader can step back from a filter whose list failed.
 */
export function ListState<Data>({ state, onAccessFailure, head, children }: Readonly<{
  state: SWRResponse<Data>;
  onAccessFailure(failure: AccessFailure): void;
  head: ReactNode;
  children: ReactNode;
}>) {
  const copy = useTranslations(messages);
  const { host: { DataFailure, Loading, StaleData } } = useNotificationAdministration();
  const failure = accessFailureOf(state.error);
  useEffect(() => { if (failure) onAccessFailure(failure); }, [failure, onAccessFailure]);
  // The client's reads fail only with its own errors, which carry the facts the delivery shows.
  const error = state.error instanceof NotificationAdministrationClientError ? state.error : undefined;
  const retry = () => { void state.mutate(); };

  if (state.data === undefined) {
    return error
      ? <DataFailure failure={error} onRetry={retry} />
      : <Loading title={copy('title')} description={copy('loading')} shape="list" />;
  }

  return <>
    {head}
    {/* The paused region keeps the page's 20px rhythm between its selection bar, table and pager. */}
    <StaleData failure={error ?? null} subject={copy('staleSubject')} onRetry={retry}>
      <div className="c-notification-admin-list">{children}</div>
    </StaleData>
  </>;
}
