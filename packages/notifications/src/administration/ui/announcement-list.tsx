'use client';

import useSWR from 'swr';
import { Megaphone, Trash2 } from 'lucide-react';
import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { DropdownMenuItem } from '@daoyuan/ui/dropdown-menu';
import { ListRowMenu, ListRowMenuCopy } from '@daoyuan/ui/list-controls';
import { adminAnnouncementPollFilterSchema, type AdminAnnouncementPage, type AdminNotificationCursor } from '@daoyuan/notifications/contracts';

import {
  AdministrationCount,
  AdministrationDot,
  AdministrationFilter,
  AdministrationPager,
  AdministrationSearch,
  AdministrationTable,
  AdministrationToolbar,
  useAdministrationDateFormat,
  useAdministrationDayFormat,
  useAdministrationNumberFormat,
  useCursorPages,
} from './administration-list';
import { useNotificationAdministration } from './host';
import { ListState, type NotificationListProps } from './list-state';
import { messages } from './messages';

type Announcement = AdminAnnouncementPage['items'][number];

function PollState({ announcement, now }: Readonly<{ announcement: Announcement; now: number }>) {
  const copy = useTranslations(messages);
  const day = useAdministrationDayFormat();
  const { pollCount: count, closesAt } = announcement;
  if (count === 0 || closesAt === null) return <AdministrationDot tone="none">{copy('pollsNone')}</AdministrationDot>;
  const open = closesAt > now;
  const key = open ? count === 1 ? 'pollOpenOne' : 'pollOpenMany' : count === 1 ? 'pollEndedOne' : 'pollEndedMany';
  return <AdministrationDot tone={open ? 'gold' : 'none'}>{copy(key, { count, date: day(closesAt) })}</AdministrationDot>;
}

/** Site-wide notifications, newest publication first, with their poll state. */
export function AnnouncementList({ url, busy, onOpen, renderTabs, onAccessFailure }: NotificationListProps) {
  const copy = useTranslations(messages);
  const date = useAdministrationDateFormat();
  const number = useAdministrationNumberFormat();
  const { client } = useNotificationAdministration();
  const search = url.values.q ?? '';
  const polls = adminAnnouncementPollFilterSchema.catch('all').parse(url.values.polls ?? 'all');
  const pages = useCursorPages<AdminNotificationCursor>(JSON.stringify([search, polls]));
  const state = useSWR(
    ['notification-administration', 'announcements', search, polls, pages.cursor],
    () => client.loadAnnouncements({ search, polls, cursor: pages.cursor }),
    { refreshInterval: 0, shouldRetryOnError: false, revalidateOnFocus: false, keepPreviousData: true },
  );
  const filtered = search !== '' || polls !== 'all';
  const data = state.data;
  // A failed refresh pauses the rows, so a menu left open must not act on them.
  const paused = busy || state.error !== undefined;

  return <ListState
    state={state}
    onAccessFailure={onAccessFailure}
    head={data ? <>
      {renderTabs(data.tabs)}
      <AdministrationToolbar>
        <AdministrationSearch label={copy('searchAnnouncements')} placeholder={copy('searchTitles')} shortcutHint={false} value={search} onCommit={(value) => url.update({ q: value === '' ? null : value })} />
        <AdministrationFilter
          label={copy('pollsFilter')}
          value={polls}
          options={[
            { value: 'all', label: copy('pollsAll') },
            { value: 'open', label: copy('pollsOpen') },
            { value: 'ended', label: copy('pollsEnded') },
            { value: 'none', label: copy('pollsNone') },
          ]}
          onChange={(value) => url.update({ polls: value === 'all' ? null : value })}
        />
        <AdministrationCount>{copy(filtered ? 'shown' : data.total === 1 ? 'announcementTotalOne' : 'announcementTotal', { count: number(data.total) })}</AdministrationCount>
      </AdministrationToolbar>
    </> : null}
  >
    {data ? <>
      {data.items.length === 0 ? <div className="c-empty">
        <Megaphone aria-hidden="true" className="c-empty__icon" />
        <h3 className="c-empty__title">{copy(filtered ? 'emptyFiltered' : 'emptyAnnouncementsTitle')}</h3>
        {filtered ? null : <p className="c-empty__description">{copy('emptyAnnouncementsHint')}</p>}
      </div> : <AdministrationTable label={copy('tabAnnouncements')}>
        <thead>
          <tr>
            <th scope="col">{copy('announcementColumn')}</th>
            <th scope="col">{copy('pollsColumn')}</th>
            <th scope="col">{copy('readColumn')}</th>
            <th scope="col" aria-sort="descending">{copy('publishedColumn')}<span aria-hidden="true"> ↓</span></th>
            <th scope="col" data-cell="actions"><span className="sr-only">{copy('actionsColumn')}</span></th>
          </tr>
        </thead>
        <tbody>
          {data.items.map((announcement) => <tr key={announcement.id}>
            <td data-cell="primary">
              <div className="c-admin-ident__text">
                <span className="c-admin-ident__title">{announcement.title}</span>
                {announcement.sender || announcement.edited ? <span className="c-admin-ident__sub">
                  {announcement.sender
                    ? copy(announcement.edited ? 'bylineEdited' : 'byline', { name: announcement.sender.name })
                    : copy('edited')}
                </span> : null}
              </div>
            </td>
            <td><PollState announcement={announcement} now={data.now} /></td>
            <td><span aria-hidden="true">—</span><span className="sr-only">{copy('readNotCounted')}</span></td>
            <td>{date(announcement.publishedAt)}</td>
            <td data-cell="actions">
              <div className="c-notification-admin-table__actions">
                <Button size="sm" variant="outline" disabled={busy} aria-label={copy('editAnnouncement', { title: announcement.title })} onClick={() => onOpen(announcement.id, 'edit')}>
                  {copy('edit')}
                </Button>
                <ListRowMenu label={copy('moreFor', { title: announcement.title })} disabled={paused}>
                  <ListRowMenuCopy label={copy('copyId')} operation="copy_notification_id" value={announcement.id} />
                  <DropdownMenuItem data-tone="danger" onSelect={() => onOpen(announcement.id, 'delete')}><Trash2 aria-hidden="true" />{copy('delete')}</DropdownMenuItem>
                </ListRowMenu>
              </div>
            </td>
          </tr>)}
        </tbody>
      </AdministrationTable>}
      <AdministrationPager
        label={copy('tabAnnouncements')}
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
