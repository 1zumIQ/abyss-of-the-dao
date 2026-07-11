'use client';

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
import type { CharacterRecord } from '../domain/character';
import { APPLAUSE_PERIOD_KEYS, type ApplausePeriodKey } from '../applause/contracts';
import { formatFullApplauseCount } from '../applause/display';
import {
  APPLAUSE_FEEDBACK_OPEN_EVENT,
  closeApplauseFeedback,
  eventTargetsApplauseFeedbackTrigger,
} from '../applause/feedback-events';
import type { ApplauseReadState } from '../applause/client-store-contract';
import type { ApplauseRankedCount } from '../applause/ranking';
import {
  useApplauseCharacter,
  useApplauseRanking,
  useApplauseStore,
  useApplauseWeeklyConsumer,
} from './ApplauseProvider';
import {
  ApplauseRankBadge,
  applauseRankBadgeLabel,
  type ApplauseRankBadgeVisual,
} from './ApplauseRankBadge';

const LABELS: Record<ApplausePeriodKey | 'total', string> = {
  day: '今日',
  week: '本周',
  month: '本月',
  year: '今年',
  total: '总计',
};

function assignRef<T>(ref: Ref<T> | undefined, value: T | null): void {
  if (typeof ref === 'function') ref(value);
  else if (ref) ref.current = value;
}

function rankBadgeVisual(
  rankedCount: ApplauseRankedCount | undefined,
  readState: ApplauseReadState,
): ApplauseRankBadgeVisual {
  if (rankedCount) {
    if (rankedCount.count === 0) return { state: 'unranked' };
    if (rankedCount.rank !== undefined && rankedCount.badgeTier !== undefined) {
      return {
        state: 'ranked',
        rank: rankedCount.rank,
        tier: rankedCount.badgeTier,
      };
    }
    return { state: 'failed' };
  }
  return readState === 'idle' || readState === 'loading'
    ? { state: 'loading' }
    : { state: 'failed' };
}

function eventTargetsStatsHandoff(event: PointerEvent): boolean {
  if (eventTargetsApplauseFeedbackTrigger(event)) return true;
  const target = event.target;
  if (!(target instanceof Element)) return false;
  const actionBand = target.closest(
    '.c-character-modal__mobile-action-menu, .c-character-modal__absolute-controls, .c-character-detail__hero-actions',
  );
  if (!actionBand) return false;
  const interactive = target.closest(
    'button:not(:disabled), a[href], [role="button"], [role="link"]',
  );
  return Boolean(interactive && actionBand.contains(interactive));
}

function LoadingValue() {
  return (
    <>
      <span className="c-applause-stats-popover__value-skeleton" aria-hidden="true" />
      <span className="sr-only">正在读取热度统计</span>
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
  const store = useApplauseStore();
  const snapshot = useApplauseCharacter(character.id);
  const weeklyRanking = useApplauseWeeklyConsumer();
  const ranking = useApplauseRanking();
  const [internalOpen, setInternalOpen] = useState(false);
  const [portalRoot, setPortalRoot] = useState<HTMLElement>();
  const [position, setPosition] = useState<CSSProperties>();
  const [boundaryRevision, setBoundaryRevision] = useState(0);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const restoreFocusRef = useRef(false);
  const open = controlledOpen ?? internalOpen;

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
    void store.ensureRankings();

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

  useEffect(() => {
    if (!open) return undefined;
    const now = store.getMonoNow();
    const deadlines = APPLAUSE_PERIOD_KEYS
      .map((period) => snapshot.periods[period]?.boundaryDeadlineMono)
      .filter((deadline): deadline is number => typeof deadline === 'number' && deadline > now);
    if (deadlines.length === 0) return undefined;
    const timeout = window.setTimeout(
      () => setBoundaryRevision((revision) => revision + 1),
      Math.max(0, Math.min(...deadlines) - now),
    );
    return () => window.clearTimeout(timeout);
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
  const weeklyVisual = rankBadgeVisual(
    weeklyRankedCount,
    hasCurrentWeeklyRanking
      ? weeklyRanking.state
      : weeklyRanking.state === 'idle' || weeklyRanking.state === 'loading'
        ? 'loading'
        : 'failed',
  );
  const triggerLabel = `查看 ${character.name} 的热度统计，本周${applauseRankBadgeLabel(weeklyVisual)}`;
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
  const totalVisual = rankBadgeVisual(rankedTotal, ranking.state);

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
          aria-label={`${character.name} 热度统计`}
          aria-busy={isReading || isRefreshing}
          data-applause-stats-popover-open="true"
          onPointerDown={(event) => event.stopPropagation()}
          onMouseDown={(event) => event.stopPropagation()}
        >
          <div className="c-applause-stats-popover__header">
            <span>热度统计</span>
            {isReading || isRefreshing ? (
              <span className="c-applause-stats-popover__loading">
                {isRefreshing ? '更新中' : '读取中'}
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
                  ? rankBadgeVisual(rankedCounts?.[period].get(character.id), ranking.state)
                  : rankBadgeVisual(undefined, isReading ? 'loading' : 'failed');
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
                    <span className="c-applause-stats-popover__label">{LABELS[period]}</span>
                    <span
                      className="c-applause-stats-popover__rank-logo-slot"
                      data-applause-rank-logo-slot={visual.state}
                    >
                      <ApplauseRankBadge visual={visual} compact />
                      <span className="sr-only">{applauseRankBadgeLabel(visual)}</span>
                    </span>
                  </dt>
                  <dd data-state={display.state}>
                    {display.state === 'confirmed'
                      ? formatFullApplauseCount(display.value)
                      : display.state === 'loading'
                        ? <LoadingValue />
                        : '暂时无法读取热度统计'}
                  </dd>
                </div>
              );
            })}
            <div className="c-applause-stats-popover__row c-applause-stats-popover__row--total">
              <dt>
                <span className="c-applause-stats-popover__label">{LABELS.total}</span>
                <span
                  className="c-applause-stats-popover__rank-logo-slot"
                  data-applause-rank-logo-slot={totalVisual.state}
                >
                  <ApplauseRankBadge visual={totalVisual} compact />
                  <span className="sr-only">{applauseRankBadgeLabel(totalVisual)}</span>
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
                    : '暂时无法读取热度统计'}
              </dd>
            </div>
          </dl>
        </div>,
        portalRoot,
      ) : null}
    </>
  );
}
