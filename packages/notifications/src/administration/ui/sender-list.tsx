'use client';

import { useState } from 'react';
import useSWR from 'swr';
import { Bot, Inbox, Undo2, UserRound, Workflow } from 'lucide-react';
import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { DropdownMenuItem } from '@daoyuan/ui/dropdown-menu';
import { ListRowMenu } from '@daoyuan/ui/list-controls';
import type { AdminSenderList } from '@daoyuan/notifications/contracts';
import * as Effect from 'effect/Effect';
import { failWithRaisedDefects, runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import {
  AdministrationDot,
  AdministrationTable,
  useAdministrationDateFormat,
  useAdministrationNumberFormat,
} from './administration-list';
import { NotificationAdministrationClientError, declareClientFailure } from './client';
import { useNotificationAdministration } from './host';
import { accessFailureOf, ListState, type NotificationListProps } from './list-state';
import { messages } from './messages';
import { RetractedNotice, RetractionDialog, useRetraction } from './retraction';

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
  const state = useSWR(['notification-administration', 'senders'], () => client.loadSenders(), {
    refreshInterval: 0, shouldRetryOnError: false, revalidateOnFocus: false, keepPreviousData: true,
  });
  const [toggling, setToggling] = useState<string | null>(null);
  const [toggleError, setToggleError] = useState<unknown>(null);
  const retraction = useRetraction({ onAccessFailure });
  const data = state.data;
  // A failed refresh pauses the rows, so a menu left open must not act on them.
  const paused = busy || state.error !== undefined;

  function toggle(row: SenderRow) {
    return runPromise(Effect.gen(function* () {
      if (toggling) return;
      setToggling(row.sender.key);
      setToggleError(null);
      yield* Effect.gen(function* () {
        const next = yield* portStep(() => client.pauseSender({ key: row.sender.key, paused: !row.paused }), declareClientFailure);
        yield* portStep(() => state.mutate(next, { revalidate: false }), declareClientFailure);
      }).pipe(
        failWithRaisedDefects,
        Effect.catch((error) => Effect.sync(() => {
          const failure = accessFailureOf(error);
          if (failure) onAccessFailure(failure); else setToggleError(error);
        })),
        Effect.ensuring(Effect.sync(() => { setToggling(null); })),
      );
    }));
  }

  function askRetractLatest(row: SenderRow, batch: NonNullable<SenderRow['lastBatch']>) {
    retraction.ask({
      target: { type: 'batch', batchId: batch.batchId },
      heading: batch.count === 1 ? copy('retractHeadingOne') : copy('retractHeading', { count: number(batch.count) }),
      description: copy('retractLastSendDescription', { name: row.sender.name, date: date(batch.sentAt) }),
    });
  }

  return <ListState
    state={state}
    onAccessFailure={onAccessFailure}
    head={data ? <>
      {renderTabs(data.tabs)}
      <p className="c-notification-admin-note">{copy('sendersHint')}</p>
    </> : null}
  >
    {data ? <>
      <RetractedNotice retracted={retraction.retracted} />
      {toggleError ? <p className="c-workshop-notice" data-tone="error" role="alert">{copy('pauseFailed')}</p> : null}
      {toggleError instanceof NotificationAdministrationClientError ? <FailureDetails failure={toggleError} /> : null}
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
                  <ListRowMenu label={copy('moreFor', { title: row.sender.name })} disabled={paused}>
                    <DropdownMenuItem onSelect={() => onShowSender?.(row.sender.key)}><Inbox aria-hidden="true" />{copy('senderMessages')}</DropdownMenuItem>
                    {row.lastBatch ? <DropdownMenuItem data-tone="danger" onSelect={() => askRetractLatest(row, row.lastBatch!)}>
                      <Undo2 aria-hidden="true" />{copy('retractLastSend')}
                    </DropdownMenuItem> : null}
                  </ListRowMenu>
                </div>
              </td>
            </tr>;
          })}
        </tbody>
      </AdministrationTable>}
    </> : null}
    <RetractionDialog retraction={retraction} />
  </ListState>;
}
