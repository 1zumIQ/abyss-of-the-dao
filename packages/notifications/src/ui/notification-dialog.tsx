'use client';

import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { ArrowLeft, LoaderCircle, RefreshCw } from 'lucide-react';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import type {
  NotificationDetails,
  NotificationPollDetails,
  NotificationSummary,
  VoteNotificationCommand,
} from '@daoyuan/notifications/contracts';
import { Button } from '@daoyuan/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@daoyuan/ui/dialog';
import { Markdown } from '@daoyuan/ui/markdown';

import {
  NotificationRequestError,
  type NotificationsClient,
} from './use-notifications';
import { notificationErrorMessage, notificationMessages } from './messages';

type NotificationDialogProps = Readonly<{
  client: NotificationsClient;
  detailId: string | null;
  onDetailChange(id: string | null): void;
  onOpenChange(open: boolean): void;
  onCloseAutoFocus: ComponentProps<typeof DialogContent>['onCloseAutoFocus'];
}>;

function RequestFeedback({ error, onRetry }: { error: unknown; onRetry(): void }) {
  const t = useTranslations(notificationMessages);
  return (
    <div className="c-notifications__feedback" role="alert">
      <p>{t(notificationErrorMessage(error instanceof NotificationRequestError ? error.code : undefined))}</p>
      <Button type="button" variant="outline" onClick={onRetry}>{t('retry')}</Button>
    </div>
  );
}

function NotificationState({ item }: { item: NotificationSummary | NotificationDetails }) {
  const t = useTranslations(notificationMessages);
  const pollCount = 'pollCount' in item ? item.pollCount : item.polls.length;
  return (
    <span className="c-notifications__metadata">
      <span>{t(item.audience === 'global' ? 'global' : 'personal')}</span>
      <span>{t(item.unread ? 'unread' : 'read')}</span>
      {pollCount > 0 ? (
        <>
          <span>{t(item.currentStage === 1 ? 'active' : 'ended')}</span>
          <span>{t('participation', { count: item.participatedPolls, total: pollCount })}</span>
        </>
      ) : null}
    </span>
  );
}

function useClosedDeadline(closesAt: number | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (closesAt === null || closesAt <= Date.now()) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(closesAt - Date.now(), 2_147_483_647));
    return () => clearTimeout(timer);
  }, [closesAt, now]);
  return closesAt !== null && closesAt <= Math.max(now, Date.now());
}

