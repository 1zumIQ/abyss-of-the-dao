'use client';
import * as Effect from 'effect/Effect';
import { useScopedEffect } from '@daoyuan/effect-kit/react';
import { messages } from './messages';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type Ref,
} from 'react';
import { createPortal } from 'react-dom';
import type { CharacterRecord } from '@daoyuan/content/character/domain/contracts';
import {
  APPLAUSE_PERIOD_KEYS,
  type ApplausePeriodKey,
} from '@daoyuan/applause/domain';
import {
  APPLAUSE_FEEDBACK_OPEN_EVENT,
  closeApplauseFeedback,
  eventTargetsApplauseFeedbackTrigger,
} from '@daoyuan/applause/client/feedback-events';
import { formatFullApplauseCount } from '@daoyuan/applause/client/display';
import {
  useApplauseCharacter,
  useApplauseRanking,
  useApplauseRankingConsumer,
  useApplauseStore,
  useApplauseWeeklyRanking,
} from '@daoyuan/applause/client/provider';
import {
  ApplauseRankBadge,
  applauseRankBadgeLabel,
  resolveApplauseRankBadgeVisual,
} from '@daoyuan/applause/rank-badge';

const LABELS: Record<ApplausePeriodKey | 'total', keyof typeof messages.en> = {
  day: 'today',
  week: 'thisWeek',
  month: 'thisMonth',
  year: 'thisYear',
  total: 'allTime',
};

function assignRef<T>(ref: Ref<T> | undefined, value: T | null): void {
  if (typeof ref === 'function') ref(value);
  else if (ref) ref.current = value;
}

function eventTargetsStatsHandoff(event: PointerEvent): boolean {
  if (eventTargetsApplauseFeedbackTrigger(event)) return true;
  const target = event.target;
  if (!(target instanceof Element)) return false;
  if (target.closest('.c-applause-stats-trigger')) return true;
  if (target.closest('.c-character-card__favorite:not(:disabled)')) return true;
  const actionBand = target.closest(
    '.c-character-modal__mobile-action-menu, .c-character-modal__absolute-controls, .c-character-applause-pill--modal, .c-character-detail__hero-actions',
  );
  if (!actionBand) return false;
  const interactive = target.closest(
    'button:not(:disabled), a[href], [role="button"], [role="link"]',
  );
  return Boolean(interactive && actionBand.contains(interactive));
}

function LoadingValue() {
  const t = useTranslations(messages);
  return (
    <>
      <span className="c-applause-stats-popover__value-skeleton" aria-hidden="true" />
      <span className="sr-only">{t('loadingPopularityStatistics')}</span>
    </>
  );
}

