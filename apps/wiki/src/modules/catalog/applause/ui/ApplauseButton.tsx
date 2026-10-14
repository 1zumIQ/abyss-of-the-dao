'use client';
import { messages } from './messages';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { Heart } from 'lucide-react';
import { APPLAUSE_DAILY_QUOTA_THRESHOLD } from '@daoyuan/catalog/applause/domain/contracts';
import type { CharacterRecord } from '@daoyuan/catalog/character/domain';
import {
  applauseDisplayEquals,
  formatApplauseAnnouncement,
  getApplauseDisplayValue,
  type ApplauseDisplayValue,
} from '@/modules/catalog/applause/client/display';
import type { ApplauseFeedbackPresentation } from '@/modules/catalog/applause/client/feedback-presentation';
import type { ApplauseQuotaSnapshot } from '@/modules/catalog/applause/client/quota';
import {
  useApplauseActionButton,
  type ApplauseActionButtonSize,
} from '@/modules/catalog/applause/client/ui-dependencies';
import {
  useApplauseCharacter,
  useApplauseQuota,
  useApplauseStore,
} from '@/modules/catalog/applause/client/ApplauseProvider';
import {
  APPLAUSE_FEEDBACK_CLOSE_EVENT,
  APPLAUSE_FEEDBACK_OPEN_EVENT,
  announceApplauseFeedback,
  openApplauseFeedback,
  type ApplauseFeedbackOpenDetail,
} from '@/modules/catalog/applause/client/feedback-events';
import {
  ApplauseCountPopover,
  type ApplauseCountDirection,
  type ApplauseCountTransition,
} from './ApplauseCountPopover';
import { useApplauseRankBadgeVisual } from './useApplauseRankBadgeVisual';
import { useApplauseAuthorization } from './useApplauseAuthorization';
import {
  useApplauseLongPress,
  type ApplauseGestureController,
} from './useApplauseLongPress';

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
  effectiveRemaining: APPLAUSE_DAILY_QUOTA_THRESHOLD,
  limitingDimension: 'account',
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
  onPresentationChange,
  onRequestClose,
  renderPopover,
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
  onPresentationChange?: (presentation: ApplauseFeedbackPresentation | null) => void;
  onRequestClose: () => void;
  renderPopover: boolean;
}) {
  const rankBadgeVisual = useApplauseRankBadgeVisual(characterId, characterWeekId);
  const quota = useApplauseQuota(characterId);
  const presentationLifecycleRef = useRef(0);

  useEffect(() => {
    onPresentationChange?.({
      badge: rankBadgeVisual,
      continuous,
      currentText: transition.to.text,
      direction: transition.direction,
      open,
      quota: {
        limit: quota.limit,
        remaining: quota.remaining,
        state: quota.state,
        ...(quota.character ? {
          character: {
            characterId: quota.character.characterId,
            limit: quota.character.limit,
            remaining: quota.character.remaining,
            state: quota.character.state,
          },
        } : {}),
        effectiveRemaining: quota.effectiveRemaining,
        limitingDimension: quota.limitingDimension,
      },
      revision: transition.revision,
    });
  }, [
    continuous,
    onPresentationChange,
    open,
    quota.character,
    quota.effectiveRemaining,
    quota.limit,
    quota.limitingDimension,
    quota.remaining,
    quota.state,
    rankBadgeVisual,
    transition.direction,
    transition.revision,
    transition.to.text,
  ]);

  useEffect(() => {
    const lifecycle = presentationLifecycleRef.current + 1;
    presentationLifecycleRef.current = lifecycle;

    return () => {
      queueMicrotask(() => {
        if (presentationLifecycleRef.current === lifecycle) {
          onPresentationChange?.(null);
        }
      });
    };
  }, [onPresentationChange]);

  if (!renderPopover) return null;

  return (
    <ApplauseCountPopover
      open={open}
      ownerId={ownerId}
      quota={quota}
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

type ApplauseLongPressResult = ReturnType<typeof useApplauseLongPress>;

export type ApplauseTriggerRenderState = {
  authBusy: boolean;
  disabled: boolean;
  handlers: ApplauseLongPressResult['handlers'];
  holdState: ApplauseLongPressResult['holdState'];
  label: string;
  open: boolean;
  ownerId: string;
  quotaExhausted: boolean;
  triggerRef: RefObject<HTMLButtonElement | null>;
};

export type ApplauseControlState = {
  busy: boolean;
  disabled: boolean;
  holdState: ApplauseLongPressResult['holdState'];
};

export function ApplauseControl({
  character,
  onAction,
  onFeedbackPresentationChange,
  onGestureControllerChange,
  onStateChange,
  announceFeedback = true,
  renderFeedback = true,
  renderTrigger,
}: {
  character: Pick<CharacterRecord, 'id' | 'name'>;
  onAction?: (count: number, continuous: boolean) => void;
  onFeedbackPresentationChange?: (presentation: ApplauseFeedbackPresentation | null) => void;
  onGestureControllerChange?: (controller: ApplauseGestureController | null) => void;
  onStateChange?: (state: ApplauseControlState) => void;
  announceFeedback?: boolean;
  renderFeedback?: boolean;
  renderTrigger: (state: ApplauseTriggerRenderState) => ReactNode;
}) {
  const t = useTranslations(messages);
  const { locale } = useLocale();
  const store = useApplauseStore();
  const { authorize: requestAuthSession, busy: authBusy } = useApplauseAuthorization(character.id);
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
  const quotaInspectionRef = useRef(false);
  const longPressActiveRef = useRef(false);
  const longPressSettlingRef = useRef(false);
  const closeTimerRef = useRef<number | undefined>(undefined);
  const exitTimerRef = useRef<number | undefined>(undefined);
  const announcementTimerRef = useRef<number | undefined>(undefined);
  const [open, setOpen] = useState(false);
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

  const beginFeedbackExit = useCallback(() => {
    clearExitTimer();
    openRef.current = false;
    quotaInspectionRef.current = false;
    setOpen(false);
    exitTimerRef.current = window.setTimeout(() => {
      exitTimerRef.current = undefined;
      setRendered(false);
    }, FEEDBACK_EXIT_MS);
  }, [clearExitTimer]);

  const closeFeedback = useCallback(() => {
    if (!openRef.current) return;
    clearCloseTimer();
    beginFeedbackExit();
  }, [beginFeedbackExit, clearCloseTimer]);

  const closeFeedbackImmediately = useCallback(() => {
    if (!openRef.current && !rendered) return;
    clearCloseTimer();
    clearExitTimer();
    openRef.current = false;
    quotaInspectionRef.current = false;
    setOpen(false);
    setRendered(false);
  }, [clearCloseTimer, clearExitTimer, rendered]);

  const scheduleClose = useCallback(() => {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = undefined;
      beginFeedbackExit();
    }, FEEDBACK_AUTO_CLOSE_MS);
  }, [beginFeedbackExit, clearCloseTimer]);

  const scheduleAnnouncement = useCallback((
    nextDisplay: ApplauseDisplayValue,
    nextQuota = quotaRef.current,
  ) => {
    if (!announceFeedback) return;
    if (announcementTimerRef.current !== undefined) {
      window.clearTimeout(announcementTimerRef.current);
    }
    announcementTimerRef.current = window.setTimeout(() => {
      announcementTimerRef.current = undefined;
      announceApplauseFeedback(formatApplauseAnnouncement(nextDisplay, nextQuota, locale));
    }, ANNOUNCEMENT_DEBOUNCE_MS);
  }, [announceFeedback, locale]);

  useLayoutEffect(() => {
    if (characterIdRef.current !== character.id) {
      characterIdRef.current = character.id;
      displayRef.current = display;
      quotaRef.current = store.getQuotaSnapshot(character.id);
      openRef.current = false;
      quotaInspectionRef.current = false;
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
    if (quotaInspectionRef.current) return;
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
    store,
  ]);

  const handleQuotaSnapshot = useCallback((
    nextQuota: ApplauseQuotaSnapshot,
    changed: boolean,
  ) => {
    quotaRef.current = nextQuota;
    if (!changed || !openRef.current) return;
    if (longPressActiveRef.current || longPressSettlingRef.current) return;
    if (quotaInspectionRef.current) return;
    scheduleClose();
    scheduleAnnouncement(displayRef.current, nextQuota);
  }, [scheduleAnnouncement, scheduleClose]);

  const openFeedbackForAccepted = useCallback((count: number, continuous: boolean) => {
    onAction?.(count, continuous);
    quotaInspectionRef.current = false;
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
  }, [clearCloseTimer, clearExitTimer, onAction, ownerId, scheduleClose]);

  const openFeedbackForQuotaInspection = useCallback(() => {
    const nextQuota = store.getQuotaSnapshot(character.id);
    quotaRef.current = nextQuota;
    quotaInspectionRef.current = true;
    const currentDisplay = displayRef.current;
    if (!openRef.current) {
      setTransition((current) => staticTransition(currentDisplay, current.revision + 1));
    }
    clearCloseTimer();
    clearExitTimer();
    openRef.current = true;
    setRendered(true);
    setOpen(true);
    openApplauseFeedback(ownerId);
    scheduleAnnouncement(currentDisplay, nextQuota);
  }, [
    character.id,
    clearCloseTimer,
    clearExitTimer,
    ownerId,
    scheduleAnnouncement,
    store,
  ]);

  const handleLongPressStart = useCallback(() => {
    longPressActiveRef.current = true;
    longPressSettlingRef.current = false;
    setLongPressSettling(false);
    clearCloseTimer();
    if (announceFeedback) {
      announceApplauseFeedback(t('continuousApplauseStarted', { p0: character.name }));
    }
  }, [announceFeedback, character.name, clearCloseTimer, t]);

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

  const {
    controller: gestureController,
    handlers: longPressHandlers,
    holdState,
  } = useApplauseLongPress({
    authorize: requestAuthSession,
    characterId: character.id,
    disabled: snapshot.writeDisabled,
    onAccepted: openFeedbackForAccepted,
    onLongPressStart: handleLongPressStart,
    onLongPressStop: handleLongPressStop,
    onQuotaInspect: openFeedbackForQuotaInspection,
    ownerId,
    quotaExhausted: snapshot.quotaExhausted,
    store,
    triggerRef,
  });

  useEffect(() => {
    onGestureControllerChange?.(gestureController);
    return () => onGestureControllerChange?.(null);
  }, [gestureController, onGestureControllerChange]);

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

  useEffect(() => {
    onStateChange?.({
      busy: authBusy,
      disabled: snapshot.writeDisabled,
      holdState,
    });
  }, [
    authBusy,
    holdState,
    onStateChange,
    snapshot.writeDisabled,
  ]);

  const label = t('applaudCharacter', { p0: character.name });

  return (
    <>
      {renderTrigger({
        authBusy,
        disabled: snapshot.writeDisabled,
        handlers: longPressHandlers,
        holdState,
        label,
        open,
        ownerId,
        quotaExhausted: snapshot.quotaExhausted,
        triggerRef,
      })}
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
          onPresentationChange={onFeedbackPresentationChange}
          onRequestClose={closeFeedback}
          renderPopover={renderFeedback}
        />
      ) : null}
    </>
  );
}