function Poll({
  poll,
  closed,
  contentRevision,
  onVote,
}: {
  poll: NotificationPollDetails;
  closed: boolean;
  contentRevision: number;
  onVote(command: VoteNotificationCommand): Promise<void>;
}) {
  const t = useTranslations(notificationMessages);
  const [selected, setSelected] = useState(poll.selectedOptionIds);
  const [pending, setPending] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (closed || pending || selected.length === 0) return;
    setPending(true);
    try {
      await onVote({ pollId: poll.id, selectedOptionIds: selected, contentRevision });
    } catch {
      // The notification surface displays the owning mutation error.
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="c-notifications__poll" aria-label={poll.question}>
      <form onSubmit={(event) => { void submit(event); }}>
        <fieldset disabled={closed || pending}>
          <legend>{poll.question}</legend>
          <p className="c-notifications__hint">{t(poll.type === 'single' ? 'single' : 'multiple')}</p>
          <div className="c-notifications__choices">
            {poll.options.map((option) => (
              <label key={option.id} className="c-notifications__choice">
                <input
                  type={poll.type === 'single' ? 'radio' : 'checkbox'}
                  name={poll.id}
                  value={option.id}
                  checked={selected.includes(option.id)}
                  onChange={(event) => {
                    setSelected(poll.type === 'single' ? [option.id] : event.target.checked
                      ? [...selected, option.id] : selected.filter((id) => id !== option.id));
                  }}
                />
                <span>{option.label}</span>
              </label>
            ))}
          </div>
          {!closed ? (
            <Button type="submit" disabled={pending || selected.length === 0}>
              {t(pending ? 'submitting' : poll.selectedOptionIds.length > 0 ? 'replace' : 'submit')}
            </Button>
          ) : null}
        </fieldset>
      </form>
      {poll.selectedOptionIds.length > 0 ? <p className="c-notifications__hint">{t('voted')}</p> : null}
      <div className="c-notifications__results" aria-label={t('result')}>
        <h3>{t('result')}</h3>
        <p className="c-notifications__hint">{t('voters', { count: poll.voterCount })}</p>
        {poll.voterCount === 0 ? <p>{t('noVotes')}</p> : (
          <ol className="c-notifications__ranking">
            {poll.options.map((option) => (
              <li key={option.id}>
                <span className="c-notifications__rank">{t('rank', { rank: option.rank })}</span>
                <span>{option.label}</span>
                <strong>{t('votes', { count: option.votes })}</strong>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}

function NotificationDetail({ item, client }: { item: NotificationDetails; client: NotificationsClient }) {
  const t = useTranslations(notificationMessages);
  const { locale } = useLocale();
  const attempted = useRef(new Set<string>());
  const [readFailed, setReadFailed] = useState(false);
  const [voteError, setVoteError] = useState<unknown>();
  const closed = useClosedDeadline(item.closesAt);

  async function acknowledgeDisplayed() {
    // Carry the rendered stage, even if the deadline passes while the request travels.
    const key = `${item.id}:${item.currentStage}`;
    if (!item.unread || document.visibilityState === 'hidden' || attempted.current.has(key)) return;
    attempted.current.add(key);
    setReadFailed(false);
    try {
      await client.acknowledge(item.id, item.currentStage);
    } catch {
      setReadFailed(true);
    }
  }

  useEffect(() => {
    void acknowledgeDisplayed();
    const onVisible = () => { void acknowledgeDisplayed(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
    // Only details committed to the visible surface acknowledge a reminder.
  }, [item.id, item.currentStage, item.unread, client.acknowledge]);

  async function vote(command: VoteNotificationCommand) {
    setVoteError(undefined);
    try {
      await client.vote(item.id, command);
    } catch (error) {
      setVoteError(error);
      throw error;
    }
  }

  return (
    <article className="c-notifications__detail">
      <h2>{item.title}</h2>
      <NotificationState item={item} />
      {item.closesAt !== null ? (
        <p className="c-notifications__hint">
          {t('closes', { date: new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(item.closesAt) })}
        </p>
      ) : null}
      {readFailed ? (
        <div role="alert" className="c-notifications__feedback">
          <p>{t('readFailed')}</p>
          <Button type="button" variant="outline" onClick={() => {
            attempted.current.delete(`${item.id}:${item.currentStage}`);
            void acknowledgeDisplayed();
          }}>{t('retry')}</Button>
        </div>
      ) : null}
      <Markdown source={item.body} skipHtml={true} />
      {voteError ? <p role="alert">{t(notificationErrorMessage(voteError instanceof NotificationRequestError ? voteError.code : undefined))}</p> : null}
      {item.polls.map((poll) => (
        <Poll
          key={`${poll.id}:${item.contentRevision}:${poll.selectedOptionIds.join(',')}`}
          poll={poll}
          closed={closed || item.currentStage === 2}
          contentRevision={item.contentRevision}
          onVote={vote}
        />
      ))}
    </article>
  );
}

export default function NotificationDialog({
  client,
  detailId,
  onDetailChange,
  onOpenChange,
  onCloseAutoFocus,
}: NotificationDialogProps) {
  const t = useTranslations(notificationMessages);
  const itemButtons = useRef(new Map<string, HTMLButtonElement>());
  const backButton = useRef<HTMLButtonElement>(null);
  const detail = client.detail?.id === detailId ? client.detail : undefined;

  useEffect(() => {
    if (detailId) backButton.current?.focus();
  }, [detailId]);

  function back() {
    const previous = detailId;
    onDetailChange(null);
    requestAnimationFrame(() => { if (previous) itemButtons.current.get(previous)?.focus(); });
  }

  return (
    <Dialog open={true} onOpenChange={onOpenChange}>
      <DialogContent
        className="c-notifications"
        aria-describedby={undefined}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <div className="c-notifications__header">
          <DialogTitle>{t('notifications')}</DialogTitle>
          <Button type="button" variant="ghost" size="icon" aria-label={t('refresh')} onClick={() => { void client.refresh(); }}>
            <RefreshCw aria-hidden="true" />
          </Button>
        </div>
        <div className="c-notifications__list" hidden={detailId !== null}>
          {client.loading ? <p role="status"><LoaderCircle aria-hidden="true" />{t('loading')}</p> : null}
          {client.error ? <RequestFeedback error={client.error} onRetry={() => { void client.refresh(); }} /> : null}
          {!client.loading && !client.error && client.items.length === 0 ? <p>{t('empty')}</p> : null}
          <ul>
            {client.items.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className="c-notifications__item"
                  ref={(element) => {
                    if (element) itemButtons.current.set(item.id, element);
                    else itemButtons.current.delete(item.id);
                  }}
                  onClick={() => onDetailChange(item.id)}
                >
                  <strong>{item.title}</strong>
                  <NotificationState item={item} />
                </button>
              </li>
            ))}
          </ul>
          {client.hasMore ? <Button type="button" variant="outline" disabled={client.loadingMore} onClick={() => { void client.loadMore(); }}>{t('loadMore')}</Button> : null}
        </div>
        {detailId ? (
          <div className="c-notifications__detail-view">
            <Button ref={backButton} type="button" variant="ghost" onClick={back}><ArrowLeft aria-hidden="true" />{t('back')}</Button>
            {client.detailLoading ? <p role="status">{t('loading')}</p> : null}
            {client.detailError ? <RequestFeedback error={client.detailError} onRetry={() => { void client.refresh(); }} /> : null}
            {detail ? <NotificationDetail key={detail.id} item={detail} client={client} /> : null}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
