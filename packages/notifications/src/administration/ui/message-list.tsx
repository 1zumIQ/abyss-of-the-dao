'use client';

import { useState } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import { ChevronDown, Copy, Inbox, PanelRightOpen, Pencil, Undo2 } from 'lucide-react';
import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { writeClipboardText } from '@daoyuan/ui/clipboard';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@daoyuan/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@daoyuan/ui/dropdown-menu';
import {
  adminMessageReadFilterSchema,
  adminMessageSentFilterSchema,
  notificationSenderKeySchema,
  type AdminMessageFilter,
  type AdminMessageList,
  type AdminNotificationCursor,
  type NotificationSender,
  type RetractNotificationsCommand,
} from '@daoyuan/notifications/contracts';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import {
  AdministrationCount,
  AdministrationDot,
  AdministrationFilter,
  AdministrationPager,
  AdministrationRowMenu,
  AdministrationSearch,
  AdministrationTable,
  AdministrationToolbar,
  AdministrationPersonCover,
  useAdministrationDateFormat,
  useAdministrationNumberFormat,
  useCursorPages,
} from './administration-list';
import { NotificationAdministrationClientError } from './client';
import { useNotificationAdministration } from './host';
import { accessFailureOf, ListState, type NotificationListProps } from './list-state';
import { messages } from './messages';

type Message = AdminMessageList['items'][number];
type Retraction = Readonly<{ target: RetractNotificationsCommand['target']; count: number }>;
/** A page of messages with the scope and filter it was read for, so its rows and total name what they count. */
type LoadedMessages = Readonly<{ scope: string; filter: AdminMessageFilter; list: AdminMessageList }>;

/** The list opens on the last seven days; older messages are one filter away. */
const DEFAULT_SENT = '7d';

/** A retraction repeats until nothing it selects remains, within a bound against a runaway loop. */
const RETRACT_ROUNDS = 100;

/** A filter chip whose menu picks one value; it takes the gold tone while it narrows the list. */
function ChipFilter<Value extends string>({ label, value, options, onChange }: Readonly<{
  label: string;
  value: Value;
  options: readonly Readonly<{ value: Value; label: string }>[];
  onChange(value: Value): void;
}>) {
  const current = options.find((option) => option.value === value) ?? options[0];
  return <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <button className="c-admin-chip" data-active={value !== options[0]?.value} type="button">
        {label}: <span>{current?.label}</span><ChevronDown aria-hidden="true" />
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="start" collisionPadding={12}>
      <DropdownMenuRadioGroup value={value} onValueChange={(next) => onChange(next as Value)}>
        {options.map((option) => <DropdownMenuRadioItem key={option.value} value={option.value}>{option.label}</DropdownMenuRadioItem>)}
      </DropdownMenuRadioGroup>
    </DropdownMenuContent>
  </DropdownMenu>;
}

function SenderName({ sender }: Readonly<{ sender: NotificationSender | null }>) {
  const copy = useTranslations(messages);
  if (!sender) return <span className="c-notification-admin-ident__sub">{copy('unknownSender')}</span>;
  return <span className="c-admin-sender">
    <span className="c-admin-sender__name">{sender.name}</span>
    <span className="c-admin-sender__kind">{copy(`senderKind.${sender.kind}`)}</span>
  </span>;
}

/** An account's name, linked to its page where the host has one. */
function PersonName({ person, className }: Readonly<{ person: NonNullable<Message['recipient']>; className?: string }>) {
  const { host: { PersonLink } } = useNotificationAdministration();
  return PersonLink
    ? <PersonLink className={className} publisherId={person.publisherId}>{person.displayName}</PersonLink>
    : <span className={className}>{person.displayName}</span>;
}

/** The recipient in a row: avatar, name and @username. */
function Recipient({ message }: Readonly<{ message: Message }>) {
  const copy = useTranslations(messages);
  if (!message.recipient) return <span className="c-admin-ident__sub">{copy('unknownRecipient')}</span>;
  return <div className="c-admin-ident">
    <AdministrationPersonCover name={message.recipient.displayName} toneKey={message.recipient.publisherId} />
    <div className="c-admin-ident__text">
      <PersonName className="c-admin-ident__title" person={message.recipient} />
      <span className="c-admin-ident__sub">@{message.recipient.username}</span>
    </div>
  </div>;
}

