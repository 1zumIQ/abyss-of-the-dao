'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { parseAsString, parseAsStringLiteral, useQueryStates } from 'nuqs';
import { useSWRConfig } from 'swr';
import { Plus } from 'lucide-react';
import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { MobileShellDock, MobileShellDockAction } from '@daoyuan/ui/mobile-shell';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@daoyuan/ui/dialog';
import { deleteNotificationCommandCodec, type AdminNotification } from '@daoyuan/notifications/contracts';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { AdministrationTabs, useAdministrationNumberFormat } from './administration-list';
import { AnnouncementList } from './announcement-list';
import { NotificationAdministrationClientError } from './client';
import { useNotificationAdministration } from './host';
import { accessFailureError, accessFailureOf, NOTIFICATION_LIST_PARAMETERS, type AccessFailure, type NotificationListTabs } from './list-state';
import { MessageList } from './message-list';
import { SenderList } from './sender-list';
import { messages } from './messages';
import './notification-management.css';

const NotificationForm = dynamic(
  () => import('./notification-form').then((module) => module.NotificationForm),
  { loading: NotificationEditorLoading },
);

function NotificationEditorLoading() {
  const copy = useTranslations(messages);
  const { host: { Loading } } = useNotificationAdministration();
  return <Loading title={copy('title')} description={copy('opening')} shape="record" />;
}

const NOTIFICATION_TABS = ['announcements', 'personal', 'senders'] as const;
type NotificationTab = (typeof NOTIFICATION_TABS)[number];

/**
 * The URL keeps the open list and its search and filters; every other list's filters drop on
 * switching. It also names the open editor (`new` or the edited notification's ID), so the crumb
 * back to the list closes it.
 */
const listParsers = {
  tab: parseAsStringLiteral(NOTIFICATION_TABS).withDefault('announcements'),
  editor: parseAsString,
  ...Object.fromEntries(NOTIFICATION_LIST_PARAMETERS.map((name) => [name, parseAsString])) as Record<(typeof NOTIFICATION_LIST_PARAMETERS)[number], typeof parseAsString>,
};
const clearedFilters = Object.fromEntries(NOTIFICATION_LIST_PARAMETERS.map((name) => [name, null]));

/**
 * A refusal in the frame, in place of the lists: the delivery's sign-in or not-allowed state. Its
 * retry reloads the page; signing in as someone else remounts management.
 */
function NotificationAccessState({ failure }: Readonly<{ failure: AccessFailure }>) {
  const copy = useTranslations(messages);
  const { host: { DataFailure, Frame } } = useNotificationAdministration();
  // One failure per refusal, so re-renders keep the reference its details show.
  const error = useMemo(() => accessFailureError(failure), [failure]);
  return <Frame title={copy('title')} lead={copy('lead')}>
    <DataFailure failure={error} />
  </Frame>;
}

/** Server-confirmed access failures render without loading or offering management. */
export function NotificationAdministrationPage({ accessFailure: failure }: Readonly<{ accessFailure?: AccessFailure }>) {
  const { host } = useNotificationAdministration();
  const sessionKey = host.useSessionKey();
  return failure ? <NotificationAccessState failure={failure} /> : <NotificationManagement key={sessionKey ?? 'anonymous'} />;
}

