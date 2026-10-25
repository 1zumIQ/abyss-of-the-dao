'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from 'react';
import {
  APPLAUSE_SURFACE_DISMISS_EVENT,
} from '@/modules/catalog/applause/client/auth-events';
import {
  useApplauseCharacterConsumer,
  useApplauseStore,
} from '@/modules/catalog/applause/client/ApplauseProvider';
import type {
  ApplauseActionFailure,
  ApplauseActionFailureKey,
  ApplauseWriteRef,
} from '@/modules/catalog/applause/client/client-store-contract';
import type { ApplauseFeedbackPresentation } from '@/modules/catalog/applause/client/feedback-presentation';
import {
  createApplauseEmbedMessage,
  createApplauseEmbedReadyMessage,
  decodeApplauseHostMessage,
  encodeApplauseEmbedMessage,
  type ApplauseEmbedAnchor,
  type ApplauseEmbedGestureIntent,
  type ApplauseEmbedMessage,
  type ApplauseEmbedSurface,
  type ApplauseEmbedTarget,
} from '@daoyuan/content/applause/protocol';
import {
  ApplauseControl,
  type ApplauseControlState,
  type ApplauseTriggerRenderState,
  type ApplauseGestureController,
} from '@/modules/catalog/applause/ui';
import { useAuth } from '@/modules/auth/client';

type ActiveOwner = {
  anchor: ApplauseEmbedAnchor;
  ownerId: string;
  revision: number;
  target: ApplauseEmbedTarget;
};

type QueuedGestureSequence = {
  active: ActiveOwner;
  intents: ApplauseEmbedGestureIntent[];
};

const CHANNEL_PATTERN = /^[a-z0-9_-]{16,128}$/i;

/** The interactions whose accepted applause for one character joined one write. */
type WriteOwners = {
  sequence: number;
  owners: Map<string, ActiveOwner>;
};

const RETAINED_WRITES_PER_CHARACTER = 16;

function recordWriteOwner(
  byCharacter: Map<number, WriteOwners[]>,
  owner: ActiveOwner,
  sequence: number,
): void {
  const characterId = owner.target.characterId;
  const writes = byCharacter.get(characterId) ?? [];
  let write = writes.at(-1);
  if (write?.sequence !== sequence) {
    write = { sequence, owners: new Map() };
    writes.push(write);
    if (writes.length > RETAINED_WRITES_PER_CHARACTER) writes.shift();
  }
  write.owners.set(`${owner.ownerId}:${owner.revision}`, owner);
  byCharacter.set(characterId, writes);
}

/**
 * The owners of a failed write. Applause left over from a partly sent batch
 * joins a later write, so a write without its own record belongs to the
 * latest earlier one.
 */
function writeOwners(
  byCharacter: Map<number, WriteOwners[]>,
  { characterId, sequence }: ApplauseWriteRef,
): Iterable<ActiveOwner> {
  const writes = byCharacter.get(characterId) ?? [];
  for (let index = writes.length - 1; index >= 0; index -= 1) {
    if (writes[index].sequence <= sequence) return writes[index].owners.values();
  }
  return [];
}

/**
 * Public host error codes for applause actions that did not complete. Ranking
 * read notices are not action results and stay inside the iframe.
 */
const ACTION_ERRORS: Record<ApplauseActionFailureKey, Readonly<{
  code: string;
  retryable: boolean;
}>> = {
  applauseFailed: { code: 'applause-failed', retryable: true },
  // The applause may already be counted; trying again could count it twice.
  applauseUnconfirmed: { code: 'applause-unconfirmed', retryable: false },
  applauseTooFast: { code: 'rate-limited', retryable: true },
  dailyApplauseExhausted: { code: 'quota-exhausted', retryable: false },
  characterDailyApplauseExhausted: { code: 'quota-exhausted', retryable: false },
};

