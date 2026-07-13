'use client';

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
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
} from './ApplauseProvider';
import {
  ApplauseCountPopover,
  type ApplauseCountDirection,
  type ApplauseCountTransition,
} from './ApplauseCountPopover';
import {
  CharacterActionButton,
  type CharacterActionButtonSize,
} from './CharacterActionButton';
import { useApplauseRankBadgeVisual } from './useApplauseRankBadgeVisual';
import { useAuth } from './AuthProvider';
import { useApplauseLongPress } from './useApplauseLongPress';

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

function ApplauseFeedbackPopover({
  characterId,
  characterWeekId,
  continuous,
  open,
  ownerId,
  rendered,
  triggerRef,
  transition,
  onQuotaSnapshot,
  onRequestClose,
}: {
  characterId: number;
  characterWeekId: string | undefined;
  continuous: boolean;
  open: boolean;
  ownerId: string;
  rendered: boolean;
  triggerRef: RefObject<HTMLButtonElement | null>;
  transition: ApplauseCountTransition;
  onQuotaSnapshot: (quota: ApplauseQuotaSnapshot, changed: boolean) => void;
  onRequestClose: () => void;
}) {
  const rankBadgeVisual = useApplauseRankBadgeVisual(characterId, characterWeekId);

  return (
    <ApplauseCountPopover
      open={open}
      ownerId={ownerId}
      rendered={rendered}
      triggerRef={triggerRef}
      transition={transition}
      continuous={continuous}
      rankBadgeVisual={rankBadgeVisual}
      onQuotaSnapshot={onQuotaSnapshot}
      onRequestClose={onRequestClose}
    />
  );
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
  const { requireApplauseSession, session } = useAuth();
  const snapshot = useApplauseCharacter(character.id);
  const display = useMemo(() => getApplauseDisplayValue({
    displayWeek: snapshot.displayWeek,
    optimisticDelta: snapshot.optimisticDelta,
    readState: snapshot.readState,
  }), [snapshot.displayWeek, snapshot.optimisticDelta, snapshot.readState]);
  const ownerId = `c-applause-feedback-${useId()}`;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const characterIdRef = useRef(character.id);
  const displayRef = useRef(display);
  const quotaRef = useRef(UNKNOWN_QUOTA_SNAPSHOT);
  const openRef = useRef(false);
  const longPressActiveRef = useRef(false);
  const longPressSettlingRef = useRef(false);
  const closeTimerRef = useRef<number | undefined>(undefined);
  const exitTimerRef = useRef<number | undefined>(undefined);
  const announcementTimerRef = useRef<number | undefined>(undefined);
  const authAttemptRef = useRef(0);
  const authPromiseRef = useRef<Promise<boolean> | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [rendered, setRendered] = useState(false);
  const [longPressSettling, setLongPressSettling] = useState(false);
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

  const requestAuthSession = useCallback((): boolean | Promise<boolean> => {
    if (session) return true;
    if (authPromiseRef.current) return authPromiseRef.current;

    const authAttempt = authAttemptRef.current + 1;
    authAttemptRef.current = authAttempt;
    const authResult = requireApplauseSession();
    if (typeof authResult === 'boolean') return authResult;

    setAuthBusy(true);
    const request = Promise.resolve(authResult)
      .catch(() => false)
      .then((authenticated) => (
        authAttempt === authAttemptRef.current && authenticated
      ))
      .finally(() => {
        if (
          authAttempt !== authAttemptRef.current
          || authPromiseRef.current !== request
        ) return;
        authPromiseRef.current = undefined;
        setAuthBusy(false);
      });
    authPromiseRef.current = request;
    return request;
  }, [requireApplauseSession, session]);

  useLayoutEffect(() => {
    if (characterIdRef.current !== character.id) {
      authAttemptRef.current += 1;
      authPromiseRef.current = undefined;
      setAuthBusy(false);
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
      longPressActiveRef.current = false;
      longPressSettlingRef.current = false;
      setLongPressSettling(false);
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
    if (longPressActiveRef.current) return;
    if (longPressSettlingRef.current) return;
    scheduleClose();
    scheduleAnnouncement(display, quotaRef.current);
  }, [
    character.id,
    clearCloseTimer,
    clearExitTimer,
    display,
    scheduleAnnouncement,
    scheduleClose,
    snapshot.optimisticDelta,
  ]);

  const handleQuotaSnapshot = useCallback((
    nextQuota: ApplauseQuotaSnapshot,
    changed: boolean,
  ) => {
    quotaRef.current = nextQuota;
    if (!changed || !openRef.current) return;
    if (longPressActiveRef.current || longPressSettlingRef.current) return;
    scheduleClose();
    scheduleAnnouncement(displayRef.current, nextQuota);
  }, [scheduleAnnouncement, scheduleClose]);

  const openFeedbackForAccepted = useCallback((_count: number, continuous: boolean) => {
    const before = displayRef.current;
    if (!openRef.current) {
      setTransition((current) => staticTransition(before, current.revision + 1));
    }
    clearExitTimer();
    openRef.current = true;
    setRendered(true);
    setOpen(true);
    openApplauseFeedback(ownerId);
    if (continuous) {
      longPressActiveRef.current = true;
      longPressSettlingRef.current = false;
      setLongPressSettling(false);
      clearCloseTimer();
    } else {
      scheduleClose();
    }
  }, [clearCloseTimer, clearExitTimer, ownerId, scheduleClose]);

  const handleLongPressStart = useCallback(() => {
    longPressActiveRef.current = true;
    longPressSettlingRef.current = false;
    setLongPressSettling(false);
    clearCloseTimer();
    announceApplauseFeedback(`已开始为 ${character.name} 连续点赞`);
  }, [character.name, clearCloseTimer]);

  const handleLongPressStop = useCallback((_completed: boolean) => {
    longPressActiveRef.current = false;
    if (!openRef.current) return;
    longPressSettlingRef.current = true;
    setLongPressSettling(true);
    clearCloseTimer();
  }, [clearCloseTimer]);

  useLayoutEffect(() => {
    if (
      !longPressSettling
      || snapshot.optimisticDelta > 0
      || !openRef.current
    ) return;
    longPressSettlingRef.current = false;
    setLongPressSettling(false);
    scheduleClose();
    scheduleAnnouncement(displayRef.current, quotaRef.current);
  }, [
    longPressSettling,
    scheduleAnnouncement,
    scheduleClose,
    snapshot.optimisticDelta,
  ]);

  const { handlers: longPressHandlers, holdState } = useApplauseLongPress({
    characterId: character.id,
    disabled: snapshot.writeDisabled,
    onAccepted: openFeedbackForAccepted,
    onLongPressStart: handleLongPressStart,
    onLongPressStop: handleLongPressStop,
    ownerId,
    store,
    triggerRef,
  });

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
    authAttemptRef.current += 1;
    authPromiseRef.current = undefined;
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
        className={[
          'c-applause-button',
          className,
        ].filter(Boolean).join(' ')}
        aria-label={label}
        aria-description="短按点赞，长按可连续点赞；键盘可按住空格或回车。"
        title={`${label}（长按可连续点赞）`}
        aria-expanded={open}
        aria-controls={open ? `${ownerId}-count-popover` : undefined}
        disabled={snapshot.writeDisabled}
        aria-busy={authBusy || undefined}
        data-applause-feedback-trigger={ownerId}
        data-hold-state={holdState}
        {...longPressHandlers}
        onPointerDown={(event) => {
          if (session) {
            longPressHandlers.onPointerDown(event);
            return;
          }
          event.stopPropagation();
          const authResult = requestAuthSession();
          if (typeof authResult === 'boolean' && authResult) {
            longPressHandlers.onPointerDown(event);
          }
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== ' ') {
            longPressHandlers.onKeyDown(event);
            return;
          }
          if (session) {
            longPressHandlers.onKeyDown(event);
            return;
          }
          event.preventDefault();
          event.stopPropagation();
          const authResult = requestAuthSession();
          if (typeof authResult === 'boolean' && authResult) {
            longPressHandlers.onKeyDown(event);
          }
        }}
        onClick={async (event) => {
          event.preventDefault();
          event.stopPropagation();
          const clickedCharacterId = character.id;
          const authResult = requestAuthSession();
          const authenticated = typeof authResult === 'boolean' ? authResult : await authResult;
          if (!authenticated || characterIdRef.current !== clickedCharacterId) return;
          longPressHandlers.onClick(event);
        }}
      >
        <Heart aria-hidden="true" />
      </CharacterActionButton>
      {rendered ? (
        <ApplauseFeedbackPopover
          characterId={character.id}
          characterWeekId={snapshot.weekId}
          continuous={holdState === 'active'}
          open={open}
          ownerId={ownerId}
          rendered={rendered}
          triggerRef={triggerRef}
          transition={transition}
          onQuotaSnapshot={handleQuotaSnapshot}
          onRequestClose={closeFeedback}
        />
      ) : null}
    </>
  );
}