function NotificationManagement() {
  const copy = useTranslations(messages);
  const number = useAdministrationNumberFormat();
  const { client, host: { Frame, FailureDetails } } = useNotificationAdministration();
  const { deleteNotification, loadNotification, failureDetails: notificationFailureDetails } = client;
  const { mutate } = useSWRConfig();
  const [{ tab, editor: editorParam, ...values }, setList] = useQueryStates(listParsers, { history: 'replace', shallow: true });
  const [editorState, setEditorState] = useState<AdminNotification | 'new' | null>(null);
  const editorKey = editorState === null ? null : editorState === 'new' ? 'new' : editorState.id;
  const editor = editorKey !== null && editorKey === editorParam ? editorState : null;
  const [notice, setNotice] = useState<'saved' | 'deleted' | null>(null);
  const [opening, setOpening] = useState(false);
  const [openingError, setOpeningError] = useState<unknown>(null);
  const [deleting, setDeleting] = useState<AdminNotification | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<unknown>(null);
  const [listAccessFailure, setListAccessFailure] = useState<AccessFailure | null>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const denied = listAccessFailure ?? accessFailureOf(openingError) ?? accessFailureOf(deleteError);

  // An editor the URL names but this page did not open (a reload, signing in again) closes.
  useEffect(() => {
    if (editorParam !== null && editorKey !== editorParam) void setList({ editor: null });
  }, [editorKey, editorParam, setList]);

  function openEditor(next: AdminNotification | 'new') {
    setEditorState(next);
    void setList({ editor: next === 'new' ? 'new' : next.id });
  }

  /** Every loaded list page refetches, so the counts in the tabs stay in step. */
  const refreshLists = useCallback(
    () => mutate((key) => Array.isArray(key) && key[0] === 'notification-administration'),
    [mutate],
  );

  function returnToList() {
    requestAnimationFrame(() => tabsRef.current?.querySelector<HTMLElement>('[aria-current="page"]')?.focus());
  }

  function closeEditor() {
    setEditorState(null);
    void setList({ editor: null });
    returnToList();
  }

  function open(id: string, action: 'edit' | 'delete') {
    return runPromise(Effect.gen(function* () {
      if (opening) return;
      setOpening(true);
      setOpeningError(null);
      setNotice(null);
      yield* Effect.gen(function* () {
        const notification = yield* awaitPort(loadNotification(id));
        if (action === 'edit') openEditor(notification);
        else { setDeleting(notification); setDeleteError(null); }
      }).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync(() => { setOpeningError(error); })),
        Effect.ensuring(Effect.sync(() => { setOpening(false); })),
      );
    }));
  }

  function remove() {
    return runPromise(Effect.gen(function* () {
      if (!deleting || deleteBusy) return;
      setDeleteBusy(true);
      setDeleteError(null);
      yield* Effect.gen(function* () {
        yield* awaitPort(deleteNotification(deleting.id, deleteNotificationCommandCodec.encode({ expectedContentRevision: deleting.contentRevision })));
        setDeleting(null);
        setNotice('deleted');
        void refreshLists();
        returnToList();
      }).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync(() => { setDeleteError(error); })),
        Effect.ensuring(Effect.sync(() => { setDeleteBusy(false); })),
      );
    }));
  }

  const renderTabs = (counts: NotificationListTabs) => <div ref={tabsRef}>
    <AdministrationTabs<NotificationTab>
      label={copy('tabs')}
      value={tab}
      tabs={[
        { value: 'announcements', label: copy('tabAnnouncements'), count: number(counts.announcements ?? 0) },
        { value: 'personal', label: copy('tabPersonal'), count: number(counts.personal ?? 0) },
        {
          value: 'senders',
          label: copy('tabSenders'),
          count: counts.pausedSenders ? copy('pausedCount', { count: number(counts.pausedSenders) }) : number(counts.senders ?? 0),
          attention: (counts.pausedSenders ?? 0) > 0,
        },
      ]}
      onChange={(next) => { setNotice(null); setOpeningError(null); void setList({ ...clearedFilters, tab: next === 'announcements' ? null : next }); }}
    />
  </div>;

  if (denied) return <NotificationAccessState failure={denied} />;

  const conflict = deleteError instanceof NotificationAdministrationClientError && deleteError.code === 'CONTENT_REVISION_CONFLICT';
  const deleteFailure = !(deleteError instanceof NotificationAdministrationClientError) ? 'deleteFailed'
    : conflict ? 'deleteConflict'
      : deleteError.outcomeUnknown ? 'deleteUnconfirmed' : 'deleteFailed';
  const deleteDetails = notificationFailureDetails(deleteError);
  const openingDetails = notificationFailureDetails(openingError);
  const url = { values, update: (change: Partial<Record<(typeof NOTIFICATION_LIST_PARAMETERS)[number], string | null>>) => { void setList(change); } };
  const showSender = (senderKey: string) => { setNotice(null); void setList({ ...clearedFilters, tab: 'personal', sender: senderKey }); };
  const listProps = { url, onShowSender: showSender, busy: opening, onOpen: (id: string, action: 'edit' | 'delete') => { void open(id, action); }, renderTabs, onAccessFailure: setListAccessFailure };
  const newAudience = tab === 'personal' ? 'people' : 'global';
  const editorPersonal = editor === 'new' ? newAudience === 'people' : editor?.audience === 'personal';
  const openNewEditor = () => { setNotice(null); openEditor('new'); };
  return <Frame
    title={editor === null ? copy('title') : editor === 'new' ? copy(newAudience === 'people' ? 'newMessage' : 'newAnnouncement') : copy('editHeading')}
    lead={editor === null ? copy('lead') : copy(editorPersonal ? 'personalSummary' : 'globalSummary')}
    parent={editor === null ? undefined : { label: copy('title'), search: tab === 'announcements' ? '' : `?tab=${tab}` }}
    actions={editor || tab === 'senders' ? undefined : tab === 'personal'
      ? <Button variant="outline" disabled={opening} onClick={openNewEditor}>{copy('newMessage')}</Button>
      : <Button disabled={opening} onClick={openNewEditor}><Plus aria-hidden="true" />{copy('newAnnouncement')}</Button>}
  >
    {editor || tab === 'senders' ? null : <MobileShellDock>
      <MobileShellDockAction disabled={opening} icon={<Plus aria-hidden="true" />} onClick={openNewEditor} variant="primary">
        {copy(tab === 'personal' ? 'newMessage' : 'newAnnouncement')}
      </MobileShellDockAction>
    </MobileShellDock>}
    {editor ? <NotificationForm
      key={editor === 'new' ? 'new' : editor.id}
      notification={editor === 'new' ? undefined : editor}
      initialAudience={newAudience}
      onAccessFailure={setListAccessFailure}
      onCancel={closeEditor}
      onSaved={() => { closeEditor(); setNotice('saved'); void refreshLists(); }}
    /> : <div className="c-notification-admin-page">
      {notice ? <p className="c-workshop-notice" data-tone="success" role="status">{notice === 'saved' ? copy('saved') : copy('deleted')}</p> : null}
      {openingError ? <p className="c-workshop-notice" data-tone="error" role="alert">{openingError instanceof NotificationAdministrationClientError && openingError.code === 'NOT_FOUND' ? copy('notFound') : copy('unavailable')}</p> : null}
      {openingError && openingDetails ? <FailureDetails {...openingDetails} /> : null}
      {opening ? <p className="c-feedback-text" role="status">{copy('opening')}</p> : null}
      {tab === 'personal' ? <MessageList {...listProps} /> : tab === 'senders' ? <SenderList {...listProps} /> : <AnnouncementList {...listProps} />}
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
  </Frame>;
}