function ReadState({ read }: Readonly<{ read: Message['read'] }>) {
  const copy = useTranslations(messages);
  if (read === null) return <span className="c-notification-admin-ident__sub">{copy('readUnknown')}</span>;
  return <AdministrationDot tone={read === 'unread' ? 'gold' : 'none'}>{copy(`readState.${read}`)}</AdministrationDot>;
}

/** The ID of one notification with a copy button; a failed copy leaves it selectable. */
function IdChip({ label, value }: Readonly<{ label: string; value: string }>) {
  const copy = useTranslations(messages);
  const [copied, setCopied] = useState<boolean | null>(null);
  return <span className="c-admin-id c-notification-admin-id" title={value}>
    <span className="c-admin-id__label">{label}</span>
    <span className="c-admin-id__value">{value}</span>
    <button
      aria-label={copy('copyLabel', { label })}
      className="c-admin-id__copy"
      type="button"
      onClick={() => { void runPromise(Effect.map(awaitPort(writeClipboardText(value, { operation: 'copy_notification_id' })), (result) => setCopied(result.ok))); }}
    ><Copy aria-hidden="true" /></button>
    {copied ? <span className="sr-only" role="status">{copy('copied')}</span> : null}
  </span>;
}

/** One message in the host's side drawer, so the filtered list keeps its place. */
function MessageDrawer({ message, onClose, onSender, onRetract }: Readonly<{
  message: Message | null;
  onClose(): void;
  onSender(sender: NotificationSender): void;
  onRetract(message: Message): void;
}>) {
  const copy = useTranslations(messages);
  const date = useAdministrationDateFormat();
  const { client, host: { Drawer } } = useNotificationAdministration();
  // The key carries the ID to the fetcher; reading it from `message` there would run while closed.
  const detail = useSWR(
    message ? ['notification-administration', 'detail', message.id] as const : null,
    ([, , id]) => client.loadNotification(id),
    { refreshInterval: 0, shouldRetryOnError: false, revalidateOnFocus: false },
  );
  return <Drawer
    open={message !== null}
    onOpenChange={(open) => { if (!open) onClose(); }}
    eyebrow={copy('personalNotification')}
    title={message?.title ?? ''}
    closeLabel={copy('close')}
    footer={message ? <>
      {message.sender ? <Button variant="outline" onClick={() => onSender(message.sender!)}>{copy('allFromSender')}</Button> : null}
      <Button variant="destructive" onClick={() => onRetract(message)}>{copy('retractAction')}</Button>
    </> : null}
  >
    {message ? <div className="c-notification-admin-message">
      <dl className="c-notification-admin-facts">
        <dt>{copy('recipientColumn')}</dt>
        <dd>{message.recipient ? <>
          <PersonName className="c-notification-admin-facts__name" person={message.recipient} />
          {' '}<span className="c-notification-admin-facts__faint">@{message.recipient.username}</span>
        </> : <span className="c-notification-admin-facts__faint">{copy('unknownRecipient')}</span>}</dd>
        <dt>{copy('senderColumn')}</dt>
        <dd>{message.sender ? <>
          {message.sender.name}{' '}<span className="c-notification-admin-facts__faint">· {copy(`senderKind.${message.sender.kind}`)}</span>
        </> : <span className="c-notification-admin-facts__faint">{copy('unknownSender')}</span>}</dd>
        <dt>{copy('sentColumn')}</dt><dd>{date(message.publishedAt)}</dd>
        <dt>{copy('readColumn')}</dt><dd><ReadState read={message.read} /></dd>
      </dl>
      {detail.data
        ? <p className="c-notification-admin-body">{detail.data.body}</p>
        : detail.error
          ? <p className="c-feedback-text" data-tone="error" role="alert">{copy(detail.error instanceof NotificationAdministrationClientError && detail.error.code === 'NOT_FOUND' ? 'notFound' : 'unavailable')}</p>
          : <p className="c-feedback-text" role="status">{copy('opening')}</p>}
      <IdChip label={copy('notificationId')} value={message.id} />
    </div> : null}
  </Drawer>;
}

