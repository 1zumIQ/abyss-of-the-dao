'use client';
import { useTimerSlot } from '@daoyuan/effect-kit/react';
import { messages } from './messages';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';

import {
  type CSSProperties,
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
import type { CharacterRecord } from '@daoyuan/content/character/domain/contracts';
import {
  applauseDisplayEquals,
  formatApplauseAnnouncement,
  getApplauseDisplayValue,
  type ApplauseDisplayValue,
} from '@daoyuan/applause/client/display';
import type { ApplauseQuotaSnapshot } from '@daoyuan/applause/client/quota';
import type { ApplauseEmbedState } from '@daoyuan/applause/protocol/embed-messages';
import {
  useApplauseActionButton,
  type ApplauseActionButtonSize,
} from '@daoyuan/applause/client/ui-dependencies';
import {
  useApplauseCharacter,
  useApplauseQuota,
  useApplauseStore,
} from '@daoyuan/applause/client/provider';
import {
  APPLAUSE_FEEDBACK_CLOSE_EVENT,
  APPLAUSE_FEEDBACK_OPEN_EVENT,
  announceApplauseFeedback,
  openApplauseFeedback,
  type ApplauseFeedbackOpenDetail,
} from '@daoyuan/applause/client/feedback-events';
import {
  APPLAUSE_COUNT_EXIT_MS,
  ApplauseCountPopover,
  type ApplauseCountDirection,
  type ApplauseCountTransition,
} from './ApplauseCountPopover';
import { useApplauseRankBadgeVisual } from './useApplauseRankBadgeVisual';
import { useApplauseAuthorization } from './useApplauseAuthorization';
import {
  LONG_PRESS_DELAY_MS,
  useApplauseLongPress,
  type ApplauseGestureController,
} from './useApplauseLongPress';

/** The ring around the button fills over the wait that starts a long press. */
const HOLD_TIMING = { '--applause-hold-delay': `${LONG_PRESS_DELAY_MS}ms` } as CSSProperties;
const FEEDBACK_AUTO_CLOSE_MS = 1_500;
const ANNOUNCEMENT_DEBOUNCE_MS = 350;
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
  onOpenChange,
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
  onOpenChange?: (open: boolean) => void;
  onRequestClose: () => void;
}) {
  const rankBadgeVisual = useApplauseRankBadgeVisual(characterId, characterWeekId);
  const quota = useApplauseQuota(characterId);
  const lifecycleRef = useRef(0);

  useEffect(() => {
    onOpenChange?.(open);
  }, [onOpenChange, open]);

  useEffect(() => {
    const lifecycle = lifecycleRef.current + 1;
    lifecycleRef.current = lifecycle;

    return () => {
      queueMicrotask(() => {
        if (lifecycleRef.current === lifecycle) onOpenChange?.(false);
      });
    };
  }, [onOpenChange]);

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

export function ApplauseControl({
  character,
  onAction,
  onFeedbackOpenChange,
  onGestureControllerChange,
  onStateChange,
  announceFeedback = true,
  renderTrigger,
}: {
  character: Pick<CharacterRecord, 'id' | 'name'>;
  onAction?: (count: number, continuous: boolean) => void;
  /** Reports the feedback popover opening and closing; an unmount also closes it. */
  onFeedbackOpenChange?: (open: boolean) => void;
  onGestureControllerChange?: (controller: ApplauseGestureController | null) => void;
  onStateChange?: (state: ApplauseEmbedState) => void;
  announceFeedback?: boolean;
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
  const quotaRef = useRef(store.getQuotaSnapshot(character.id));
  const openRef = useRef(false);
  const quotaInspectionRef = useRef(false);
  const longPressActiveRef = useRef(false);
  const longPressSettlingRef = useRef(false);
  const closeTimer = useTimerSlot();
  const exitTimer = useTimerSlot();
  const announcementTimer = useTimerSlot();
  const [open, setOpen] = useState(false);
  const [rendered, setRendered] = useState(false);
  const [longPressSettling, setLongPressSettling] = useState(false);
  const [transition, setTransition] = useState<ApplauseCountTransition>(() => staticTransition(display, 0));

  const clearCloseTimer = useCallback(() => {
    closeTimer.clear();
  }, [closeTimer]);

  const clearExitTimer = useCallback(() => {
    exitTimer.clear();
  }, [exitTimer]);

  const beginFeedbackExit = useCallback(() => {
    openRef.current = false;
    quotaInspectionRef.current = false;
    setOpen(false);
    exitTimer.arm(APPLAUSE_COUNT_EXIT_MS, () => {
      setRendered(false);
    });
  }, [exitTimer]);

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
    closeTimer.arm(FEEDBACK_AUTO_CLOSE_MS, beginFeedbackExit);
  }, [beginFeedbackExit, closeTimer]);

  const scheduleAnnouncement = useCallback((
    nextDisplay: ApplauseDisplayValue,
    nextQuota = quotaRef.current,
  ) => {
    if (!announceFeedback) return;
    announcementTimer.arm(ANNOUNCEMENT_DEBOUNCE_MS, () => {
      announceApplauseFeedback(formatApplauseAnnouncement(nextDisplay, nextQuota, locale));
    });
  }, [announceFeedback, announcementTimer, locale]);

  useLayoutEffect(() => {
    if (characterIdRef.current !== character.id) {
      characterIdRef.current = character.id;
      displayRef.current = display;
      quotaRef.current = store.getQuotaSnapshot(character.id);
      openRef.current = false;
      quotaInspectionRef.current = false;
      clearCloseTimer();
      clearExitTimer();
      announcementTimer.clear();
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
          onOpenChange={onFeedbackOpenChange}
          onRequestClose={closeFeedback}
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
      style={HOLD_TIMING}
      aria-label={label}
      aria-description={quotaExhausted
        ? t('exhaustedQuotaHelp')
        : t('applauseGestureHelp')}
      title={quotaExhausted ? t('viewDailyQuota') : label}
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
