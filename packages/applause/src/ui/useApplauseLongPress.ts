'use client';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { useTimerSlot } from '@daoyuan/effect-kit/react';
import { runPromise } from '@daoyuan/effect-kit/run';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEventHandler,
  type KeyboardEventHandler,
  type MouseEventHandler,
  type PointerEventHandler,
  type RefObject,
} from 'react';
import {
  APPLAUSE_LONG_PRESS_CLAIM_EVENT,
  claimApplauseLongPress,
  type ApplauseLongPressClaimDetail,
} from '@daoyuan/applause/client/long-press-events';
import type {
  ApplauseLongPressUpdate,
  ApplauseQuotaPrefetchResult,
  ApplauseStorePort,
} from '@daoyuan/applause/client/store-contract';
import { APPLAUSE_CHARACTER_DAILY_QUOTA_THRESHOLD } from '@daoyuan/applause/domain';

import { exceedsApplausePressSlop } from '@daoyuan/applause/protocol';

const LONG_PRESS_DELAY_MS = 400;
const LONG_PRESS_INTERVAL_MS = 40;
const LONG_PRESS_LIMIT = APPLAUSE_CHARACTER_DAILY_QUOTA_THRESHOLD;

export type ApplauseHoldState = 'idle' | 'arming' | 'active' | 'complete';

type PointerInput = {
  kind: 'pointer';
  originX: number;
  originY: number;
  pointerId: number;
  pointerType: string;
  target?: HTMLButtonElement;
};

type KeyboardInput = {
  kind: 'keyboard';
  key: 'Enter' | ' ';
};

type ActiveInput = PointerInput | KeyboardInput;

type QuotaIntent = {
  result?: ApplauseQuotaPrefetchResult;
  sessionId?: number;
  settled: boolean;
};

type AuthorizationIntent = {
  activationDue: boolean;
  authorized: boolean;
  phase: 'pressing' | 'released';
  settled: boolean;
};

type StopMode = 'flush' | 'cancel';

export type UseApplauseLongPressOptions = {
  authorize: () => boolean | Promise<boolean>;
  characterId: number;
  disabled: boolean;
  onAccepted: (count: number, continuous: boolean) => void;
  onLongPressStart: () => void;
  onLongPressStop: (completed: boolean) => void;
  onQuotaInspect: () => void;
  ownerId: string;
  quotaExhausted: boolean;
  store: ApplauseStorePort;
  triggerRef: RefObject<HTMLButtonElement | null>;
};

export type ApplauseLongPressHandlers = {
  onClick: MouseEventHandler<HTMLButtonElement>;
  onContextMenu: MouseEventHandler<HTMLButtonElement>;
  onDragStart: DragEventHandler<HTMLButtonElement>;
  onKeyDown: KeyboardEventHandler<HTMLButtonElement>;
  onKeyUp: KeyboardEventHandler<HTMLButtonElement>;
  onMouseDown: MouseEventHandler<HTMLButtonElement>;
  onPointerCancel: PointerEventHandler<HTMLButtonElement>;
  onPointerDown: PointerEventHandler<HTMLButtonElement>;
  onPointerLeave: PointerEventHandler<HTMLButtonElement>;
  onPointerMove: PointerEventHandler<HTMLButtonElement>;
  onPointerUp: PointerEventHandler<HTMLButtonElement>;
  onLostPointerCapture: PointerEventHandler<HTMLButtonElement>;
};

export type ApplauseGestureController = {
  cancel: () => void;
  cancelPointer: (pointerId: number) => void;
  endKey: (key: KeyboardInput['key']) => void;
  endPointer: (pointerId: number) => void;
  movePointer: (input: { clientX: number; clientY: number; pointerId: number }) => void;
  startKey: (input: { elapsedMs?: number; key: KeyboardInput['key'] }) => void;
  startPointer: (input: {
    clientX: number;
    clientY: number;
    elapsedMs?: number;
    pointerId: number;
    pointerType: string;
    target?: HTMLButtonElement;
  }) => void;
};

function isActivationKey(key: string): key is KeyboardInput['key'] {
  return key === 'Enter' || key === ' ';
}

function isPrimaryPointerButton(button: number | undefined, pointerType: string | undefined): boolean {
  return button === undefined
    || button === 0
    || (pointerType === 'touch' && button === -1);
}

