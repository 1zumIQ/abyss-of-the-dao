'use client';

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Heart } from 'lucide-react';
import { APPLAUSE_DAILY_QUOTA_THRESHOLD } from '../applause/contracts';
import type { ApplauseQuotaSnapshot } from '../applause/quota';
import type { CharacterRecord } from '../domain/character';
import {
  applauseDisplayEquals,
  formatApplauseAnnouncement,
  getApplauseDisplayValue,
  type ApplauseDisplayValue,
} from '../applause/display';
import {
  APPLAUSE_FEEDBACK_CLOSE_EVENT,
  APPLAUSE_FEEDBACK_OPEN_EVENT,
  announceApplauseFeedback,
  openApplauseFeedback,
  type ApplauseFeedbackOpenDetail,
} from '../applause/feedback-events';
import {
  useApplauseCharacter,
  useApplauseStore,
  useApplauseWeeklyRanking,
} from './ApplauseProvider';
import {
  ApplauseCountPopover,
  type ApplauseCountDirection,
  type ApplauseCountTransition,
} from './ApplauseCountPopover';
import {
  resolveApplauseRankBadgeVisual,
  type ApplauseRankBadgeVisual,
} from './ApplauseRankBadge';
import {
  CharacterActionButton,
  type CharacterActionButtonSize,
} from './CharacterActionButton';

const FEEDBACK_AUTO_CLOSE_MS = 1_500;
const ANNOUNCEMENT_DEBOUNCE_MS = 350;
const FEEDBACK_EXIT_MS = 100;
const UNKNOWN_QUOTA_SNAPSHOT: ApplauseQuotaSnapshot = Object.freeze({
  state: 'unknown',
  limit: APPLAUSE_DAILY_QUOTA_THRESHOLD,
  remaining: APPLAUSE_DAILY_QUOTA_THRESHOLD,
  pending: 0,
  inFlight: 0,
  hasLocalAuthority: false,
});

function transitionDirection(
  previous: ApplauseDisplayValue,
  current: ApplauseDisplayValue,
): ApplauseCountDirection {
  if (previous.numericValue !== undefined && current.numericValue !== undefined) {
    if (current.kind === 'confirmed' && previous.kind === 'optimistic') return 'up';
    if (current.numericValue > previous.numericValue) return 'up';
    if (current.numericValue < previous.numericValue) return 'down';
  }
  if (current.kind === 'optimistic' && previous.kind !== 'optimistic') return 'up';
  if (previous.kind === 'optimistic' && current.kind !== 'confirmed') return 'down';
  return 'none';
}

function staticTransition(display: ApplauseDisplayValue, revision: number): ApplauseCountTransition {
  return {
    direction: 'none',
    from: display,
    revision,
    to: display,
  };
}

