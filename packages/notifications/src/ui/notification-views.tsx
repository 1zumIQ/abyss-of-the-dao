'use client';

import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { ArrowLeft, Bell, ChevronRight, LoaderCircle, RefreshCw } from 'lucide-react';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import type {
  NotificationDetails,
  NotificationPollDetails,
  NotificationSummary,
  VoteNotificationCommand,
} from '@daoyuan/notifications/contracts';
import { Button } from '@daoyuan/ui/button';
import { cn } from '@daoyuan/ui/cn';
import { Markdown } from '@daoyuan/ui/markdown';

import {
  NotificationRequestError,
  type NotificationsClient,
} from './use-notifications';
import { notificationErrorMessage, notificationMessages } from './messages';

export function RequestFeedback({ error, onRetry }: { error: unknown; onRetry(): void }) {
  const t = useTranslations(notificationMessages);
  return (
    <div className="c-notifications__feedback" role="alert">
      <p>{t(notificationErrorMessage(error instanceof NotificationRequestError ? error.code : undefined))}</p>
      <Button type="button" variant="outline" onClick={onRetry}>{t('retry')}</Button>
    </div>
  );
}

export function NotificationBackButton({ buttonRef, onBack }: {
  buttonRef: RefObject<HTMLButtonElement | null>;
  onBack(): void;
}) {
  const t = useTranslations(notificationMessages);
  return (
    <Button
      ref={buttonRef}
      type="button"
      variant="ghost"
      size="icon"
      className="c-notifications__nav"
      aria-label={t('back')}
      onClick={onBack}
    >
      <ArrowLeft aria-hidden="true" />
    </Button>
  );
}

export function NotificationRefreshButton({ onRefresh }: { onRefresh(): void }) {
  const t = useTranslations(notificationMessages);
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="c-notifications__nav"
      aria-label={t('refresh')}
      onClick={onRefresh}
    >
      <RefreshCw aria-hidden="true" />
    </Button>
  );
}

function NotificationChips({ item }: { item: NotificationSummary | NotificationDetails }) {
  const t = useTranslations(notificationMessages);
  const pollCount = 'pollCount' in item ? item.pollCount : item.polls.length;
  return (
    <span className="c-notifications__metadata">
      <span className="c-notifications__chip">{t(item.audience === 'global' ? 'global' : 'personal')}</span>
      <span className={cn('c-notifications__chip', item.unread && 'c-notifications__chip--unread')}>
        {t(item.unread ? 'unread' : 'read')}
      </span>
      {pollCount > 0 ? (
        <>
          <span className={cn('c-notifications__chip', item.currentStage === 1 && 'c-notifications__chip--active')}>
            {t(item.currentStage === 1 ? 'active' : 'ended')}
          </span>
          <span className="c-notifications__chip">{t('participation', { count: item.participatedPolls, total: pollCount })}</span>
        </>
      ) : null}
    </span>
  );
}

function NotificationListSkeleton() {
  const t = useTranslations(notificationMessages);
  return (
    <div className="c-notifications__skeleton" role="status">
      <span className="c-notifications__sr">{t('loading')}</span>
      {[0, 1, 2].map((row) => (
        <div key={row} className="c-notifications__skeleton-row" aria-hidden="true">
          <span className="c-skeleton c-notifications__skeleton-title" />
          <span className="c-skeleton c-notifications__skeleton-meta" />
        </div>
      ))}
    </div>
  );
}