function stopModeForState(state: ApplauseHoldState): StopMode {
  return state === 'active' ? 'flush' : 'cancel';
}

function tryVibrate(durationMs: number, input: ActiveInput | undefined): void {
  if (input?.kind !== 'pointer' || input.pointerType !== 'touch') return;
  try {
    navigator.vibrate?.(durationMs);
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Haptics are optional; a frame or WebView whose vibrate() refuses by throwing must never interrupt the gesture.
  } catch {
    // Haptics are best-effort and never affect the gesture.
  }
}

function resolveAuthorization(
  authorize: () => boolean | Promise<boolean>,
  onSettled: (authorized: boolean) => void,
): void {
  try {
    const result = authorize();
    if (typeof result === 'boolean') {
      onSettled(result);
      return;
    }
    void runPromise(Effect.match(awaitPort(result), {
      onSuccess: onSettled,
      onFailure: () => onSettled(false),
    }));
  } catch {
    onSettled(false);
  }
}

export function useApplauseLongPress({
  authorize,
  characterId,
  disabled,
  onAccepted,
  onLongPressStart,
  onLongPressStop,
  onQuotaInspect,
  ownerId,
  quotaExhausted,
  store,
  triggerRef,
}: UseApplauseLongPressOptions): {
  controller: ApplauseGestureController;
  handlers: ApplauseLongPressHandlers;
  holdState: ApplauseHoldState;
} {
  const [holdState, setHoldState] = useState<ApplauseHoldState>('idle');
  const stateRef = useRef<ApplauseHoldState>('idle');
  const inputRef = useRef<ActiveInput | undefined>(undefined);
  const activationTimer = useTimerSlot();
  const tickTimer = useTimerSlot();
  const suppressTimer = useTimerSlot();
  const suppressClickRef = useRef(false);
  const sessionIdRef = useRef<number | undefined>(undefined);
  const generatedRef = useRef(0);
  const limitRef = useRef(LONG_PRESS_LIMIT);
  const startedAtMonoRef = useRef(0);
  const authorizationIntentRef = useRef<AuthorizationIntent | undefined>(undefined);
  const quotaIntentRef = useRef<QuotaIntent | undefined>(undefined);
  const quotaUnsubscribeRef = useRef<(() => void) | undefined>(undefined);
  const globalUnsubscribeRef = useRef<(() => void) | undefined>(undefined);
  const initialNoticeIdRef = useRef<number | undefined>(undefined);
  const mountedRef = useRef(true);
  const stopGestureRef = useRef<(mode: StopMode, locked: boolean, completed?: boolean) => void>(
    () => undefined,
  );
  const tickRef = useRef<() => void>(() => undefined);

  const updateState = useCallback((next: ApplauseHoldState) => {
    stateRef.current = next;
    setHoldState(next);
  }, []);

  const clearActivationTimer = useCallback(() => {
    activationTimer.clear();
  }, [activationTimer]);

  const clearTickTimer = useCallback(() => {
    tickTimer.clear();
  }, [tickTimer]);

  const clearSuppressTimer = useCallback(() => {
    suppressTimer.clear();
  }, [suppressTimer]);

  const suppressNextClick = useCallback((fallbackMs = 1000) => {
    suppressClickRef.current = true;
    suppressTimer.arm(fallbackMs, () => {
      suppressClickRef.current = false;
    });
  }, [suppressTimer]);

  const detachStoreObservers = useCallback(() => {
    quotaUnsubscribeRef.current?.();
    quotaUnsubscribeRef.current = undefined;
    globalUnsubscribeRef.current?.();
    globalUnsubscribeRef.current = undefined;
  }, []);

  const releasePointerCapture = useCallback(() => {
    const input = inputRef.current;
    if (input?.kind !== 'pointer') return;
    try {
      if (input.target?.hasPointerCapture(input.pointerId)) {
        input.target.releasePointerCapture(input.pointerId);
      }
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- releasePointerCapture throws NotFoundError once the pointer is gone or the node detached, which is the released state we want.
    } catch {
      // The node may already be detached or the browser may have canceled it.
    }
  }, []);

  const applySessionUpdate = useCallback((update: ApplauseLongPressUpdate | null) => {
    if (!update || update.id !== sessionIdRef.current) return false;
    generatedRef.current = update.generated;
    limitRef.current = update.limit;
    return update.generated >= update.limit;
  }, []);

  const stopGesture = useCallback((
    mode: StopMode,
    locked: boolean,
    completed = false,
  ) => {
    const previousState = stateRef.current;
    const nextState = locked && completed ? 'complete' : 'idle';
    stateRef.current = nextState;
    authorizationIntentRef.current = undefined;
    clearActivationTimer();
    clearTickTimer();
    releasePointerCapture();
    detachStoreObservers();
    const sessionId = sessionIdRef.current;
    sessionIdRef.current = undefined;
    if (sessionId !== undefined) {
      if (mode === 'flush') store.endLongPress(sessionId);
      else store.cancelLongPress(sessionId);
      onLongPressStop(completed);
    }
    if (completed) tryVibrate(18, inputRef.current);
    generatedRef.current = 0;
    limitRef.current = LONG_PRESS_LIMIT;
    if (locked) {
      suppressNextClick(1000);
      updateState(nextState);
    } else {
      if (previousState !== 'idle') suppressNextClick(1000);
      else suppressClickRef.current = false;
      inputRef.current = undefined;
      updateState('idle');
    }
  }, [
    clearActivationTimer,
    clearTickTimer,
    detachStoreObservers,
    onLongPressStop,
    releasePointerCapture,
    store,
    suppressNextClick,
    updateState,
  ]);
  useLayoutEffect(() => {
    stopGestureRef.current = stopGesture;
  }, [stopGesture]);

  const completeIfNeeded = useCallback((update: ApplauseLongPressUpdate | null) => {
    if (!applySessionUpdate(update)) return false;
    stopGesture('flush', true, true);
    return true;
  }, [applySessionUpdate, stopGesture]);

  const observeQuota = useCallback(() => {
    const sessionId = sessionIdRef.current;
    if (sessionId === undefined) return;
    const quota = store.getQuotaSnapshot(characterId);
    if (
      quota.baseRemaining === undefined
      && quota.character?.baseRemaining === undefined
    ) return;
    const update = store.shrinkLongPressLimit(sessionId);
    if (!applySessionUpdate(update)) return;
    // addLongPress synchronously publishes quota. Defer completion so the
    // accepted tick reaches the UI before its own observer can stop the same
    // session and be overwritten by onAccepted.
    queueMicrotask(() => {
      if (
        update
        && update.id === sessionIdRef.current
        && generatedRef.current >= limitRef.current
      ) {
        stopGestureRef.current('flush', true, true);
      }
    });
  }, [applySessionUpdate, characterId, store]);

  const attachStoreObservers = useCallback(() => {
    detachStoreObservers();
    initialNoticeIdRef.current = store.getGlobalSnapshot().notice?.id;
    quotaUnsubscribeRef.current = store.subscribeQuota(observeQuota);
    globalUnsubscribeRef.current = store.subscribeGlobal(() => {
      const global = store.getGlobalSnapshot();
      const newNotice = global.notice?.id !== undefined
        && global.notice.id !== initialNoticeIdRef.current;
      if (global.writeDisabled || newNotice) {
        stopGestureRef.current('cancel', true);
      }
    });
  }, [detachStoreObservers, observeQuota, store]);

  const scheduleTick = useCallback(() => {
    clearTickTimer();
    const generated = generatedRef.current;
    const nextDeadline = startedAtMonoRef.current + generated * LONG_PRESS_INTERVAL_MS;
    const delay = Math.max(0, nextDeadline - store.getMonoNow());
    tickTimer.arm(delay, () => {
      tickRef.current();
    });
  }, [clearTickTimer, store, tickTimer]);

  const tick = useCallback(() => {
    const sessionId = sessionIdRef.current;
    if (stateRef.current !== 'active' || sessionId === undefined) return;
    const elapsed = Math.max(0, store.getMonoNow() - startedAtMonoRef.current);
    const target = Math.min(
      limitRef.current,
      LONG_PRESS_LIMIT,
      1 + Math.floor(elapsed / LONG_PRESS_INTERVAL_MS),
    );
    const requested = Math.max(0, target - generatedRef.current);
    if (requested > 0) {
      const update = store.addLongPress(sessionId, requested);
      if (!update) {
        stopGestureRef.current('cancel', true);
        return;
      }
      applySessionUpdate(update);
      if (update.accepted > 0) onAccepted(update.accepted, true);
      if (update.generated >= update.limit) {
        stopGestureRef.current('flush', true, true);
        return;
      }
    }
    scheduleTick();
  }, [applySessionUpdate, onAccepted, scheduleTick, store]);

  useLayoutEffect(() => {
    tickRef.current = tick;
  }, [tick]);

  const settleQuotaIntent = useCallback((intent: QuotaIntent) => {
    const sessionId = intent.sessionId;
    if (sessionId === undefined) return;
    let update: ApplauseLongPressUpdate | null = null;
    if (intent.result?.state === 'available') update = store.shrinkLongPressLimit(sessionId);
    store.releaseLongPressQuota(sessionId, intent.result?.state !== 'available');
    if (!mountedRef.current || sessionId !== sessionIdRef.current) return;
    if (completeIfNeeded(update)) return;
    observeQuota();
  }, [completeIfNeeded, observeQuota, store]);

  const beginQuotaIntent = useCallback(() => {
    const intent: QuotaIntent = { settled: false };
    quotaIntentRef.current = intent;
    void runPromise(Effect.map(awaitPort(store.prefetchQuota(characterId)), (result) => {
      intent.result = result;
      intent.settled = true;
      settleQuotaIntent(intent);
    }));
  }, [characterId, settleQuotaIntent, store]);

  const activateLongPress = useCallback(() => {
    if (stateRef.current !== 'arming' || disabled || quotaExhausted) return;
    const authorization = authorizationIntentRef.current;
    if (!authorization?.settled) {
      if (authorization) authorization.activationDue = true;
      return;
    }
    if (!authorization.authorized) return;
    const intent = quotaIntentRef.current;
    const session = store.beginLongPress(characterId, Boolean(intent && !intent.settled));
    if (!session) {
      stopGesture('cancel', true);
      return;
    }
    sessionIdRef.current = session.id;
    generatedRef.current = session.generated;
    limitRef.current = session.limit;
    startedAtMonoRef.current = store.getMonoNow();
    if (intent) intent.sessionId = session.id;

    if (intent?.settled) {
      if (intent.result?.state === 'available') {
        applySessionUpdate(store.shrinkLongPressLimit(session.id));
      }
      store.releaseLongPressQuota(session.id);
    }

    const input = inputRef.current;
    if (input?.kind === 'pointer') {
      try {
        input.target?.setPointerCapture(input.pointerId);
      // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- setPointerCapture throws NotFoundError when the pointer ended before authorization settled; capture only adds drift tolerance.
      } catch {
        // Pointer capture is a drift-tolerance enhancement, not a requirement.
      }
    }
    updateState('active');
    const first = store.addLongPress(session.id, 1);
    if (!first || first.accepted === 0) {
      stopGesture('cancel', true);
      return;
    }
    applySessionUpdate(first);
    onAccepted(first.accepted, true);
    onLongPressStart();
    tryVibrate(10, input);
    observeQuota();
    if (sessionIdRef.current === session.id) scheduleTick();
  }, [
    applySessionUpdate,
    characterId,
    disabled,
    observeQuota,
    onAccepted,
    onLongPressStart,
    scheduleTick,
    stopGesture,
    store,
    updateState,
    quotaExhausted,
  ]);

  const activateShortPress = useCallback(() => {
    authorizationIntentRef.current = undefined;
    clearActivationTimer();
    detachStoreObservers();
    const accepted = store.applaud(characterId);
    if (accepted) onAccepted(1, false);
    inputRef.current = undefined;
    updateState('idle');
  }, [
    characterId,
    clearActivationTimer,
    detachStoreObservers,
    onAccepted,
    store,
    updateState,
  ]);

  const settleAuthorization = useCallback((
    intent: AuthorizationIntent,
    authorized: boolean,
  ) => {
    if (
      !mountedRef.current
      || authorizationIntentRef.current !== intent
      || intent.settled
    ) return;
    intent.settled = true;
    intent.authorized = authorized;
    if (!authorized || disabled || quotaExhausted || stateRef.current !== 'arming') {
      stopGesture('cancel', true);
      return;
    }

    // Auth may resolve asynchronously on the first interaction after a full
    // refresh. Preserve the original gesture state, then attach store work
    // only after the session key has been bound.
    beginQuotaIntent();
    attachStoreObservers();
    if (intent.phase === 'released') {
      activateShortPress();
    } else if (intent.activationDue) {
      activateLongPress();
    }
  }, [
    activateLongPress,
    activateShortPress,
    attachStoreObservers,
    beginQuotaIntent,
    disabled,
    quotaExhausted,
    stopGesture,
  ]);

  const startIntent = useCallback((input: ActiveInput, elapsedMs = 0) => {
    if (disabled || quotaExhausted || stateRef.current !== 'idle') return;
    claimApplauseLongPress(ownerId);
    clearSuppressTimer();
    suppressClickRef.current = false;
    inputRef.current = input;
    const activationAlreadyDue = elapsedMs >= LONG_PRESS_DELAY_MS;
    const intent: AuthorizationIntent = {
      activationDue: activationAlreadyDue,
      authorized: false,
      phase: 'pressing',
      settled: false,
    };
    authorizationIntentRef.current = intent;
    updateState('arming');
    if (!activationAlreadyDue) {
      activationTimer.arm(LONG_PRESS_DELAY_MS - elapsedMs, activateLongPress);
    }

    // Resolve from the original input boundary. First-party buttons invoke
    // this synchronously; embed commands intentionally rely on the later
    // in-frame Discord button for Storage Access user activation.
    resolveAuthorization(authorize, (authorized) => {
      settleAuthorization(intent, authorized);
    });
  }, [
    activateLongPress,
    authorize,
    clearSuppressTimer,
    disabled,
    ownerId,
    quotaExhausted,
    settleAuthorization,
    updateState,
  ]);

  const requestShortPress = useCallback(() => {
    clearActivationTimer();
    const intent = authorizationIntentRef.current;
    if (intent && !intent.settled) {
      intent.phase = 'released';
      // pointerup commits the short press even when session discovery is still
      // pending. Non-hover pointers emit pointerleave after pointerup, so the
      // physical input must no longer remain eligible for leave cancellation.
      inputRef.current = undefined;
      return;
    }
    if (intent?.authorized) activateShortPress();
    else stopGesture('cancel', true);
  }, [activateShortPress, clearActivationTimer, stopGesture]);

  const releaseInput = useCallback(() => {
    suppressNextClick();
    if (stateRef.current === 'arming') requestShortPress();
    else if (stateRef.current === 'active') stopGesture('flush', false);
    else {
      inputRef.current = undefined;
      updateState('idle');
    }
  }, [requestShortPress, stopGesture, suppressNextClick, updateState]);

  const startPointer = useCallback((input: {
    clientX: number;
    clientY: number;
    elapsedMs?: number;
    pointerId: number;
    pointerType: string;
    target?: HTMLButtonElement;
  }) => {
    if (quotaExhausted) {
      if (!input.target) {
        inputRef.current = {
          kind: 'pointer',
          originX: input.clientX,
          originY: input.clientY,
          pointerId: input.pointerId,
          pointerType: input.pointerType,
        };
      }
      return;
    }
    startIntent({
      kind: 'pointer',
      originX: input.clientX,
      originY: input.clientY,
      pointerId: input.pointerId,
      pointerType: input.pointerType,
      ...(input.target ? { target: input.target } : {}),
    }, input.elapsedMs);
  }, [quotaExhausted, startIntent]);

  const movePointer = useCallback((input: {
    clientX: number;
    clientY: number;
    pointerId: number;
  }) => {
    const active = inputRef.current;
    if (
      active?.kind !== 'pointer'
      || active.pointerId !== input.pointerId
      || stateRef.current !== 'arming'
    ) return;
    if (!exceedsApplausePressSlop(input.clientX - active.originX, input.clientY - active.originY, document)) return;
    suppressNextClick(1000);
    stopGesture('cancel', false);
  }, [stopGesture, suppressNextClick]);

  const endPointer = useCallback((pointerId: number) => {
    const input = inputRef.current;
    if (input?.kind !== 'pointer' || input.pointerId !== pointerId) return;
    if (quotaExhausted && stateRef.current === 'idle') {
      inputRef.current = undefined;
      onQuotaInspect();
      return;
    }
    releaseInput();
  }, [onQuotaInspect, quotaExhausted, releaseInput]);

  const cancelPointer = useCallback((pointerId: number) => {
    const input = inputRef.current;
    if (input?.kind !== 'pointer' || input.pointerId !== pointerId) return;
    stopGesture(stopModeForState(stateRef.current), false);
  }, [stopGesture]);

  const startKey = useCallback((input: {
    elapsedMs?: number;
    key: KeyboardInput['key'];
  }) => {
    if (quotaExhausted) {
      inputRef.current = { kind: 'keyboard', key: input.key };
      return;
    }
    startIntent({ kind: 'keyboard', key: input.key }, input.elapsedMs);
  }, [quotaExhausted, startIntent]);

  const endKey = useCallback((key: KeyboardInput['key']) => {
    const input = inputRef.current;
    if (input?.kind !== 'keyboard' || input.key !== key) return;
    if (quotaExhausted && stateRef.current === 'idle') {
      inputRef.current = undefined;
      onQuotaInspect();
      return;
    }
    releaseInput();
  }, [onQuotaInspect, quotaExhausted, releaseInput]);

  const cancel = useCallback(() => {
    if (stateRef.current === 'idle') {
      inputRef.current = undefined;
      return;
    }
    stopGesture(stopModeForState(stateRef.current), true);
  }, [stopGesture]);

  useEffect(() => {
    const stopCurrentGesture = (locked: boolean) => {
      if (stateRef.current === 'idle') return;
      stopGestureRef.current(stopModeForState(stateRef.current), locked);
    };
    const stopCompetingGesture = (locked: boolean) => {
      if (authorizationIntentRef.current?.phase === 'released') return;
      stopCurrentGesture(locked);
    };
    const onClaim = (event: Event) => {
      const detail = (event as CustomEvent<ApplauseLongPressClaimDetail>).detail;
      if (detail?.ownerId === ownerId || stateRef.current === 'idle') return;
      stopCompetingGesture(true);
    };
    const onDocumentPointerDown = (event: PointerEvent) => {
      if (stateRef.current === 'idle' || event.composedPath().includes(triggerRef.current as EventTarget)) {
        return;
      }
      stopCompetingGesture(true);
    };
    const onDocumentKeyDown = (event: KeyboardEvent) => {
      if (stateRef.current === 'idle') return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        stopCurrentGesture(true);
        return;
      }
      if (
        isActivationKey(event.key)
        && event.target !== triggerRef.current
        && !event.repeat
      ) {
        stopCompetingGesture(true);
      }
    };
    const onBlur = () => {
      if (stateRef.current !== 'idle') {
        stopCurrentGesture(false);
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden' && stateRef.current !== 'idle') {
        stopCurrentGesture(false);
      }
    };
    const onPageHide = () => {
      if (stateRef.current !== 'idle') {
        stopCurrentGesture(false);
      }
    };
    document.addEventListener(APPLAUSE_LONG_PRESS_CLAIM_EVENT, onClaim);
    document.addEventListener('pointerdown', onDocumentPointerDown, true);
    document.addEventListener('keydown', onDocumentKeyDown, true);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('blur', onBlur);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener(APPLAUSE_LONG_PRESS_CLAIM_EVENT, onClaim);
      document.removeEventListener('pointerdown', onDocumentPointerDown, true);
      document.removeEventListener('keydown', onDocumentKeyDown, true);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [ownerId, triggerRef]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const sessionId = sessionIdRef.current;
      stateRef.current = 'idle';
      inputRef.current = undefined;
      clearActivationTimer();
      clearTickTimer();
      clearSuppressTimer();
      suppressClickRef.current = false;
      detachStoreObservers();
      releasePointerCapture();
      authorizationIntentRef.current = undefined;
      quotaIntentRef.current = undefined;
      generatedRef.current = 0;
      limitRef.current = LONG_PRESS_LIMIT;
      initialNoticeIdRef.current = undefined;
      if (sessionId !== undefined) store.endLongPress(sessionId);
      sessionIdRef.current = undefined;
    };
  }, [
    characterId,
    clearActivationTimer,
    clearSuppressTimer,
    clearTickTimer,
    detachStoreObservers,
    releasePointerCapture,
    store,
  ]);

  const onPointerDown: PointerEventHandler<HTMLButtonElement> = useCallback((event) => {
    if (
      !isPrimaryPointerButton(event.button, event.pointerType)
      || event.isPrimary === false
    ) return;
    event.stopPropagation();
    startPointer({
      clientX: event.clientX,
      clientY: event.clientY,
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      target: event.currentTarget,
    });
  }, [startPointer]);

  const onPointerUp: PointerEventHandler<HTMLButtonElement> = useCallback((event) => {
    event.stopPropagation();
    endPointer(event.pointerId);
  }, [endPointer]);

  const onPointerCancel: PointerEventHandler<HTMLButtonElement> = useCallback((event) => {
    event.stopPropagation();
    cancelPointer(event.pointerId);
  }, [cancelPointer]);

  const onLostPointerCapture: PointerEventHandler<HTMLButtonElement> = useCallback((event) => {
    const input = inputRef.current;
    if (
      input?.kind === 'pointer'
      && input.pointerId === event.pointerId
      && stateRef.current === 'active'
    ) {
      stopGesture('flush', false);
    }
  }, [stopGesture]);

  const onPointerLeave: PointerEventHandler<HTMLButtonElement> = useCallback((event) => {
    const input = inputRef.current;
    if (
      input?.kind === 'pointer'
      && input.pointerId === event.pointerId
      && stateRef.current === 'arming'
    ) {
      suppressNextClick(1000);
      stopGesture('cancel', false);
    }
  }, [stopGesture, suppressNextClick]);

  const onPointerMove: PointerEventHandler<HTMLButtonElement> = useCallback((event) => {
    movePointer({
      clientX: event.clientX,
      clientY: event.clientY,
      pointerId: event.pointerId,
    });
  }, [movePointer]);

  const onKeyDown: KeyboardEventHandler<HTMLButtonElement> = useCallback((event) => {
    if (!isActivationKey(event.key)) {
      if (event.key === 'Escape' && stateRef.current !== 'idle') {
        event.preventDefault();
        event.stopPropagation();
        stopGesture(stopModeForState(stateRef.current), true);
      }
      return;
    }
    if (quotaExhausted) {
      event.stopPropagation();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    startKey({ key: event.key });
  }, [quotaExhausted, startKey, stopGesture]);

  const onKeyUp: KeyboardEventHandler<HTMLButtonElement> = useCallback((event) => {
    if (!isActivationKey(event.key)) return;
    if (quotaExhausted) {
      event.stopPropagation();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    endKey(event.key);
  }, [endKey, quotaExhausted]);

  const onClick: MouseEventHandler<HTMLButtonElement> = useCallback((event) => {
    event.preventDefault();
    event.stopPropagation();
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      clearSuppressTimer();
      return;
    }
    if (stateRef.current !== 'idle') return;
    if (quotaExhausted) {
      onQuotaInspect();
      return;
    }
    const accept = (authorized: boolean) => {
      if (!authorized || !mountedRef.current || stateRef.current !== 'idle') return;
      void store.prefetchQuota(characterId);
      if (store.applaud(characterId)) onAccepted(1, false);
    };
    resolveAuthorization(authorize, accept);
  }, [
    authorize,
    characterId,
    clearSuppressTimer,
    onAccepted,
    onQuotaInspect,
    quotaExhausted,
    store,
  ]);

  const onContextMenu: MouseEventHandler<HTMLButtonElement> = useCallback((event) => {
    const input = inputRef.current;
    if (stateRef.current === 'idle' || input?.kind !== 'pointer' || input.pointerType === 'mouse') {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  }, []);

  const onMouseDown: MouseEventHandler<HTMLButtonElement> = useCallback((event) => {
    event.stopPropagation();
  }, []);

  const onDragStart: DragEventHandler<HTMLButtonElement> = useCallback((event) => {
    if (stateRef.current === 'idle') return;
    event.preventDefault();
    event.stopPropagation();
  }, []);

  const controller = useMemo<ApplauseGestureController>(() => ({
    cancel,
    cancelPointer,
    endKey,
    endPointer,
    movePointer,
    startKey,
    startPointer,
  }), [
    cancel,
    cancelPointer,
    endKey,
    endPointer,
    movePointer,
    startKey,
    startPointer,
  ]);

  return {
    controller,
    holdState,
    handlers: {
      onClick,
      onContextMenu,
      onDragStart,
      onKeyDown,
      onKeyUp,
      onLostPointerCapture,
      onMouseDown,
      onPointerCancel,
      onPointerDown,
      onPointerLeave,
      onPointerMove,
      onPointerUp,
    },
  };
}