/**
 * Notifications sent to one person, newest first: search by recipient or title, filter by
 * sender, age and read state, select rows or everything matching, and retract them.
 */
export function MessageList({ url, busy, onOpen, renderTabs, onAccessFailure }: NotificationListProps) {
  const copy = useTranslations(messages);
  const date = useAdministrationDateFormat();
  const number = useAdministrationNumberFormat();
  const { client, host: { FailureDetails } } = useNotificationAdministration();
  const { mutate } = useSWRConfig();
  const filter: AdminMessageFilter = {
    search: url.values.q ?? '',
    sender: notificationSenderKeySchema.nullable().catch(null).parse(url.values.sender),
    sent: adminMessageSentFilterSchema.catch(DEFAULT_SENT).parse(url.values.sent ?? DEFAULT_SENT),
    read: adminMessageReadFilterSchema.catch('any').parse(url.values.read ?? 'any'),
  };
  const queryKey = JSON.stringify(filter);
  const pages = useCursorPages<AdminNotificationCursor>(queryKey);
  const scope = `${queryKey}|${JSON.stringify(pages.cursor)}`;
  const state = useSWR(
    ['notification-administration', 'messages', queryKey, pages.cursor],
    () => runPromise(Effect.map(
      awaitPort(client.loadMessages({ ...filter, cursor: pages.cursor })),
      (list): LoadedMessages => ({ scope, filter, list }),
    )),
    { refreshInterval: 0, shouldRetryOnError: false, revalidateOnFocus: false, keepPreviousData: true },
  );
  const loaded = state.data;
  // While another filter or page loads, the previous rows and total stay on screen. Only rows read
  // for the scope now chosen may back a selection, so a filter-wide retraction always pairs the
  // filter with the total that filter produced.
  const verified = loaded?.scope === scope;
  const [selection, setSelection] = useState<Readonly<{ key: string; ids: ReadonlySet<string>; all: boolean }>>({ key: scope, ids: new Set(), all: false });
  const selected = verified && selection.key === scope ? selection : { key: scope, ids: new Set<string>(), all: false };
  const [drawer, setDrawer] = useState<Message | null>(null);
  const [retraction, setRetraction] = useState<Retraction | null>(null);
  const [retracting, setRetracting] = useState(false);
  const [retractError, setRetractError] = useState<unknown>(null);
  const [retracted, setRetracted] = useState<number | null>(null);
  const data = loaded?.list;
  const narrowed = filter.search !== '' || filter.sender !== null || filter.read !== 'any';
  const filtered = narrowed || filter.sent !== 'all';
  const pageIds = data?.items.map((item) => item.id) ?? [];
  const pageChecked = pageIds.length > 0 && pageIds.every((id) => selected.ids.has(id));
  const selectionCount = selected.all ? data?.total ?? 0 : selected.ids.size;

  function select(ids: ReadonlySet<string>, all = false) {
    setSelection({ key: scope, ids, all });
  }

  function askRetract(target: Retraction['target'], count: number) {
    setRetractError(null);
    setRetracted(null);
    setRetraction({ target, count });
  }

  function retract() {
    return runPromise(Effect.gen(function* () {
      if (!retraction || retracting) return;
      setRetracting(true);
      setRetractError(null);
      let total = 0;
      yield* Effect.gen(function* () {
        for (let round = 0; round < RETRACT_ROUNDS; round += 1) {
          const result = yield* awaitPort(client.retractNotifications({ target: retraction.target }));
          total += result.retracted;
          if (!result.remaining) break;
        }
        setRetraction(null);
        setDrawer(null);
        select(new Set());
        setRetracted(total);
        void mutate((key) => Array.isArray(key) && key[0] === 'notification-administration');
      }).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync(() => {
          const failure = accessFailureOf(error);
          if (failure) onAccessFailure(failure);
          else setRetractError(error);
          if (total > 0) void mutate((key) => Array.isArray(key) && key[0] === 'notification-administration');
        })),
        Effect.ensuring(Effect.sync(() => { setRetracting(false); })),
      );
    }));
  }

  const retractDetails = client.failureDetails(retractError, 'retract_notifications');
  const unconfirmed = retractError instanceof NotificationAdministrationClientError && retractError.outcomeUnknown;

  return <ListState
    state={state}
    onAccessFailure={onAccessFailure}
    head={data ? <>
      {renderTabs(data.tabs)}
      {retracted !== null ? <p className="c-workshop-notice" data-tone="success" role="status">{copy('retracted', { count: number(retracted) })}</p> : null}
      <AdministrationToolbar>
        <AdministrationSearch label={copy('searchPersonal')} placeholder={copy('searchPersonalPlaceholder')} value={filter.search} onCommit={(value) => url.update({ q: value === '' ? null : value })} />
        <ChipFilter
          label={copy('senderColumn')}
          value={filter.sender ?? ''}
          options={[{ value: '', label: copy('any') }, ...data.senders.map((sender) => ({ value: sender.key, label: sender.name }))]}
          onChange={(value) => url.update({ sender: value === '' ? null : value })}
        />
        <AdministrationFilter
          label={copy('sentColumn')}
          value={filter.sent}
          options={[
            { value: '24h', label: copy('sent24h') },
            { value: '7d', label: copy('sent7d') },
            { value: '30d', label: copy('sent30d') },
            { value: 'all', label: copy('pollsAll') },
          ]}
          onChange={(value) => url.update({ sent: value === DEFAULT_SENT ? null : value })}
        />
        <ChipFilter
          label={copy('readColumn')}
          value={filter.read}
          options={[
            { value: 'any', label: copy('any') },
            { value: 'unread', label: copy('readState.unread') },
            { value: 'read', label: copy('readState.read') },
            { value: 'dismissed', label: copy('readState.dismissed') },
          ]}
          onChange={(value) => url.update({ read: value === 'any' ? null : value })}
        />
        <AdministrationCount>{copy(
          narrowed ? 'shown' : filter.sent === 'all' ? 'personalTotal' : `sentWindow.${filter.sent}`,
          { count: number(data.total) },
        )}</AdministrationCount>
      </AdministrationToolbar>
    </> : null}
  >
    {data ? <>
      {selectionCount > 0 ? <div aria-label={copy('selection')} className="c-admin-bulkbar" role="region">
        <span className="c-admin-bulkbar__count">
          {selected.all ? copy('allSelected', { count: number(data.total) }) : copy('selected', { count: number(selectionCount) })}
        </span>
        {!selected.all && pageChecked && data.total > pageIds.length
          ? <button className="c-admin-bulkbar__link" type="button" onClick={() => select(selected.ids, true)}>{copy('selectAll', { count: number(data.total) })}</button>
          : null}
        <div className="c-admin-bulkbar__actions">
          <Button size="sm" variant="destructive" disabled={busy} onClick={() => askRetract(
            selected.all ? { type: 'filter', filter: loaded!.filter } : { type: 'ids', ids: [...selected.ids] },
            selectionCount,
          )}>{copy('retractAction')}</Button>
          <Button size="sm" variant="ghost" onClick={() => select(new Set())}>{copy('clear')}</Button>
        </div>
      </div> : null}
      {data.items.length === 0 ? <div className="c-empty">
        <Inbox aria-hidden="true" className="c-empty__icon" />
        <h3 className="c-empty__title">{copy(filtered ? 'emptyFiltered' : 'emptyPersonalTitle')}</h3>
        {filtered ? null : <p className="c-empty__description">{copy('emptyPersonalHint')}</p>}
      </div> : <AdministrationTable compact label={copy('tabPersonal')}>
        <thead>
          <tr>
            <th scope="col" data-cell="select">
              <input
                aria-label={copy('selectPage')}
                checked={pageChecked || selected.all}
                className="c-admin-check"
                disabled={!verified}
                type="checkbox"
                onChange={() => select(pageChecked || selected.all ? new Set() : new Set(pageIds))}
              />
            </th>
            <th scope="col">{copy('recipientColumn')}</th>
            <th scope="col">{copy('notificationColumn')}</th>
            <th scope="col">{copy('senderColumn')}</th>
            <th scope="col" aria-sort="descending">{copy('sentColumn')}<span aria-hidden="true"> ↓</span></th>
            <th scope="col">{copy('readColumn')}</th>
            <th scope="col" data-cell="actions"><span className="sr-only">{copy('actionsColumn')}</span></th>
          </tr>
        </thead>
        <tbody>
          {data.items.map((message) => {
            const checked = selected.all || selected.ids.has(message.id);
            const recipient = message.recipient?.displayName ?? copy('unknownRecipient');
            return <tr key={message.id} aria-selected={checked}>
              <td data-cell="select">
                <input
                  aria-label={copy('selectMessage', { title: message.title, recipient })}
                  checked={checked}
                  className="c-admin-check"
                  disabled={!verified}
                  type="checkbox"
                  onChange={() => {
                    const ids = new Set(selected.all ? pageIds : selected.ids);
                    if (ids.has(message.id)) ids.delete(message.id); else ids.add(message.id);
                    select(ids);
                  }}
                />
              </td>
              <td data-cell="ident"><Recipient message={message} /></td>
              <td data-cell="primary">
                <button className="c-notification-admin-open" type="button" onClick={() => setDrawer(message)}>{message.title}</button>
              </td>
              <td><SenderName sender={message.sender} /></td>
              <td>{date(message.publishedAt)}</td>
              <td><ReadState read={message.read} /></td>
              <td data-cell="actions">
                <div className="c-notification-admin-table__actions">
                  <AdministrationRowMenu label={copy('moreFor', { title: message.title })} disabled={busy}>
                    <DropdownMenuItem onSelect={() => setDrawer(message)}><PanelRightOpen aria-hidden="true" />{copy('openMessage')}</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => onOpen(message.id, 'edit')}><Pencil aria-hidden="true" />{copy('edit')}</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => { void writeClipboardText(message.id, { operation: 'copy_notification_id' }); }}><Copy aria-hidden="true" />{copy('copyId')}</DropdownMenuItem>
                    {message.batchId ? <DropdownMenuItem data-tone="danger" onSelect={() => askRetract({ type: 'batch', batchId: message.batchId! }, 0)}><Undo2 aria-hidden="true" />{copy('retractBatch')}</DropdownMenuItem> : null}
                    <DropdownMenuItem data-tone="danger" onSelect={() => askRetract({ type: 'ids', ids: [message.id] }, 1)}><Undo2 aria-hidden="true" />{copy('retractAction')}</DropdownMenuItem>
                  </AdministrationRowMenu>
                </div>
              </td>
            </tr>;
          })}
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
    <MessageDrawer
      message={drawer}
      onClose={() => setDrawer(null)}
      onSender={(sender) => { setDrawer(null); url.update({ sender: sender.key }); }}
      onRetract={(message) => askRetract({ type: 'ids', ids: [message.id] }, 1)}
    />
    <Dialog open={retraction !== null} onOpenChange={(open) => { if (!open && !retracting) setRetraction(null); }}>
      <DialogContent className="c-notification-management__dialog" showCloseButton={!retracting}>
        <DialogTitle>{retraction?.count ? copy('retractHeading', { count: number(retraction.count) }) : copy('retractBatchHeading')}</DialogTitle>
        <DialogDescription>{copy('retractDescription')}</DialogDescription>
        {retractError ? <p className="c-feedback-text" data-tone="error" role="alert">{copy(unconfirmed ? 'retractUnconfirmed' : 'retractFailed')}</p> : null}
        {retractDetails ? <FailureDetails {...retractDetails} /> : null}
        <div className="c-notification-management__actions">
          <Button variant="outline" disabled={retracting} onClick={() => setRetraction(null)}>{copy('cancel')}</Button>
          <Button variant="destructive" disabled={retracting} onClick={() => { void retract(); }}>{copy(retracting ? 'retracting' : 'retract')}</Button>
        </div>
      </DialogContent>
    </Dialog>
  </ListState>;
}