export function ApplauseButton({
  character,
  size = 'standard',
  className = '',
}: {
  character: Pick<CharacterRecord, 'id' | 'name'>;
  size?: ApplauseActionButtonSize;
  className?: string;
}) {
  const t = useTranslations(messages);
  const CharacterActionButton = useApplauseActionButton();
  const renderTrigger = useCallback(({
    authBusy,
    disabled,
    handlers,
    holdState,
    label,
    open,
    ownerId,
    quotaExhausted,
    triggerRef,
  }: ApplauseTriggerRenderState) => (
    <CharacterActionButton
      ref={triggerRef}
      actionSize={size}
      className={[
        'c-applause-button',
        className,
      ].filter(Boolean).join(' ')}
      aria-label={label}
      aria-description={quotaExhausted
        ? t('exhaustedQuotaHelp')
        : t('applauseGestureHelp')}
      title={quotaExhausted ? t('viewDailyQuota') : t('continuousApplauseTitle', { p0: label })}
      aria-expanded={open}
      aria-controls={open ? `${ownerId}-count-popover` : undefined}
      disabled={disabled}
      aria-busy={authBusy || undefined}
      data-applause-feedback-trigger={ownerId}
      data-hold-state={holdState}
      data-quota-exhausted={quotaExhausted ? 'true' : 'false'}
      {...handlers}
    >
      <Heart aria-hidden="true" />
    </CharacterActionButton>
  ), [CharacterActionButton, className, size, t]);

  return <ApplauseControl character={character} renderTrigger={renderTrigger} />;
}