export function NotificationListView({ client, itemButtons, onOpenDetail }: {
  client: NotificationsClient;
  itemButtons: RefObject<Map<string, HTMLButtonElement>>;
  onOpenDetail(id: string): void;
}) {
  const t = useTranslations(notificationMessages);
  return (
    <>
      {client.loading ? <NotificationListSkeleton /> : null}
      {client.error ? <RequestFeedback error={client.error} onRetry={() => { void client.refresh(); }} /> : null}
      {!client.loading && !client.error && client.items.length === 0 ? (
        <div className="c-notifications__empty">
          <Bell aria-hidden="true" className="c-notifications__empty-icon" />
          <p>{t('empty')}</p>
        </div>
      ) : null}
      {client.items.length > 0 ? (
        <ul className="c-notifications__list">
          {client.items.map((item, index) => (
            <li
              key={item.id}
              className="c-notifications__entry"
              style={{ '--notification-stagger': Math.min(index, 8) } as CSSProperties}
            >
              <button
                type="button"
                className="c-notifications__item"
                data-unread={item.unread || undefined}
                ref={(element) => {
                  if (element) itemButtons.current?.set(item.id, element);
                  else itemButtons.current?.delete(item.id);
                }}
                onClick={() => onOpenDetail(item.id)}
              >
                <span className="c-notifications__dot" aria-hidden="true" />
                <span className="c-notifications__item-body">
                  <span className="c-notifications__item-title">{item.title}</span>
                  <NotificationChips item={item} />
                </span>
                <ChevronRight aria-hidden="true" className="c-notifications__item-chevron" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {client.hasMore ? (
        <div className="c-notifications__more">
          <Button type="button" variant="outline" disabled={client.loadingMore} onClick={() => { void client.loadMore(); }}>
            {client.loadingMore ? <LoaderCircle aria-hidden="true" className="c-notifications__spin" /> : null}
            {t('loadMore')}
          </Button>
        </div>
      ) : null}
    </>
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
  const maxVotes = Math.max(1, ...poll.options.map((option) => option.votes));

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
            <div className="c-notifications__poll-actions">
              <Button type="submit" disabled={pending || selected.length === 0}>
                {t(pending ? 'submitting' : poll.selectedOptionIds.length > 0 ? 'replace' : 'submit')}
              </Button>
            </div>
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
                <span className="c-notifications__rank-label">{option.label}</span>
                <strong className="c-notifications__rank-votes">{t('votes', { count: option.votes })}</strong>
                <span className="c-notifications__rank-bar" aria-hidden="true">
                  <span
                    className="c-notifications__rank-fill"
                    style={{ '--votes-ratio': option.votes / maxVotes } as CSSProperties}
                  />
                </span>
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
      <header className="c-notifications__detail-header">
        <h2 className="c-notifications__detail-title">{item.title}</h2>
        <NotificationChips item={item} />
        {item.closesAt !== null ? (
          <p className="c-notifications__hint">
            {t('closes', { date: new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(item.closesAt) })}
          </p>
        ) : null}
      </header>
      {readFailed ? (
        <div role="alert" className="c-notifications__feedback">
          <p>{t('readFailed')}</p>
          <Button type="button" variant="outline" onClick={() => {
            attempted.current.delete(`${item.id}:${item.currentStage}`);
            void acknowledgeDisplayed();
          }}>{t('retry')}</Button>
        </div>
      ) : null}
      <div className="c-notifications__detail-body">
        <Markdown source={item.body} skipHtml={true} />
      </div>
      {voteError ? <p role="alert" className="c-notifications__vote-error">{t(notificationErrorMessage(voteError instanceof NotificationRequestError ? voteError.code : undefined))}</p> : null}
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

export function NotificationDetailView({ client, detailId }: {
  client: NotificationsClient;
  detailId: string;
}) {
  const t = useTranslations(notificationMessages);
  const detail = client.detail?.id === detailId ? client.detail : undefined;
  return (
    <>
      {client.detailLoading ? (
        <p className="c-notifications__status" role="status">
          <LoaderCircle aria-hidden="true" className="c-notifications__spin" />
          {t('loading')}
        </p>
      ) : null}
      {client.detailError ? <RequestFeedback error={client.detailError} onRetry={() => { void client.refresh(); }} /> : null}
      {detail ? <NotificationDetail key={detail.id} item={detail} client={client} /> : null}
    </>
  );
}
