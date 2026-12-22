'use client';

import { memo, useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { ArrowLeft, Bell, ChevronRight, CircleAlert, RefreshCw, Undo2, X } from 'lucide-react';
import * as Effect from 'effect/Effect';

import { selectMessage } from '@daoyuan/i18n/core';
import { LocalizedMessage, useLocale, useTranslations } from '@daoyuan/i18n/react';
import type {
  NotificationDetails,
  NotificationPollDetails,
  NotificationSummary,
  VoteNotificationCommand,
} from '@daoyuan/notifications/contracts';
import { Button } from '@daoyuan/ui/button';
import { cn } from '@daoyuan/ui/cn';
import { CopyDiagnosticsButton } from '@daoyuan/ui/diagnostics';
import { FailureUploadSwitch } from '@daoyuan/ui/diagnostics-upload';
import { ImageLightbox, type LightboxImage } from '@daoyuan/ui/image-lightbox';
import { LoadingIcon } from '@daoyuan/ui/loading-icon';
import { Markdown } from '@daoyuan/ui/markdown';
import { useToast } from '@daoyuan/ui/toast';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import { NotificationRequestError, notificationWriteOutcome } from './notification-request-error';
import type { NotificationsClient } from './use-notifications';
import {
  NotificationFailureReportingContext,
  notificationFailureDiagnostics,
  notificationFailureMessage,
  type NotificationFailureDiagnostics,
} from './request-failure';
import { notificationMessages } from './messages';

const NotificationBody = memo(Markdown);

function useNotificationFailureDiagnostics(error: unknown): NotificationFailureDiagnostics {
  return notificationFailureDiagnostics(error, useContext(NotificationFailureReportingContext));
}

function NotificationFailureCopy({ report }: { report: string }) {
  const t = useTranslations(notificationMessages);
  return <CopyDiagnosticsButton report={report} label={t('copyDiagnostics')} />;
}

/**
 * A dismiss/Undo failure; an unconfirmed write says the refreshed list decides.
 * The toast is too small for the upload switch, so it offers only the copy.
 */
function writeFailureToast(
  id: string | undefined,
  error: unknown,
  operation: 'dismiss' | 'restore',
  diagnostics: NotificationFailureDiagnostics,
) {
  const unconfirmed = notificationWriteOutcome(error) === 'unknown';
  const key = operation === 'dismiss'
    ? unconfirmed ? 'dismissUnconfirmed' : 'dismissFailed'
    : unconfirmed ? 'restoreUnconfirmed' : 'restoreFailed';
  return {
    ...(id === undefined ? {} : { id }),
    message: <LocalizedMessage message={selectMessage(notificationMessages, key)} />,
    tone: 'error' as const,
    actions: <NotificationFailureCopy report={diagnostics.report} />,
  };
}

function RequestFeedback({ error, onRetry }: { error: unknown; onRetry(): void }) {
  const t = useTranslations(notificationMessages);
  const diagnostics = useNotificationFailureDiagnostics(error);
  return (
    <div className="c-notifications__feedback" role="alert">
      <p>{t(notificationFailureMessage(error))}</p>
      <div className="c-notifications__feedback-actions">
        <Button type="button" variant="outline" className="c-notifications__retry" onClick={onRetry}>{t('retry')}</Button>
        <NotificationFailureCopy report={diagnostics.report} />
      </div>
      <FailureUploadSwitch upload={diagnostics.upload} />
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
      <span className="c-notifications__sr">{t(item.unread ? 'unread' : 'read')}</span>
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

function NotificationListEntry({ item, index, now, dismissible, itemButtons, onOpenDetail, onDismiss }: {
  item: NotificationSummary;
  /** The server's clock, which also decides `item.currentStage`. */
  now(): number;
  index: number;
  dismissible: boolean;
  itemButtons: RefObject<Map<string, HTMLButtonElement>>;
  onOpenDetail(id: string): void;
  onDismiss(moveFocus: boolean): void;
}) {
  const t = useTranslations(notificationMessages);
  const entry = useRef<HTMLLIElement>(null);
  const activePoll = item.pollCount > 0 && item.currentStage === 1;
  const votingProgress = activePoll && item.closesAt !== null && item.closesAt > item.publishedAt
    ? Math.min(1, Math.max(0, (now() - item.publishedAt) / (item.closesAt - item.publishedAt)))
    : null;
  return (
    <li
      ref={entry}
      className="c-notifications__entry"
      style={{ '--notification-stagger': Math.min(index, 8) } as CSSProperties}
    >
      <button
        type="button"
        className="c-notifications__item"
        data-unread={item.unread || undefined}
        data-active-poll={activePoll || undefined}
        ref={(element) => {
          if (element) itemButtons.current.set(item.id, element);
          else itemButtons.current.delete(item.id);
        }}
        onClick={() => onOpenDetail(item.id)}
      >
        <span className="c-notifications__dot" aria-hidden="true" />
        <span className="c-notifications__item-body">
          <span className="c-notifications__item-title">{item.title}</span>
          <NotificationChips item={item} />
          {votingProgress !== null ? (
            <span
              className="c-notifications__item-progress"
              role="progressbar"
              aria-label={t('votingProgress')}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(votingProgress * 100)}
            >
              <span style={{ '--voting-progress': votingProgress } as CSSProperties} />
            </span>
          ) : null}
        </span>
        <ChevronRight aria-hidden="true" className="c-notifications__item-chevron" />
      </button>
      {dismissible ? (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="c-notifications__nav c-notifications__dismiss"
          aria-label={t('dismiss', { title: item.title })}
          title={activePoll ? t('pollOpen') : undefined}
          disabled={activePoll}
          onClick={(event) => {
            event.stopPropagation();
            onDismiss(entry.current?.contains(document.activeElement) ?? false);
          }}
        >
          <X aria-hidden="true" />
        </Button>
      ) : null}
    </li>
  );
}

export function NotificationListView({ client, itemButtons, onOpenDetail }: {
  client: NotificationsClient;
  itemButtons: RefObject<Map<string, HTMLButtonElement>>;
  onOpenDetail(id: string): void;
}) {
  const t = useTranslations(notificationMessages);
  const { showToast } = useToast();
  const reporting = useContext(NotificationFailureReportingContext);
  const listDiagnostics = notificationFailureDiagnostics(client.error, reporting);
  const content = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  const { hasMore, loadMore } = client;
  // Scrolling the footer into view loads the next page on its own, on both the
  // desktop popover and the mobile drawer; the button stays as the explicit
  // fallback where observation is unavailable.
  useEffect(() => {
    const sentinel = moreRef.current;
    if (!sentinel || !hasMore || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) void loadMore();
    });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, loadMore]);

  function dismiss(item: NotificationSummary, index: number, moveFocus: boolean) {
    if (moveFocus) {
      const adjacent = client.items[index + 1] ?? client.items[index - 1];
      (adjacent ? itemButtons.current.get(adjacent.id) : content.current)?.focus();
    }
    let closed = false;
    const onDismiss = () => { closed = true; };
    const toastId = showToast({
      message: <LocalizedMessage message={selectMessage(notificationMessages, 'dismissed')} />,
      duration: 5_000,
      onDismiss,
      action: {
        label: <><Undo2 aria-hidden="true" /><LocalizedMessage message={selectMessage(notificationMessages, 'undo')} /></>,
        onClick: () => {
          showToast({ id: toastId, message: <LocalizedMessage message={selectMessage(notificationMessages, 'restoring')} />, persistent: true, onDismiss });
          void runPromise(Effect.match(awaitPort(client.restore(item)), {
            onSuccess: () => { if (!closed) showToast({ id: toastId, message: <LocalizedMessage message={selectMessage(notificationMessages, 'restored')} />, tone: 'success', onDismiss }); },
            onFailure: (error: unknown) => {
              if (!closed) showToast({ ...writeFailureToast(toastId, error, 'restore', notificationFailureDiagnostics(error, reporting)), onDismiss });
            },
          }));
        },
      },
    });
    void runPromise(Effect.match(awaitPort(client.dismiss(item)), {
      onSuccess: () => undefined,
      onFailure: (error: unknown) => {
        if (!closed) showToast({ ...writeFailureToast(toastId, error, 'dismiss', notificationFailureDiagnostics(error, reporting)), onDismiss });
      },
    }));
  }

  return (
    <div ref={content} className="c-notifications__list-view" tabIndex={-1} role="region" aria-label={t('notifications')}>
      {client.loading ? <NotificationListSkeleton /> : null}
      {client.error ? (
        /* The list failure shares the empty state's centered layout so loading,
           empty and error keep the same content height. */
        <div className="c-notifications__empty c-notifications__empty--error" role="alert">
          <CircleAlert aria-hidden="true" className="c-notifications__empty-icon" />
          <p>{t(notificationFailureMessage(client.error))}</p>
          <div className="c-notifications__feedback-actions">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="c-notifications__empty-action"
              onClick={() => { void client.refresh(); }}
            >
              <RefreshCw aria-hidden="true" />
              {t('retry')}
            </Button>
            <NotificationFailureCopy report={listDiagnostics.report} />
          </div>
          <FailureUploadSwitch upload={listDiagnostics.upload} />
        </div>
      ) : null}
      {!client.loading && !client.error && !client.hasMore && client.items.length === 0 ? (
        <div className="c-notifications__empty">
          <Bell aria-hidden="true" className="c-notifications__empty-icon" />
          <p>{t('empty')}</p>
        </div>
      ) : null}
      {client.items.length > 0 ? (
        <ul className="c-notifications__list">
          {client.items.map((item, index) => (
            <NotificationListEntry
              key={item.id}
              item={item}
              index={index}
              now={client.now}
              dismissible={client.canDismiss(item.id)}
              itemButtons={itemButtons}
              onOpenDetail={onOpenDetail}
              onDismiss={(moveFocus) => dismiss(item, index, moveFocus)}
            />
          ))}
        </ul>
      ) : null}
      {client.hasMore || client.items.length > 0 ? (
        <div ref={moreRef} className={cn('c-notifications__more', !client.hasMore && 'c-notifications__more--end')}>
          {client.hasMore ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="c-notifications__more-button"
              disabled={client.loadingMore}
              onClick={() => { void client.loadMore(); }}
            >
              {client.loadingMore ? <LoadingIcon /> : null}
              {t(client.loadingMore ? 'loadingMore' : 'loadMore')}
            </Button>
          ) : (
            <p className="c-notifications__more-end">{t('allCaughtUp')}</p>
          )}
        </div>
      ) : null}
    </div>
  );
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
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const maxVotes = Math.max(1, ...poll.options.map((option) => option.votes));

  // All option illustrations form one gallery so the preview can move across options for comparison.
  const { images: gallery, offsets: galleryOffsets } = useMemo(() => {
    const images: LightboxImage[] = [];
    const offsets = new Map<string, number>();
    for (const option of poll.options) {
      offsets.set(option.id, images.length);
      for (const [imageIndex, image] of (option.images ?? []).entries()) {
        const label = t('optionImage', { label: option.label, number: imageIndex + 1 });
        images.push({ url: image.src, label, alt: image.alt || label });
      }
    }
    return { images, offsets };
  }, [poll.options, t]);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    return runPromise(Effect.gen(function* () {
      event.preventDefault();
      if (closed || pending || selected.length === 0) return;
      setPending(true);
      yield* Effect.gen(function* () {
        yield* awaitPort(onVote({ pollId: poll.id, selectedOptionIds: selected, contentRevision }));
      }).pipe(
        Effect.catchDefect(Effect.fail),
        // onVote has already reported the failure through the store and shown it with its
        // diagnostics above the polls; the form only ends its pending state.
        Effect.ignore,
        Effect.ensuring(Effect.sync(() => {
          setPending(false);
        })),
      );
    }));
  }

  return (
    <section className="c-notifications__poll" aria-label={poll.question}>
      <form onSubmit={(event) => { void submit(event); }}>
        {/* Inputs are disabled one by one so closed polls still allow enlarging illustrations. */}
        <fieldset data-disabled={(closed || pending) || undefined}>
          <legend>{poll.question}</legend>
          <p className="c-notifications__hint">{t(poll.type === 'single' ? 'single' : 'multiple')}</p>
          <div className="c-notifications__choices">
            {poll.options.map((option) => (
              <div key={option.id} className="c-notifications__choice">
                <label className="c-notifications__choice-select">
                  <input
                    type={poll.type === 'single' ? 'radio' : 'checkbox'}
                    name={poll.id}
                    value={option.id}
                    disabled={closed || pending}
                    checked={selected.includes(option.id)}
                    onChange={(event) => {
                      setSelected(poll.type === 'single' ? [option.id] : event.target.checked
                        ? [...selected, option.id] : selected.filter((id) => id !== option.id));
                    }}
                  />
                  <span>{option.label}</span>
                </label>
                {option.images?.length ? (
                  <div className="c-notifications__choice-images">
                    {option.images.map((image, imageIndex) => (
                      <button
                        key={image.src}
                        type="button"
                        className="c-notifications__choice-image-button"
                        onClick={() => setPreviewIndex((galleryOffsets.get(option.id) ?? 0) + imageIndex)}
                      >
                        <img
                          className="c-notifications__choice-image"
                          src={image.src}
                          alt={image.alt || t('optionImage', { label: option.label, number: imageIndex + 1 })}
                          loading="lazy"
                        />
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
          {!closed ? (
            <div className="c-notifications__poll-actions">
              <Button type="submit" className="c-notifications__poll-submit" disabled={pending || selected.length === 0}>
                {t(pending ? 'submitting' : poll.selectedOptionIds.length > 0 ? 'replace' : 'submit')}
              </Button>
            </div>
          ) : null}
        </fieldset>
      </form>
      <ImageLightbox
        className="c-notifications__image-preview"
        overlayClassName="c-notifications__image-preview-overlay"
        closeLabel={t('closeImagePreview')}
        images={gallery}
        index={previewIndex}
        onClose={() => setPreviewIndex(null)}
        onNavigate={setPreviewIndex}
      />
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
  /** A failed vote, and whether the poll was reread afterwards to show its saved choices. */
  const [voteFailure, setVoteFailure] = useState<Readonly<{ error: unknown; reread: boolean }>>();
  const [rereading, setRereading] = useState(false);
  // Remounts the polls so drafts match the saved choices the recovery read returned.
  const [pollRecovery, setPollRecovery] = useState(0);

  function acknowledgeDisplayed() {
    return runPromise(Effect.gen(function* () {
      // Carry the rendered stage, even if the deadline passes while the request travels.
      const key = `${item.id}:${item.currentStage}`;
      if (!item.unread || document.visibilityState === 'hidden' || attempted.current.has(key)) return;
      attempted.current.add(key);
      setReadFailed(false);
      yield* Effect.gen(function* () {
        yield* awaitPort(client.acknowledge(item.id, item.currentStage));
      }).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catch(() => Effect.sync(() => {
          setReadFailed(true);
        })),
      );
    }));
  }

  useEffect(() => {
    void acknowledgeDisplayed();
    const onVisible = () => { void acknowledgeDisplayed(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
    // Only details committed to the visible surface acknowledge a reminder.
  }, [item.id, item.currentStage, item.unread, client.acknowledge]);

  function vote(command: VoteNotificationCommand) {
    return runPromise(Effect.gen(function* () {
      setVoteFailure(undefined);
      yield* Effect.gen(function* () {
        yield* awaitPort(client.vote(item.id, command));
      }).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.tapError((error) => Effect.sync(() => {
          const reread = error instanceof NotificationRequestError && error.voteRecovery === 'reread';
          setVoteFailure({ error, reread });
          // After a successful reread an unchanged reply must still replace the draft.
          if (reread) setPollRecovery((count) => count + 1);
        })),
      );
    }));
  }

  function rereadPoll(error: unknown) {
    return runPromise(Effect.gen(function* () {
      setRereading(true);
      return yield* Effect.gen(function* () {
        if (!(yield* awaitPort(client.rereadDetail(item.id)))) return;
        setVoteFailure({ error, reread: true });
        setPollRecovery((count) => count + 1);
      }).pipe(
        Effect.ensuring(Effect.sync(() => {
          setRereading(false);
        })),
      );
    }));
  }

  const voteUnconfirmed = voteFailure !== undefined && notificationWriteOutcome(voteFailure.error) === 'unknown';
  // The poll stays usable after a failed vote, so the inline note offers only the copy.
  const voteDiagnostics = useNotificationFailureDiagnostics(voteFailure?.error);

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
          <Button type="button" variant="outline" className="c-notifications__retry" onClick={() => {
            attempted.current.delete(`${item.id}:${item.currentStage}`);
            void acknowledgeDisplayed();
          }}>{t('retry')}</Button>
        </div>
      ) : null}
      <div className="c-notifications__detail-body">
        <NotificationBody source={item.body} skipHtml={true} />
      </div>
      {voteFailure ? (
        <div role="alert" className="c-notifications__vote-error">
          <p>{t(!voteUnconfirmed
            ? notificationFailureMessage(voteFailure.error)
            : voteFailure.reread ? 'voteUnconfirmed' : 'voteUnconfirmedUnchecked')}</p>
          <div className="c-notifications__feedback-actions">
            {voteUnconfirmed && !voteFailure.reread ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={rereading}
                onClick={() => { void rereadPoll(voteFailure.error); }}
              >
                {t('reloadPoll')}
              </Button>
            ) : null}
            <NotificationFailureCopy report={voteDiagnostics.report} />
          </div>
        </div>
      ) : null}
      {item.polls.map((poll) => (
        <Poll
          key={`${poll.id}:${item.contentRevision}:${poll.selectedOptionIds.join(',')}:${pollRecovery}`}
          poll={poll}
          closed={item.currentStage === 2}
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
          <LoadingIcon />
          {t('loading')}
        </p>
      ) : null}
      {client.detailError ? <RequestFeedback error={client.detailError} onRetry={() => { void client.refresh(); }} /> : null}
      {detail ? <NotificationDetail key={detail.id} item={detail} client={client} /> : null}
    </>
  );
}
