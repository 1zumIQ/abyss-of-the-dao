'use client';

import { useState } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import { Bot, Inbox, Undo2, UserRound, Workflow } from 'lucide-react';
import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@daoyuan/ui/dialog';
import { DropdownMenuItem } from '@daoyuan/ui/dropdown-menu';
import type { AdminSenderList } from '@daoyuan/notifications/contracts';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import {
  AdministrationDot,
  AdministrationRowMenu,
  AdministrationTable,
  useAdministrationDateFormat,
  useAdministrationNumberFormat,
} from './administration-list';
import { NotificationAdministrationClientError } from './client';
import { useNotificationAdministration } from './host';
import { accessFailureOf, ListState, type NotificationListProps } from './list-state';
import { messages } from './messages';

type SenderRow = AdminSenderList['items'][number];

const KIND_ICONS = { administrator: UserRound, agent: Bot, workflow: Workflow } as const;

function ReadShare({ read }: Readonly<{ read: SenderRow['read'] }>) {
  const copy = useTranslations(messages);
  if (read.tracked === 0) return <span className="c-notification-admin-ident__sub">{copy('readUnknown')}</span>;
  const share = Math.round((read.read / read.tracked) * 100);
  return <span className="c-notification-admin-rate">
    <span aria-hidden="true" className="c-notification-admin-rate__bar"><span className="c-notification-admin-rate__fill" style={{ width: `${share}%` }} /></span>
    {copy('readShare', { share })}
  </span>;
}

/**
 * Everything that sends personal notifications, with its weekly volume and read share. Pausing a
 * sender stops its new sends at once; what it already sent stays until retracted.
 */