export function ApplauseEmbedClient({
  publishedVersionKeys,
}: {
  publishedVersionKeys: readonly string[];
}) {
  const channelId = useSyncExternalStore(
    subscribeToChannel,
    () => readChannelId() ?? '',
    () => '',
  );
  const { dismissPrompt } = useAuth();
  const parentOriginRef = useRef<string | undefined>(undefined);
  /** The interaction that last applauded each character, for results that settle later. */
  const store = useApplauseStore();
  const writeOwnersRef = useRef(new Map<number, WriteOwners[]>());
  const activeRef = useRef<ActiveOwner | undefined>(undefined);
  const controllerRef = useRef<ApplauseGestureController | undefined>(undefined);
  const queuedGestureRef = useRef<QueuedGestureSequence | undefined>(undefined);
  const queuedGestureClearTimerRef = useRef<number | undefined>(undefined);
  const lastSurfaceRef = useRef<ApplauseEmbedSurface>('closed');
  const feedbackOpenRef = useRef(false);
  const [active, setActive] = useState<ActiveOwner | undefined>(undefined);
  const [surface, setSurface] = useState<ApplauseEmbedSurface>('closed');
  const isAllowedVersion = useCallback(
    (version: string) => publishedVersionKeys.includes(version),
    [publishedVersionKeys],
  );

  useApplauseCharacterConsumer(active?.target.characterId ?? 0, Boolean(active));

  const post = useCallback((message: ApplauseEmbedMessage) => {
    if (!channelId || window.parent === window) return;
    window.parent.postMessage(
      encodeApplauseEmbedMessage(message),
      parentOriginRef.current ?? '*',
    );
  }, [channelId]);

  const publishForActive = useCallback((
    body: Parameters<typeof createApplauseEmbedMessage>[1],
  ) => {
    const current = activeRef.current;
    if (!current) return;
    post(createApplauseEmbedMessage({
      channelId,
      ownerId: current.ownerId,
      revision: current.revision,
    }, body));
  }, [channelId, post]);

  const publishSurface = useCallback((nextSurface: ApplauseEmbedSurface) => {
    if (lastSurfaceRef.current === nextSurface) return;
    lastSurfaceRef.current = nextSurface;
    setSurface(nextSurface);
    publishForActive({ type: 'surface', payload: { surface: nextSurface } });
  }, [publishForActive]);

  const clearQueuedGesture = useCallback(() => {
    if (queuedGestureClearTimerRef.current !== undefined) {
      window.clearTimeout(queuedGestureClearTimerRef.current);
      queuedGestureClearTimerRef.current = undefined;
    }
    queuedGestureRef.current = undefined;
  }, []);

  const dismissSurface = useCallback(() => {
    controllerRef.current?.cancel();
    clearQueuedGesture();
    dismissPrompt();
    document.dispatchEvent(new CustomEvent('daoyuan:applause-feedback-close'));
    feedbackOpenRef.current = false;
    publishSurface('closed');
  }, [clearQueuedGesture, dismissPrompt, publishSurface]);

  const applyGesture = useCallback((intent: ApplauseEmbedGestureIntent): boolean => {
    const controller = controllerRef.current;
    if (!controller) return false;
    switch (intent.kind) {
      case 'pointer-start':
        controller.startPointer(intent);
        return true;
      case 'pointer-move':
        controller.movePointer(intent);
        return true;
      case 'pointer-end':
        controller.endPointer(intent.pointerId);
        return true;
      case 'pointer-cancel':
        controller.cancelPointer(intent.pointerId);
        return true;
      case 'key-start':
        controller.startKey(intent);
        return true;
      case 'key-end':
        controller.endKey(intent.key);
        return true;
    }
  }, []);

  const replaceActive = useCallback((next: ActiveOwner) => {
    const current = activeRef.current;
    if (
      current
      && (current.ownerId !== next.ownerId || current.revision !== next.revision)
    ) {
      controllerRef.current?.cancel();
      controllerRef.current = undefined;
      clearQueuedGesture();
      dismissPrompt();
      feedbackOpenRef.current = false;
      lastSurfaceRef.current = 'closed';
      setSurface('closed');
    }
    activeRef.current = next;
    setActive(next);
  }, [clearQueuedGesture, dismissPrompt]);

  useEffect(() => {
    if (!channelId) return undefined;
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.parent) return;
      const message = decodeApplauseHostMessage(event.data, isAllowedVersion);
      if (!message) return;
      if (message.channelId !== channelId) return;
      if (parentOriginRef.current && event.origin !== parentOriginRef.current) return;
      parentOriginRef.current = event.origin;

      if (message.type === 'gesture') {
        const current = activeRef.current;
        const target = message.payload.target ?? (
          current?.ownerId === message.ownerId && current.revision === message.revision
            ? current.target
            : undefined
        );
        if (!target) return;
        const next = {
          anchor: message.payload.anchor,
          ownerId: message.ownerId,
          revision: message.revision,
          target,
        } satisfies ActiveOwner;
        replaceActive(next);
        if (!applyGesture(message.payload.intent)) {
          queuedGestureRef.current = appendQueuedGesture(
            queuedGestureRef.current,
            next,
            message.payload.intent,
          );
        }
        return;
      }

      const current = activeRef.current;
      if (
        !current
        || current.ownerId !== message.ownerId
        || current.revision !== message.revision
      ) return;
      if (message.type === 'anchor') {
        replaceActive({ ...current, anchor: message.payload });
        return;
      }
      dismissSurface();
      if (message.type === 'release') {
        activeRef.current = undefined;
        clearQueuedGesture();
        setActive(undefined);
      }
    };

    window.addEventListener('message', onMessage);
    post(createApplauseEmbedReadyMessage(channelId));
    return () => window.removeEventListener('message', onMessage);
  }, [
    applyGesture,
    channelId,
    clearQueuedGesture,
    dismissSurface,
    isAllowedVersion,
    post,
    replaceActive,
  ]);

  useEffect(() => clearQueuedGesture, [clearQueuedGesture]);

  useEffect(() => {
    document.documentElement.dataset.embed = 'applause';
    const syncAuthSurface = () => {
      if (process.env.NODE_ENV !== 'production') {
        document.querySelectorAll<HTMLElement>('nextjs-portal').forEach((portal) => {
          portal.style.display = 'none';
        });
      }
      const authOpen = Boolean(
        document.querySelector('[data-daoyuan-auth-prompt][data-state="open"]'),
      );
      if (authOpen) publishSurface('auth');
      else if (lastSurfaceRef.current === 'auth') {
        publishSurface(feedbackOpenRef.current ? 'feedback' : 'closed');
      }
    };
    syncAuthSurface();
    const onSurfaceDismiss = () => dismissSurface();
    const observer = new MutationObserver(syncAuthSurface);
    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ['data-state'],
      childList: true,
      subtree: true,
    });
    document.addEventListener(APPLAUSE_SURFACE_DISMISS_EVENT, onSurfaceDismiss);
    return () => {
      observer.disconnect();
      document.removeEventListener(APPLAUSE_SURFACE_DISMISS_EVENT, onSurfaceDismiss);
      delete document.documentElement.dataset.embed;
    };
  }, [dismissSurface, publishSurface]);

  const handleControllerChange = useCallback((controller: ApplauseGestureController | null) => {
    controllerRef.current = controller ?? undefined;
    const queued = queuedGestureRef.current;
    const current = activeRef.current;
    if (
      !controller
      || !queued
      || !current
      || queued.active.ownerId !== current.ownerId
      || queued.active.revision !== current.revision
    ) return;
    for (const intent of queued.intents) applyGesture(intent);
    if (queuedGestureClearTimerRef.current !== undefined) {
      window.clearTimeout(queuedGestureClearTimerRef.current);
    }
    queuedGestureClearTimerRef.current = window.setTimeout(() => {
      queuedGestureClearTimerRef.current = undefined;
      if (queuedGestureRef.current === queued) queuedGestureRef.current = undefined;
    }, 0);
  }, [applyGesture]);

  const handleFeedbackPresentation = useCallback((
    presentation: ApplauseFeedbackPresentation | null,
  ) => {
    feedbackOpenRef.current = Boolean(presentation?.open);
    if (lastSurfaceRef.current !== 'auth') {
      publishSurface(presentation?.open ? 'feedback' : 'closed');
    }
  }, [publishSurface]);

  const handleState = useCallback((state: ApplauseControlState) => {
    publishForActive({ type: 'state', payload: state });
  }, [publishForActive]);

  const handleAction = useCallback((count: number, continuous: boolean) => {
    clearQueuedGesture();
    const current = activeRef.current;
    // A write settles later, possibly after this owner was released or replaced.
    if (current) {
      recordWriteOwner(writeOwnersRef.current, current, store.currentWriteSequence());
    }
    publishForActive({ type: 'action', payload: { count, continuous } });
  }, [clearQueuedGesture, publishForActive, store]);

  useEffect(() => store.subscribeActionFailures((failure: ApplauseActionFailure) => {
    const owners = new Map<string, ActiveOwner>();
    for (const write of failure.writes) {
      for (const owner of writeOwners(writeOwnersRef.current, write)) {
        owners.set(`${owner.ownerId}:${owner.revision}`, owner);
      }
    }
    // Each failure goes to the interactions whose applause it concerns.
    for (const owner of owners.values()) {
      post(createApplauseEmbedMessage({
        channelId,
        ownerId: owner.ownerId,
        revision: owner.revision,
      }, { type: 'error', payload: { ...ACTION_ERRORS[failure.messageKey], message: failure.message } }));
    }
  }), [channelId, post, store]);

  const renderTrigger = useCallback(({
    disabled,
    handlers,
    ownerId,
    triggerRef,
  }: ApplauseTriggerRenderState) => {
    return (
      <ApplauseContinuationTrigger
        anchor={activeRef.current?.anchor}
        disabled={disabled}
        enabled={surface === 'feedback'}
        handlers={handlers}
        ownerId={ownerId}
        triggerRef={triggerRef}
      />
    );
  }, [surface]);

  if (!channelId) return null;

  return (
    <main className="c-applause-embed" data-surface={surface}>
      {surface !== 'closed' ? (
        <ApplauseSurfaceBackdrop onDismiss={dismissSurface} />
      ) : null}
      {active ? (
        <ApplauseControl
          key={`${active.ownerId}:${active.revision}`}
          character={{ id: active.target.characterId, name: active.target.label }}
          announceFeedback={false}
          onAction={handleAction}
          onFeedbackPresentationChange={handleFeedbackPresentation}
          onGestureControllerChange={handleControllerChange}
          onStateChange={handleState}
          renderTrigger={renderTrigger}
        />
      ) : null}
    </main>
  );
}