export function ApplauseButton({
  character,
  size = 'standard',
  className = '',
}: {
  character: Pick<CharacterRecord, 'id' | 'name'>;
  size?: CharacterActionButtonSize;
  className?: string;
}) {
  const store = useApplauseStore();
  const snapshot = useApplauseCharacter(character.id);
  const weeklyRanking = useApplauseWeeklyRanking();
  const display = useMemo(() => getApplauseDisplayValue({
    displayWeek: snapshot.displayWeek,
    optimisticDelta: snapshot.optimisticDelta,
    readState: snapshot.readState,
  }), [snapshot.displayWeek, snapshot.optimisticDelta, snapshot.readState]);
  const rankBadgeVisual = useMemo((): ApplauseRankBadgeVisual => {
    const nowMono = store.getMonoNow();
    const hasCurrentWeeklyRanking = weeklyRanking.boundaryDeadlineMono !== undefined
      && weeklyRanking.boundaryDeadlineMono > nowMono
      && weeklyRanking.weekId !== undefined
      && (snapshot.weekId === undefined || snapshot.weekId === weeklyRanking.weekId);
    return resolveApplauseRankBadgeVisual(
      hasCurrentWeeklyRanking ? weeklyRanking.rankings?.get(character.id) : undefined,
      hasCurrentWeeklyRanking
        ? weeklyRanking.state
        : weeklyRanking.state === 'idle' || weeklyRanking.state === 'loading'
          ? 'loading'
          : 'failed',
    );
  }, [
    character.id,
    snapshot.weekId,
    store,
    weeklyRanking.boundaryDeadlineMono,
    weeklyRanking.rankings,
    weeklyRanking.state,
    weeklyRanking.weekId,
  ]);
  const ownerId = `c-applause-feedback-${useId()}`;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const characterIdRef = useRef(character.id);
  const displayRef = useRef(display);
  const quotaRef = useRef(UNKNOWN_QUOTA_SNAPSHOT);
  const openRef = useRef(false);
  const closeTimerRef = useRef<number | undefined>(undefined);
  const exitTimerRef = useRef<number | undefined>(undefined);
  const announcementTimerRef = useRef<number | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [rendered, setRendered] = useState(false);
  const [transition, setTransition] = useState<ApplauseCountTransition>(() => staticTransition(display, 0));

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current === undefined) return;
    window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = undefined;
  }, []);

  const clearExitTimer = useCallback(() => {
    if (exitTimerRef.current === undefined) return;
    window.clearTimeout(exitTimerRef.current);
    exitTimerRef.current = undefined;
  }, []);

  const closeFeedback = useCallback(() => {
    if (!openRef.current) return;
    clearCloseTimer();
    clearExitTimer();
    openRef.current = false;
    setOpen(false);
    exitTimerRef.current = window.setTimeout(() => {
      exitTimerRef.current = undefined;
      setRendered(false);
    }, FEEDBACK_EXIT_MS);
  }, [clearCloseTimer, clearExitTimer]);

  const closeFeedbackImmediately = useCallback(() => {
    if (!openRef.current && !rendered) return;
    clearCloseTimer();
    clearExitTimer();
    openRef.current = false;
    setOpen(false);
    setRendered(false);
  }, [clearCloseTimer, clearExitTimer, rendered]);

  const scheduleClose = useCallback(() => {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = undefined;
      clearExitTimer();
      openRef.current = false;
      setOpen(false);
      exitTimerRef.current = window.setTimeout(() => {
        exitTimerRef.current = undefined;
        setRendered(false);
      }, FEEDBACK_EXIT_MS);
    }, FEEDBACK_AUTO_CLOSE_MS);
  }, [clearCloseTimer, clearExitTimer]);

  const scheduleAnnouncement = useCallback((
    nextDisplay: ApplauseDisplayValue,
    nextQuota = quotaRef.current,
  ) => {
    if (announcementTimerRef.current !== undefined) {
      window.clearTimeout(announcementTimerRef.current);
    }
    announcementTimerRef.current = window.setTimeout(() => {
      announcementTimerRef.current = undefined;
      announceApplauseFeedback(formatApplauseAnnouncement(nextDisplay, nextQuota));
    }, ANNOUNCEMENT_DEBOUNCE_MS);
  }, []);

  useLayoutEffect(() => {
    if (characterIdRef.current !== character.id) {
      characterIdRef.current = character.id;
      displayRef.current = display;
      openRef.current = false;
      clearCloseTimer();
      clearExitTimer();
      if (announcementTimerRef.current !== undefined) {
        window.clearTimeout(announcementTimerRef.current);
        announcementTimerRef.current = undefined;
      }
      setOpen(false);
      setRendered(false);
      setTransition((current) => staticTransition(display, current.revision + 1));
      return;
    }
    const previous = displayRef.current;
    if (applauseDisplayEquals(previous, display)) return;
    displayRef.current = display;
    if (!openRef.current) {
      setTransition((current) => staticTransition(display, current.revision + 1));
      return;
    }
    setTransition((current) => ({
      direction: transitionDirection(previous, display),
      from: previous,
      revision: current.revision + 1,
      to: display,
    }));
    scheduleClose();
    scheduleAnnouncement(display, quotaRef.current);
  }, [character.id, clearCloseTimer, clearExitTimer, display, scheduleAnnouncement, scheduleClose]);

  const handleQuotaSnapshot = useCallback((
    nextQuota: ApplauseQuotaSnapshot,
    changed: boolean,
  ) => {
    quotaRef.current = nextQuota;
    if (!changed || !openRef.current) return;
    scheduleClose();
    scheduleAnnouncement(displayRef.current, nextQuota);
  }, [scheduleAnnouncement, scheduleClose]);

  useEffect(() => {
    const onFeedbackOpen = (event: Event) => {
      const detail = (event as CustomEvent<ApplauseFeedbackOpenDetail>).detail;
      if (detail?.ownerId !== ownerId) closeFeedbackImmediately();
    };
    const onFeedbackClose = () => closeFeedbackImmediately();
    document.addEventListener(APPLAUSE_FEEDBACK_OPEN_EVENT, onFeedbackOpen);
    document.addEventListener(APPLAUSE_FEEDBACK_CLOSE_EVENT, onFeedbackClose);
    return () => {
      document.removeEventListener(APPLAUSE_FEEDBACK_OPEN_EVENT, onFeedbackOpen);
      document.removeEventListener(APPLAUSE_FEEDBACK_CLOSE_EVENT, onFeedbackClose);
    };
  }, [closeFeedbackImmediately, ownerId]);

  useEffect(() => () => {
    clearCloseTimer();
    clearExitTimer();
    if (announcementTimerRef.current !== undefined) {
      window.clearTimeout(announcementTimerRef.current);
    }
  }, [clearCloseTimer, clearExitTimer]);

  const label = `为 ${character.name} 点赞`;

  return (
    <>
      <CharacterActionButton
        ref={triggerRef}
        actionSize={size}
        className={['c-applause-button', className].filter(Boolean).join(' ')}
        aria-label={label}
        title={label}
        aria-expanded={open}
        aria-controls={open ? `${ownerId}-count-popover` : undefined}
        disabled={snapshot.writeDisabled}
        data-applause-feedback-trigger={ownerId}
        onPointerDown={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
        }}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          const before = displayRef.current;
          if (!store.applaud(character.id)) return;

          if (!openRef.current) {
            setTransition((current) => staticTransition(before, current.revision + 1));
          }
          clearExitTimer();
          openRef.current = true;
          setRendered(true);
          setOpen(true);
          openApplauseFeedback(ownerId);
          scheduleClose();
        }}
      >
        <Heart aria-hidden="true" />
      </CharacterActionButton>
      {rendered ? (
        <ApplauseCountPopover
          open={open}
          ownerId={ownerId}
          rendered={rendered}
          triggerRef={triggerRef}
          transition={transition}
          rankBadgeVisual={rankBadgeVisual}
          onQuotaSnapshot={handleQuotaSnapshot}
          onRequestClose={closeFeedback}
        />
      ) : null}
    </>
  );
}
