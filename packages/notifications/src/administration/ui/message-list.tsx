'use client';

import useSWR from 'swr';
import { Copy, Inbox, Pencil, Trash2 } from 'lucide-react';
import { useTranslations } from '@daoyuan/i18n/react';
import { writeClipboardText } from '@daoyuan/ui/clipboard';
import { DropdownMenuItem } from '@daoyuan/ui/dropdown-menu';
import type { AdminNotificationCursor } from '@daoyuan/notifications/contracts';

import {
  AdministrationCount,
  AdministrationPager,
  AdministrationRowMenu,
  AdministrationTable,
  AdministrationToolbar,
  useAdministrationDateFormat,
  useAdministrationNumberFormat,
  useCursorPages,
} from './administration-list';
import { useNotificationAdministration } from './host';
import { ListState, type NotificationListProps } from './list-state';
import { messages } from './messages';

/** Notifications sent to one person, newest first. */
export function MessageList({ busy, onOpen, renderTabs, onAccessFailure }: NotificationListProps) {
  const copy = useTranslations(messages);
  const date = useAdministrationDateFormat();
  const number = useAdministrationNumberFormat();
  const { client } = useNotificationAdministration();
  const pages = useCursorPages<AdminNotificationCursor>('');
  const state = useSWR(
    ['notification-administration', 'messages', pages.cursor],
    () => client.loadMessages({ cursor: pages.cursor }),
    { refreshInterval: 0, shouldRetryOnError: false, revalidateOnFocus: false, keepPreviousData: true },
  );
  const data = state.data;

  return <ListState state={state} operation="list_messages" onAccessFailure={onAccessFailure}>
    {data ? <>
      {renderTabs(data.tabs)}
      <AdministrationToolbar>
        <AdministrationCount>{copy('personalTotal', { count: number(data.total) })}</AdministrationCount>
      </AdministrationToolbar>
      {data.items.length === 0 ? <div className="c-empty">
        <Inbox aria-hidden="true" className="c-empty__icon" />
        <h3 className="c-empty__title">{copy('emptyPersonalTitle')}</h3>
        <p className="c-empty__description">{copy('emptyPersonalHint')}</p>
      </div> : <AdministrationTable label={copy('tabPersonal')}>
        <thead>
          <tr>
            <th scope="col">{copy('recipientColumn')}</th>
            <th scope="col">{copy('notificationColumn')}</th>
            <th scope="col" aria-sort="descending">{copy('sentColumn')}</th>
            <th scope="col"><span className="sr-only">{copy('actionsColumn')}</span></th>
          </tr>
        </thead>
        <tbody>
          {data.items.map((message) => <tr key={message.id}>
            <td><span className="c-notification-admin-ident__sub">{copy('unknownRecipient')}</span></td>
            <td data-cell="primary"><span className="c-notification-admin-ident__title">{message.title}</span></td>
            <td>{date(message.publishedAt)}</td>
            <td data-cell="actions">
              <div className="c-notification-admin-table__actions">
                <AdministrationRowMenu label={copy('moreFor', { title: message.title })} disabled={busy}>
                  <DropdownMenuItem onSelect={() => onOpen(message.id, 'edit')}><Pencil aria-hidden="true" />{copy('edit')}</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => { void writeClipboardText(message.id, { operation: 'copy_notification_id' }); }}><Copy aria-hidden="true" />{copy('copyId')}</DropdownMenuItem>
                  <DropdownMenuItem data-tone="danger" onSelect={() => onOpen(message.id, 'delete')}><Trash2 aria-hidden="true" />{copy('delete')}</DropdownMenuItem>
                </AdministrationRowMenu>
              </div>
            </td>
          </tr>)}
        </tbody>
      </AdministrationTable>}
      <AdministrationPager
        label={copy('tabPersonal')}
        pageIndex={pages.index}
        shown={data.items.length}
        total={data.total}
        hasNext={data.next !== null}
        disabled={busy || state.isValidating}
        onPrevious={pages.previous}
        onNext={() => { if (data.next) pages.next(data.next); }}
      />
    </> : null}
  </ListState>;
}
