'use client';

import { useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import useSWR from 'swr';
import { Bell, ChevronLeft, ChevronRight, CircleAlert, Globe, Pencil, Plus, RefreshCw, ShieldCheck, Trash2, UserRound } from 'lucide-react';
import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@daoyuan/ui/dialog';
import { deleteNotificationCommandCodec, type AdminNotification } from '@daoyuan/notifications/contracts';
import { AdministrationPage, AdministrationReturnActions } from '@/modules/administration/ui/admin-page';
import { StatePanel } from '@daoyuan/ui/state-panel';
import { WorkshopFailureDetails } from '@/modules/shell/ui/WorkshopFailureDetails';
import { WorkshopLoginAction } from '@/modules/shell/ui/WorkshopLoginAction';
import { useWorkshopBrowserAuth } from '@/modules/shell/ui/useWorkshopBrowserAuth';
import { messages } from './messages';
import { deleteNotification, loadNotification, loadNotifications, NotificationAdministrationClientError } from './client';
import './notification-management.css';

const NotificationForm = dynamic(
  () => import('./notification-form').then((module) => module.NotificationForm),
  { loading: NotificationEditorLoading },
);

function NotificationEditorLoading() {
  const copy = useTranslations(messages);
  return <p role="status">{copy('opening')}</p>;
}

type AccessFailure = 'loginRequired' | 'denied';

function accessFailure(error: unknown): AccessFailure | null {
  if (!(error instanceof NotificationAdministrationClientError)) return null;
  return error.code === 'UNAUTHENTICATED' ? 'loginRequired' : error.code === 'FORBIDDEN' ? 'denied' : null;
}

function NotificationAccessState({ failure }: Readonly<{ failure: AccessFailure }>) {
  const copy = useTranslations(messages);
  return <StatePanel
    icon={<ShieldCheck strokeWidth={1.5} />}
    eyebrow={copy('title')}
    title={copy('accessHeading')}
    description={<span role="alert">{copy(failure)}</span>}
    action={<div className="c-workshop-access-actions">
      {failure === 'loginRequired' ? <WorkshopLoginAction className="c-button c-button--outline" returnTo="/workshop/admin/notifications" /> : null}
      <AdministrationReturnActions />
    </div>}
    details={<WorkshopFailureDetails code={failure === 'loginRequired' ? 'UNAUTHENTICATED' : 'FORBIDDEN'} />}
  />;
}

export function NotificationAdministrationPage({ accessFailure: failure }: Readonly<{ accessFailure?: AccessFailure }>) {
  const { snapshot } = useWorkshopBrowserAuth();
  return failure ? <NotificationAccessState failure={failure} /> : <NotificationManagement key={snapshot.session?.sessionKey ?? 'anonymous'} />;
}

function NotificationManagement() {
  const copy = useTranslations(messages);
  const [page, setPage] = useState(0);
  const [editor, setEditor] = useState<AdminNotification | 'new' | null>(null);
  const [notice, setNotice] = useState<'saved' | 'deleted' | null>(null);
  const [opening, setOpening] = useState(false);
  const [openingError, setOpeningError] = useState<unknown>(null);
  const [deleting, setDeleting] = useState<AdminNotification | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<unknown>(null);
  const [mutationAccessFailure, setMutationAccessFailure] = useState<AccessFailure | null>(null);
  const listHeading = useRef<HTMLHeadingElement>(null);
  const state = useSWR(['notification-administration', page], () => loadNotifications(page), {
    refreshInterval: 0,
    shouldRetryOnError: false,
    revalidateOnFocus: false,
  });
  const denied = mutationAccessFailure ?? accessFailure(state.error) ?? accessFailure(openingError) ?? accessFailure(deleteError);

  function closeEditor() {
    setEditor(null);
    requestAnimationFrame(() => listHeading.current?.focus());
  }

  async function open(id: string, action: 'edit' | 'delete') {
    if (opening) return;
    setOpening(true);
    setOpeningError(null);
    setNotice(null);
    try {
      const notification = await loadNotification(id);
      if (action === 'edit') setEditor(notification);
      else { setDeleting(notification); setDeleteError(null); }
    } catch (error) { setOpeningError(error); }
    finally { setOpening(false); }
  }

  async function remove() {
    if (!deleting || deleteBusy) return;
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      await deleteNotification(deleting.id, deleteNotificationCommandCodec.encode({ expectedContentRevision: deleting.contentRevision }));
      setDeleting(null);
      setNotice('deleted');
      // Remove only the confirmed item immediately, then refresh this page.
      // The final item on a later page returns to the preceding page.
      const lastOnPage = state.data?.items.length === 1 && page > 0;
      await state.mutate((current) => current ? { ...current, items: current.items.filter((item) => item.id !== deleting.id) } : current, { revalidate: false });
      if (lastOnPage) setPage((value) => value - 1);
      else void state.mutate();
      requestAnimationFrame(() => listHeading.current?.focus());
    } catch (error) { setDeleteError(error); }
    finally { setDeleteBusy(false); }
  }

  if (denied) return <NotificationAccessState failure={denied} />;
  if (!state.data) return <StatePanel
    icon={state.error ? <CircleAlert strokeWidth={1.5} /> : undefined}
    title={copy('title')}
    description={state.error ? <span role="alert">{copy('unavailable')}</span> : <span role="status">{copy('loading')}</span>}
    action={state.error ? <><Button variant="outline" onClick={() => { void state.mutate(); }}>{copy('refresh')}</Button><AdministrationReturnActions /></> : undefined}
    details={state.error instanceof NotificationAdministrationClientError ? <WorkshopFailureDetails code={state.error.code} /> : undefined}
  />;

  const conflict = deleteError instanceof NotificationAdministrationClientError && deleteError.code === 'CONTENT_REVISION_CONFLICT';
  return <AdministrationPage title={copy('title')} lead={copy('lead')} section="notifications">
    {editor ? <NotificationForm
      key={editor === 'new' ? 'new' : editor.id}
      notification={editor === 'new' ? undefined : editor}
      onAccessFailure={setMutationAccessFailure}
      onCancel={closeEditor}
      onSaved={() => { closeEditor(); setNotice('saved'); if (page !== 0 && editor === 'new') setPage(0); else void state.mutate(); }}
    /> : <div className="c-notification-management">
      <div className="c-notification-management__toolbar">
        <div><h2 ref={listHeading} tabIndex={-1}>{copy('published')}</h2><p>{copy('listHint')}</p></div>
        <div className="c-notification-management__actions">
          <Button variant="outline" disabled={state.isValidating} onClick={() => { setOpeningError(null); void state.mutate(); }}><RefreshCw aria-hidden="true" />{copy('refresh')}</Button>
          <Button disabled={opening} onClick={() => { setNotice(null); setEditor('new'); }}><Plus aria-hidden="true" />{copy('new')}</Button>
        </div>
      </div>
      {notice ? <p className="c-notification-management__notice" role="status">{notice === 'saved' ? copy('saved') : copy('deleted')}</p> : null}
      {openingError || state.error ? <p className="c-notification-management__error" role="alert">{openingError instanceof NotificationAdministrationClientError && openingError.code === 'NOT_FOUND' ? copy('notFound') : state.error ? copy('refreshHint') : copy('unavailable')}</p> : null}
      {opening ? <p role="status">{copy('opening')}</p> : null}
      {state.data.items.length === 0 ? <div className="c-notification-management__empty">
        <Bell aria-hidden="true" /><h3>{copy('emptyTitle')}</h3><p>{copy('emptyHint')}</p>
      </div> : <ul className="c-notification-management__list" aria-label={copy('currentPage')}>
        {state.data.items.map((notification) => <li key={notification.id} className="c-notification-management__row">
          <span className="c-notification-management__avatar" aria-hidden="true">{notification.audience === 'global' ? <Globe /> : <UserRound />}</span>
          <div className="c-notification-management__content">
            <span className="c-notification-management__audience">{copy(notification.audience === 'global' ? 'globalLabel' : 'personalLabel')}</span>
            <h3>{notification.title}</h3>
          </div>
          <div className="c-notification-management__actions">
            <Button variant="outline" disabled={opening} onClick={() => { void open(notification.id, 'edit'); }} aria-label={`${copy('edit')}: ${notification.title}`}><Pencil aria-hidden="true" />{copy('edit')}</Button>
            <Button variant="ghost" className="c-notification-management__delete" disabled={opening} onClick={() => { void open(notification.id, 'delete'); }} aria-label={`${copy('delete')}: ${notification.title}`}><Trash2 aria-hidden="true" />{copy('delete')}</Button>
          </div>
        </li>)}
      </ul>}
      <nav className="c-notification-management__pagination" aria-label={copy('published')}>
        <span>{copy('page', { number: page + 1 })}</span>
        <div className="c-notification-management__actions">
          <Button variant="outline" disabled={page === 0 || opening} onClick={() => setPage((value) => value - 1)}><ChevronLeft aria-hidden="true" />{copy('previous')}</Button>
          <Button variant="outline" disabled={!state.data.hasMore || opening} onClick={() => setPage((value) => value + 1)}>{copy('next')}<ChevronRight aria-hidden="true" /></Button>
        </div>
      </nav>
    </div>}
    <Dialog open={deleting !== null} onOpenChange={(open) => { if (!open && !deleteBusy) { setDeleting(null); setDeleteError(null); } }}>
      <DialogContent className="c-notification-management__dialog" showCloseButton={!deleteBusy}>
        <DialogTitle>{copy('deleteHeading')}</DialogTitle>
        <DialogDescription>{copy('deleteDescription')}</DialogDescription>
        <p className="c-notification-management__target">{deleting?.title}</p>
        {deleteError ? <p role="alert">{copy(conflict ? 'deleteConflict' : 'deleteFailed')}</p> : null}
        <div className="c-notification-management__actions">
          <Button variant="outline" disabled={deleteBusy} onClick={() => { setDeleting(null); setDeleteError(null); }}>{copy('cancel')}</Button>
          <Button variant="destructive" disabled={deleteBusy || conflict} onClick={() => { void remove(); }}>{copy(deleteBusy ? 'deleting' : 'delete')}</Button>
        </div>
      </DialogContent>
    </Dialog>
  </AdministrationPage>;
}
