'use client';

import { useState } from 'react';
import useSWR from 'swr';
import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import type { AdminNotification } from '@daoyuan/notifications/contracts';
import { AdministrationPage } from '@/modules/administration/ui/admin-page';
import { messages } from './messages';
import { loadNotification, loadNotifications, NotificationAdministrationClientError } from './client';
import { NotificationForm } from './notification-form';

export function NotificationAdministrationPage() {
  const copy = useTranslations(messages);
  const [page, setPage] = useState(0);
  const [editor, setEditor] = useState<AdminNotification | 'new' | null>(null);
  const [saved, setSaved] = useState(false);
  const [openingError, setOpeningError] = useState(false);
  const state = useSWR(['notification-administration', page], () => loadNotifications(page), { refreshInterval: 0, shouldRetryOnError: false });
  const accessError = state.error instanceof NotificationAdministrationClientError
    ? state.error.code === 'UNAUTHENTICATED' ? 'loginRequired'
      : state.error.code === 'FORBIDDEN' ? 'denied' : null
    : null;

  async function open(id: string) {
    setOpeningError(false);
    try { setEditor(await loadNotification(id)); }
    catch { setOpeningError(true); }
  }

  return <AdministrationPage title={copy('title')} lead={copy('lead')} section="notifications">
    {accessError ? <p role="alert">{copy(accessError)}</p> : editor ? <NotificationForm key={editor === 'new' ? 'new' : editor.id} notification={editor === 'new' ? undefined : editor} onCancel={() => setEditor(null)} onSaved={() => { setEditor(null); setSaved(true); void state.mutate(); }} /> : <div className="l-stack l-stack--lg">
      {saved ? <p role="status">{copy('saved')}</p> : null}
      {openingError || state.error ? <><p role="alert">{copy('unavailable')}</p><Button variant="outline" onClick={() => { void state.mutate(); }}>{copy('refresh')}</Button></> : null}
      <Button onClick={() => { setSaved(false); setEditor('new'); }}>{copy('new')}</Button>
      <h2>{copy('published')}</h2>
      {!state.data && !state.error ? <p role="status">{copy('loading')}</p> : null}
      {state.data?.items.length === 0 ? <p>{copy('empty')}</p> : null}
      <ul className="l-stack">{state.data?.items.map((notice) => <li key={notice.id} className="l-stack"><h3>{notice.title}</h3><p>{copy(notice.audience === 'global' ? 'globalLabel' : 'personalLabel')}</p><Button variant="outline" onClick={() => { void open(notice.id); }} aria-label={`${copy('edit')}: ${notice.title}`}>{copy('edit')}</Button></li>)}</ul>
      <div><Button variant="outline" disabled={page === 0} onClick={() => setPage((value) => value - 1)}>{copy('previous')}</Button><Button variant="outline" disabled={!state.data?.hasMore} onClick={() => setPage((value) => value + 1)}>{copy('next')}</Button></div>
    </div>}
  </AdministrationPage>;
}