export function ApplauseStatsPopover({
  character,
  className = '',
  triggerRef: forwardedTriggerRef,
  open: controlledOpen,
  onOpenChange,
  onBeforeOpen,
}: {
  character: Pick<CharacterRecord, 'id' | 'name'>;
  className?: string;
  triggerRef?: Ref<HTMLButtonElement>;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onBeforeOpen?: () => void;
}) {
  const t = useTranslations(messages);
  const { locale } = useLocale();
  const store = useApplauseStore();
  const snapshot = useApplauseCharacter(character.id);
  const weeklyRanking = useApplauseWeeklyRanking();
  const ranking = useApplauseRanking();
  const [internalOpen, setInternalOpen] = useState(false);
  const [portalRoot, setPortalRoot] = useState<HTMLElement>();
  const [position, setPosition] = useState<CSSProperties>();
  const [boundaryRevision, setBoundaryRevision] = useState(0);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const restoreFocusRef = useRef(false);
  const open = controlledOpen ?? internalOpen;

  useApplauseRankingConsumer(open);

  const changeOpen = useCallback((next: boolean, restoreFocus = false) => {
    restoreFocusRef.current = restoreFocus;
    if (controlledOpen === undefined) setInternalOpen(next);
    onOpenChange?.(next);
  }, [controlledOpen, onOpenChange]);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    const content = contentRef.current;
    if (!trigger || !content || !portalRoot) return;
    const rect = trigger.getBoundingClientRect();
    const contentRect = content.getBoundingClientRect();
    const rootRem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const gutter = rootRem * 0.75;
    const offset = rootRem * 0.5;
    const width = contentRect.width || rootRem * 13.75;
    const height = contentRect.height || rootRem * 10.5;
    const viewportWidth = window.visualViewport?.width ?? window.innerWidth;
    const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
    const left = Math.max(gutter, Math.min(rect.right - width, viewportWidth - width - gutter));
    const below = rect.bottom + offset;
    const top = below + height <= viewportHeight - gutter
      ? below
      : Math.max(gutter, rect.top - height - offset);
    if (portalRoot === document.body) {
      setPosition({ insetInlineStart: `${left}px`, insetBlockStart: `${top}px` });
      return;
    }
    const portalRect = portalRoot.getBoundingClientRect();
    setPosition({
      insetInlineStart: `${left - portalRect.left + portalRoot.scrollLeft}px`,
      insetBlockStart: `${top - portalRect.top + portalRoot.scrollTop}px`,
    });
  }, [portalRoot]);

  useLayoutEffect(() => {
    if (!open) return;
    const trigger = triggerRef.current;
    setPortalRoot((trigger?.closest('.l-modal-wrapper') as HTMLElement | null) ?? document.body);
  }, [open]);

  useLayoutEffect(() => {
    if (!open || !portalRoot) return undefined;
    updatePosition();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(updatePosition);
    if (contentRef.current) observer?.observe(contentRef.current);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, portalRoot, updatePosition]);

  useEffect(() => {
    if (!open) {
      if (restoreFocusRef.current && triggerRef.current?.isConnected) {
        triggerRef.current.focus({ preventScroll: true });
      }
      restoreFocusRef.current = false;
      return undefined;
    }
    const onPointerDown = (event: PointerEvent) => {
      const path = event.composedPath();
      if (path.includes(contentRef.current as EventTarget) || path.includes(triggerRef.current as EventTarget)) return;
      if (eventTargetsStatsHandoff(event)) {
        changeOpen(false, false);
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      changeOpen(false, true);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      changeOpen(false, true);
    };
    const onFeedbackOpen = () => changeOpen(false, false);
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener(APPLAUSE_FEEDBACK_OPEN_EVENT, onFeedbackOpen);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener(APPLAUSE_FEEDBACK_OPEN_EVENT, onFeedbackOpen);
    };
  }, [changeOpen, character.id, open, store]);

  useScopedEffect(() => {
    if (!open) return Effect.void;
    const now = store.getMonoNow();
    const deadlines = APPLAUSE_PERIOD_KEYS
      .map((period) => snapshot.periods[period]?.boundaryDeadlineMono)
      .filter((deadline): deadline is number => typeof deadline === 'number' && deadline > now);
    if (deadlines.length === 0) return Effect.void;
    return Effect.sleep(Math.max(0, Math.min(...deadlines) - now)).pipe(
      Effect.andThen(Effect.sync(() => setBoundaryRevision((revision) => revision + 1))),
    );
  }, [boundaryRevision, open, snapshot.periods, store]);

  const nowMono = store.getMonoNow();
  const hasCurrentWeeklyRanking = weeklyRanking.boundaryDeadlineMono !== undefined
    && weeklyRanking.boundaryDeadlineMono > nowMono
    && weeklyRanking.weekId !== undefined
    && (snapshot.weekId === undefined || snapshot.weekId === weeklyRanking.weekId);
  const weeklyRankedCount = hasCurrentWeeklyRanking
    ? weeklyRanking.rankings?.get(character.id)
    : undefined;
  const rankedCounts = ranking.rankings;
  const fullCounts = ranking.counts?.get(character.id);
  const weeklyVisual = resolveApplauseRankBadgeVisual(
    weeklyRankedCount,
    hasCurrentWeeklyRanking
      ? weeklyRanking.state
      : weeklyRanking.state === 'idle' || weeklyRanking.state === 'loading'
        ? 'loading'
        : 'failed',
  );
  const triggerLabel = t('viewCharacterPopularity', { p0: character.name, p1: applauseRankBadgeLabel(weeklyVisual, locale) });
  const periodDisplay = (period: ApplausePeriodKey) => {
    const authority = snapshot.periods[period];
    if (authority && authority.boundaryDeadlineMono > nowMono) {
      return { state: 'confirmed', value: authority.value } as const;
    }
    if (
      period === 'week'
      && weeklyRankedCount
      && weeklyRanking.boundaryDeadlineMono !== undefined
      && weeklyRanking.boundaryDeadlineMono > nowMono
    ) {
      return { state: 'confirmed', value: weeklyRankedCount.count } as const;
    }
    const boundaryDeadline = ranking.periodBoundaryDeadlinesMono?.[period];
    if (fullCounts && boundaryDeadline !== undefined && boundaryDeadline > nowMono) {
      return { state: 'confirmed', value: fullCounts[period] } as const;
    }
    return ranking.state === 'idle' || ranking.state === 'loading'
      ? { state: 'loading' } as const
      : { state: 'unavailable' } as const;
  };
  const totalDisplay = snapshot.statsTotal
    ? { state: 'confirmed', value: snapshot.statsTotal.value } as const
    : fullCounts
      ? { state: 'confirmed', value: fullCounts.total } as const
      : ranking.state === 'idle' || ranking.state === 'loading'
        ? { state: 'loading' } as const
        : { state: 'unavailable' } as const;
  const isReading = ranking.state === 'idle' || ranking.state === 'loading';
  const isRefreshing = ranking.refreshing;
  const rankedTotal = rankedCounts?.total.get(character.id);
  const totalVisual = resolveApplauseRankBadgeVisual(rankedTotal, ranking.state);

  return (
    <>
      <button
        ref={(node) => {
          triggerRef.current = node;
          assignRef(forwardedTriggerRef, node);
        }}
        type="button"
        className={['c-applause-stats-trigger', className].filter(Boolean).join(' ')}
        aria-label={triggerLabel}
        title={triggerLabel}
        aria-busy={weeklyVisual.state === 'loading'}
        aria-expanded={open}
        onClick={(event) => {
          event.stopPropagation();
          closeApplauseFeedback();
          if (!open) onBeforeOpen?.();
          changeOpen(!open, false);
        }}
      >
        <ApplauseRankBadge visual={weeklyVisual} />
      </button>
      {open && portalRoot ? createPortal(
        <div
          ref={contentRef}
          className={[
            'c-applause-stats-popover',
            portalRoot === document.body ? '' : 'c-applause-stats-popover--modal',
          ].filter(Boolean).join(' ')}
          style={position}
          role="dialog"
          aria-label={t('characterPopularity', { p0: character.name })}
          aria-busy={isReading || isRefreshing}
          data-applause-stats-popover-open="true"
          onPointerDown={(event) => event.stopPropagation()}
          onMouseDown={(event) => event.stopPropagation()}
        >
          <div className="c-applause-stats-popover__header">
            <span>{t('popularityStatistics')}</span>
            {isReading || isRefreshing ? (
              <span className="c-applause-stats-popover__loading">
                {isRefreshing ? t('updating') : t('loading')}
              </span>
            ) : null}
          </div>
          <dl className="c-applause-stats-popover__list">
            {APPLAUSE_PERIOD_KEYS.map((period) => {
              const display = periodDisplay(period);
              const isFeaturedPeriod = period === 'week';
              const rankingPeriodId = ranking.periods?.[period];
              const currentAuthorityPeriodId = snapshot.periods[period]?.periodId;
              const periodBoundaryDeadline = ranking.periodBoundaryDeadlinesMono?.[period];
              const isCurrentPeriod = rankingPeriodId !== undefined
                && periodBoundaryDeadline !== undefined
                && periodBoundaryDeadline > nowMono
                && (
                  currentAuthorityPeriodId === undefined
                  || currentAuthorityPeriodId === rankingPeriodId
                );
              const visual = isFeaturedPeriod
                ? weeklyVisual
                : isCurrentPeriod
                  ? resolveApplauseRankBadgeVisual(rankedCounts?.[period].get(character.id), ranking.state)
                  : resolveApplauseRankBadgeVisual(undefined, isReading ? 'loading' : 'failed');
              return (
                <div
                  key={period}
                  className={[
                    'c-applause-stats-popover__row',
                    isFeaturedPeriod ? 'c-applause-stats-popover__row--featured' : '',
                  ].filter(Boolean).join(' ')}
                  data-applause-period={period}
                >
                  <dt>
                    <span className="c-applause-stats-popover__label">{t(LABELS[period])}</span>
                    <span
                      className="c-applause-stats-popover__rank-logo-slot"
                      data-applause-rank-logo-slot={visual.state}
                    >
                      <ApplauseRankBadge visual={visual} compact />
                      <span className="sr-only">{applauseRankBadgeLabel(visual, locale)}</span>
                    </span>
                  </dt>
                  <dd data-state={display.state}>
                    {display.state === 'confirmed'
                      ? formatFullApplauseCount(display.value)
                      : display.state === 'loading'
                        ? <LoadingValue />
                        : t('popularityStatisticsUnavailable')}
                  </dd>
                </div>
              );
            })}
            <div className="c-applause-stats-popover__row c-applause-stats-popover__row--total">
              <dt>
                <span className="c-applause-stats-popover__label">{t(LABELS.total)}</span>
                <span
                  className="c-applause-stats-popover__rank-logo-slot"
                  data-applause-rank-logo-slot={totalVisual.state}
                >
                  <ApplauseRankBadge visual={totalVisual} compact />
                  <span className="sr-only">{applauseRankBadgeLabel(totalVisual, locale)}</span>
                  {rankedTotal?.rank !== undefined ? (
                    <span className="c-applause-stats-popover__rank-number">#{rankedTotal.rank}</span>
                  ) : null}
                </span>
              </dt>
              <dd data-state={totalDisplay.state}>
                {totalDisplay.state === 'confirmed'
                  ? formatFullApplauseCount(totalDisplay.value)
                  : totalDisplay.state === 'loading'
                    ? <LoadingValue />
                    : t('popularityStatisticsUnavailable')}
              </dd>
            </div>
          </dl>
        </div>,
        portalRoot,
      ) : null}
    </>
  );
}