export function SenderList({ busy, renderTabs, onAccessFailure, onShowSender }: NotificationListProps) {
  const copy = useTranslations(messages);
  const date = useAdministrationDateFormat();
  const number = useAdministrationNumberFormat();
  const { client, host: { FailureDetails } } = useNotificationAdministration();
  const { mutate } = useSWRConfig();
  const state = useSWR(['notification-administration', 'senders'], () => client.loadSenders(), {
    refreshInterval: 0, shouldRetryOnError: false, revalidateOnFocus: false, keepPreviousData: true,
  });
  const [toggling, setToggling] = useState<string | null>(null);
  const [toggleError, setToggleError] = useState<unknown>(null);
  const [retraction, setRetraction] = useState<SenderRow | null>(null);
  const [retracting, setRetracting] = useState(false);
  const [retractError, setRetractError] = useState<unknown>(null);
  const [retracted, setRetracted] = useState<number | null>(null);
  const data = state.data;

  function toggle(row: SenderRow) {
    return runPromise(Effect.gen(function* () {
      if (toggling) return;
      setToggling(row.sender.key);
      setToggleError(null);
      yield* Effect.gen(function* () {
        const next = yield* awaitPort(client.pauseSender({ key: row.sender.key, paused: !row.paused }));
        yield* awaitPort(state.mutate(next, { revalidate: false }));
      }).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync(() => {
          const failure = accessFailureOf(error);
          if (failure) onAccessFailure(failure); else setToggleError(error);
        })),
        Effect.ensuring(Effect.sync(() => { setToggling(null); })),
      );
    }));
  }

  function retractBatch() {
    return runPromise(Effect.gen(function* () {
      const batch = retraction?.lastBatch;
      if (!batch || retracting) return;
      setRetracting(true);
      setRetractError(null);
      yield* Effect.gen(function* () {
        let total = 0;
        for (let round = 0; round < 100; round += 1) {
          const result = yield* awaitPort(client.retractNotifications({ target: { type: 'batch', batchId: batch.batchId } }));
          total += result.retracted;
          if (!result.remaining) break;
        }
        setRetraction(null);
        setRetracted(total);
        void mutate((key) => Array.isArray(key) && key[0] === 'notification-administration');
      }).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync(() => {
          const failure = accessFailureOf(error);
          if (failure) onAccessFailure(failure); else setRetractError(error);
        })),
        Effect.ensuring(Effect.sync(() => { setRetracting(false); })),
      );
    }));
  }

  const toggleDetails = client.failureDetails(toggleError, 'pause_sender');
  const retractDetails = client.failureDetails(retractError, 'retract_notifications');
  return <ListState
    state={state}
    onAccessFailure={onAccessFailure}
    head={data ? <>
      {renderTabs(data.tabs)}
      <p className="c-notification-admin-note">{copy('sendersHint')}</p>
    </> : null}
  >
    {data ? <>
      {retracted !== null ? <p className="c-workshop-notice" data-tone="success" role="status">{copy('retracted', { count: number(retracted) })}</p> : null}
      {toggleError ? <p className="c-workshop-notice" data-tone="error" role="alert">{copy('pauseFailed')}</p> : null}
      {toggleDetails ? <FailureDetails {...toggleDetails} /> : null}
      {data.items.length === 0 ? <div className="c-empty">
        <Inbox aria-hidden="true" className="c-empty__icon" />
        <h3 className="c-empty__title">{copy('emptySendersTitle')}</h3>
        <p className="c-empty__description">{copy('emptySendersHint')}</p>
      </div> : <AdministrationTable label={copy('tabSenders')}>
        <thead>
          <tr>
            <th scope="col">{copy('senderColumn')}</th>
            <th scope="col" data-align="end">{copy('lastWeekColumn')}</th>
            <th scope="col">{copy('lastSentColumn')}</th>
            <th scope="col">{copy('readColumn')}</th>
            <th scope="col">{copy('statusColumn')}</th>
            <th scope="col" data-cell="actions"><span className="sr-only">{copy('actionsColumn')}</span></th>
          </tr>
        </thead>
        <tbody>
          {data.items.map((row) => {
            const Icon = KIND_ICONS[row.sender.kind];
            const kind = copy(`senderKind.${row.sender.kind}`);
            // A person sends by hand from New message; only a paused one has a switch, to resume.
            const manual = row.sender.kind === 'administrator' && !row.paused;
            return <tr key={row.sender.key}>
              <td data-cell="primary">
                <div className="c-admin-ident">
                  <span aria-hidden="true" className="c-notification-admin-sender-kind"><Icon /></span>
                  <div className="c-admin-ident__text">
                    <button className="c-admin-ident__title c-notification-admin-sender-open" type="button" onClick={() => onShowSender?.(row.sender.key)}>{row.sender.name}</button>
                    <span className="c-admin-ident__sub">{row.sender.username ? `${kind} · @${row.sender.username}` : kind}</span>
                  </div>
                </div>
              </td>
              <td data-align="end">{number(row.lastWeek)}</td>
              <td>{row.lastSentAt === null ? '—' : date(row.lastSentAt)}</td>
              <td><ReadShare read={row.read} /></td>
              <td>{manual
                ? <AdministrationDot tone="none">{copy('manual')}</AdministrationDot>
                : <AdministrationDot tone={row.paused ? 'warning' : 'ok'}>{copy(row.paused ? 'paused' : 'sending')}</AdministrationDot>}</td>
              <td data-cell="actions">
                <div className="c-notification-admin-table__actions">
                  {manual ? null : <Button
                    size="sm"
                    variant="outline"
                    disabled={busy || toggling !== null}
                    aria-label={copy(row.paused ? 'resumeSender' : 'pauseSender', { name: row.sender.name })}
                    onClick={() => { void toggle(row); }}
                  >{copy(row.paused ? 'resume' : 'pause')}</Button>}
                  <AdministrationRowMenu label={copy('moreFor', { title: row.sender.name })} disabled={busy}>
                    <DropdownMenuItem onSelect={() => onShowSender?.(row.sender.key)}><Inbox aria-hidden="true" />{copy('senderMessages')}</DropdownMenuItem>
                    {row.lastBatch ? <DropdownMenuItem data-tone="danger" onSelect={() => { setRetractError(null); setRetracted(null); setRetraction(row); }}>
                      <Undo2 aria-hidden="true" />{copy('retractLastSend')}
                    </DropdownMenuItem> : null}
                  </AdministrationRowMenu>
                </div>
              </td>
            </tr>;
          })}
        </tbody>
      </AdministrationTable>}
    </> : null}
    <Dialog open={retraction !== null} onOpenChange={(open) => { if (!open && !retracting) setRetraction(null); }}>
      <DialogContent className="c-notification-management__dialog" showCloseButton={!retracting}>
        <DialogTitle>{copy('retractHeading', { count: number(retraction?.lastBatch?.count ?? 0) })}</DialogTitle>
        <DialogDescription>
          {retraction?.lastBatch ? copy('retractLastSendDescription', { name: retraction.sender.name, date: date(retraction.lastBatch.sentAt) }) : null}
          {' '}{copy('retractDescription')}
        </DialogDescription>
        {retractError ? <p className="c-feedback-text" data-tone="error" role="alert">
          {copy(retractError instanceof NotificationAdministrationClientError && retractError.outcomeUnknown ? 'retractUnconfirmed' : 'retractFailed')}
        </p> : null}
        {retractDetails ? <FailureDetails {...retractDetails} /> : null}
        <div className="c-notification-management__actions">
          <Button variant="outline" disabled={retracting} onClick={() => setRetraction(null)}>{copy('cancel')}</Button>
          <Button variant="destructive" disabled={retracting} onClick={() => { void retractBatch(); }}>{copy(retracting ? 'retracting' : 'retract')}</Button>
        </div>
      </DialogContent>
    </Dialog>
  </ListState>;
}