function ApplauseSurfaceBackdrop({ onDismiss }: { onDismiss: () => void }) {
  return (
    <div
      className="c-applause-embed__backdrop"
      data-daoyuan-applause-backdrop=""
      aria-hidden="true"
      onPointerDown={onDismiss}
    />
  );
}

function ApplauseContinuationTrigger({
  anchor,
  disabled,
  enabled,
  handlers,
  ownerId,
  triggerRef,
}: {
  anchor: ApplauseEmbedAnchor | undefined;
  disabled: boolean;
  enabled: boolean;
  handlers: ApplauseTriggerRenderState['handlers'];
  ownerId: string;
  triggerRef: ApplauseTriggerRenderState['triggerRef'];
}) {
  const style = anchor ? {
    blockSize: `${anchor.height}px`,
    inlineSize: `${anchor.width}px`,
    insetBlockStart: `${anchor.top}px`,
    insetInlineStart: `${anchor.left}px`,
  } satisfies CSSProperties : undefined;

  return (
    <button
      {...handlers}
      ref={triggerRef}
      type="button"
      className="c-applause-embed__continuation-trigger"
      style={style}
      disabled={!enabled || disabled}
      tabIndex={-1}
      aria-hidden="true"
      data-applause-feedback-trigger={ownerId}
      data-daoyuan-applause-continuation-trigger=""
    />
  );
}

function readChannelId(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  const value = new URLSearchParams(window.location.hash.slice(1)).get('channel');
  return value && CHANNEL_PATTERN.test(value) ? value : undefined;
}

function appendQueuedGesture(
  queued: QueuedGestureSequence | undefined,
  active: ActiveOwner,
  intent: ApplauseEmbedGestureIntent,
): QueuedGestureSequence {
  if (
    !queued
    || queued.active.ownerId !== active.ownerId
    || queued.active.revision !== active.revision
  ) {
    return { active, intents: [intent] };
  }

  const intents = [...queued.intents];
  const previous = intents.at(-1);
  if (intent.kind === 'pointer-move' && previous?.kind === 'pointer-move') {
    intents[intents.length - 1] = intent;
  } else {
    intents.push(intent);
  }
  return { active, intents };
}

function subscribeToChannel(onStoreChange: () => void): () => void {
  window.addEventListener('hashchange', onStoreChange);
  return () => window.removeEventListener('hashchange', onStoreChange);
}
