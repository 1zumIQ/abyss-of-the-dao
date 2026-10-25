'use client';

import { useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import useSWR from 'swr';
import { Bell, ChevronLeft, ChevronRight, CircleAlert, Globe, Pencil, Plus, RefreshCw, ShieldCheck, Trash2, UserRound } from 'lucide-react';
import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@daoyuan/ui/dialog';
import { deleteNotificationCommandCodec, type AdminNotification } from '@daoyuan/notifications/contracts';
import { AdministrationPage, AdministrationReturnActions } from '@daoyuan/workshop-governance/administration/ui/admin-page';
import { StatePanel } from '@daoyuan/ui/state-panel';
import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';
import { LoginAction } from '@daoyuan/workshop-client/shell/LoginAction';
import { useWorkshopBrowserAuth } from '@daoyuan/workshop-client/shell/useWorkshopBrowserAuth';
import { messages } from './messages';
import { deleteNotification, loadNotification, loadNotifications, NotificationAdministrationClientError, notificationFailureDetails } from './client';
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
      {failure === 'loginRequired' ? <LoginAction returnTo="/workshop/admin/notifications" variant="outline" /> : null}
      <AdministrationReturnActions />
    </div>}
    details={<FailureDetails code={failure === 'loginRequired' ? 'UNAUTHENTICATED' : 'FORBIDDEN'} />}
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
    details={(() => {
      const details = notificationFailureDetails(state.error, 'list_notifications');
      return details ? <FailureDetails {...details} /> : undefined;
    })()}
  />;

  const conflict = deleteError instanceof NotificationAdministrationClientError && deleteError.code === 'CONTENT_REVISION_CONFLICT';
  const deleteFailure = !(deleteError instanceof NotificationAdministrationClientError) ? 'deleteFailed'
    : conflict ? 'deleteConflict'
      : deleteError.partial ? 'deletePartial'
        : deleteError.outcomeUnknown ? 'deleteUnconfirmed' : 'deleteFailed';
  const deleteDetails = notificationFailureDetails(deleteError, 'delete_notification');
  // The notice names the open failure first, then a failed list refresh over loaded data.
  const noticeDetails = notificationFailureDetails(openingError, 'read_notification')
    ?? notificationFailureDetails(state.error, 'list_notifications');
  return <AdministrationPage title={copy('title')} lead={copy('lead')} section="notifications">
    {editor ? <NotificationForm
      key={editor === 'new' ? 'new' : editor.id}
      notification={editor === 'new' ? undefined : editor}
      onAccessFailure={setMutationAccessFailure}
      onCancel={closeEditor}
      onSaved={() => { closeEditor(); setNotice('saved'); if (page !== 0 && editor === 'new') setPage(0); else void state.mutate(); }}
    /> : <div className="l-stack">
      <div className="c-section-head">
        <div className="c-section-head__title">
          <div className="c-section-head__heading"><h2 ref={listHeading} tabIndex={-1}>{copy('published')}</h2></div>
          <p className="c-section-head__description">{copy('listHint')}</p>
        </div>
        <div className="c-section-head__actions">
          <Button variant="outline" disabled={state.isValidating} onClick={() => { setOpeningError(null); void state.mutate(); }}><RefreshCw aria-hidden="true" />{copy('refresh')}</Button>
          <Button disabled={opening} onClick={() => { setNotice(null); setEditor('new'); }}><Plus aria-hidden="true" />{copy('new')}</Button>
        </div>
      </div>
      {notice ? <p className="c-workshop-notice" data-tone="success" role="status">{notice === 'saved' ? copy('saved') : copy('deleted')}</p> : null}
      {openingError || state.error ? <p className="c-workshop-notice" data-tone="error" role="alert">{openingError instanceof NotificationAdministrationClientError && openingError.code === 'NOT_FOUND' ? copy('notFound') : state.error ? copy('refreshHint') : copy('unavailable')}</p> : null}
      {(openingError || state.error) && noticeDetails ? <FailureDetails {...noticeDetails} /> : null}
      {opening ? <p className="c-feedback-text" role="status">{copy('opening')}</p> : null}
      {state.data.items.length === 0 ? <div className="c-empty">
        <Bell aria-hidden="true" className="c-empty__icon" /><h3 className="c-empty__title">{copy('emptyTitle')}</h3><p className="c-empty__description">{copy('emptyHint')}</p>
      </div> : <ul className="c-rowlist" aria-label={copy('currentPage')}>
        {state.data.items.map((notification) => <li key={notification.id} className="c-rowlist__row">
          <span className="c-notification-management__avatar" aria-hidden="true">{notification.audience === 'global' ? <Globe /> : <UserRound />}</span>
          <div className="c-rowlist__main">
            <span className="c-rowlist__meta">{copy(notification.audience === 'global' ? 'globalLabel' : 'personalLabel')}</span>
            <h3 className="c-rowlist__name">{notification.title}</h3>
          </div>
          <div className="c-rowlist__actions">
            <Button variant="outline" disabled={opening} onClick={() => { void open(notification.id, 'edit'); }} aria-label={`${copy('edit')}: ${notification.title}`}><Pencil aria-hidden="true" />{copy('edit')}</Button>
            <Button variant="destructive" disabled={opening} onClick={() => { void open(notification.id, 'delete'); }} aria-label={`${copy('delete')}: ${notification.title}`}><Trash2 aria-hidden="true" />{copy('delete')}</Button>
          </div>
        </li>)}
      </ul>}
      <nav className="c-list-pagination c-list-pagination--outline" aria-label={copy('published')}>
        <span className="c-list-pagination__caption">{copy('page', { number: page + 1 })}</span>
        <div className="c-list-pagination__actions">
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
        {deleteError ? <p className="c-feedback-text" data-tone="error" role="alert">{copy(deleteFailure)}</p> : null}
        {deleteDetails ? <FailureDetails {...deleteDetails} /> : null}
        <div className="c-notification-management__actions">
          <Button variant="outline" disabled={deleteBusy} onClick={() => { setDeleting(null); setDeleteError(null); }}>{copy('cancel')}</Button>
          <Button variant="destructive" disabled={deleteBusy || conflict} onClick={() => { void remove(); }}>{copy(deleteBusy ? 'deleting' : 'delete')}</Button>
        </div>
      </DialogContent>
    </Dialog>
  </AdministrationPage>;
}
