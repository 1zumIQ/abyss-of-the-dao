import {
  subscribeHostEvent,
  type HostEventPriority,
  type HostOperationScope,
  type TavernHelperHost,
} from '@daoyuan/tavern-runtime/host-operations';

type Stop = () => void;

export type GenerationEndedSignal = {
  /** Host-provided value only; controller-side root validation is required. */
  messageIdHint?: number;
};

export type StreamEventBridge = {
  onToken(listener: () => void): Stop;
  /**
   * Host started a new generation (e.g. SillyTavern `GENERATION_STARTED`).
   * Dry-run starts must not invoke the listener.
   */
  onGenerationStarted(listener: () => void): Stop;
  onEnded(listener: (signal: GenerationEndedSignal) => void): Stop;
  onStopped(listener: () => void): Stop;
  onMessageInvalidated(listener: (messageId: number) => void): Stop;
  onChatChanged(listener: () => void): Stop;
  onMoreMessagesLoaded(listener: () => void): Stop;
};

/**
 * Thin Tavern event subscription adapter.
 * Owns event wiring only — no DOM reads and no highlight decisions. Every
 * subscription is an operation under `scope`, so ending it unsubscribes all.
 */
export function createTavernEventBridge(
  scope: HostOperationScope,
  tavernHelper: TavernHelperHost,
): StreamEventBridge {
  const subscribe = (
    eventKey: string,
    listener: (...args: unknown[]) => void,
    priority: HostEventPriority = 'normal',
  ): Stop => {
    if (scope.ended) {
      return () => {};
    }
    const subscription = scope.child(eventKey);
    subscribeHostEvent(subscription, tavernHelper.events(priority), eventKey, listener);
    return () => {
      subscription.end();
    };
  };

  return {
    onToken(listener) {
      return subscribe('STREAM_TOKEN_RECEIVED', () => {
        listener();
      });
    },
    onGenerationStarted(listener) {
      // ST emits (type, option, dryRun). Dry runs must not re-open streaming.
      return subscribe('GENERATION_STARTED', (...args: unknown[]) => {
        if (args[2] === true) {
          return;
        }
        listener();
      });
    },
    onEnded(listener) {
      return subscribe('GENERATION_ENDED', (messageId) => {
        listener({ messageIdHint: normalizeMessageIdArg(messageId) });
      }, 'first');
    },
    onStopped(listener) {
      return subscribe('GENERATION_STOPPED', () => {
        listener();
      });
    },
    onMessageInvalidated(listener) {
      const stopRendered = subscribe('CHARACTER_MESSAGE_RENDERED', (messageId) => {
        const normalized = normalizeMessageIdArg(messageId);
        if (normalized !== undefined) {
          listener(normalized);
        }
      });
      const stopUpdated = subscribe('MESSAGE_UPDATED', (messageId) => {
        const normalized = normalizeMessageIdArg(messageId);
        if (normalized !== undefined) {
          listener(normalized);
        }
      });
      const stopEdited = subscribe('MESSAGE_EDITED', (messageId) => {
        const normalized = normalizeMessageIdArg(messageId);
        if (normalized !== undefined) {
          listener(normalized);
        }
      });
      const stopSwiped = subscribe('MESSAGE_SWIPED', (messageId) => {
        const normalized = normalizeMessageIdArg(messageId);
        if (normalized !== undefined) {
          listener(normalized);
        }
      });

      const stop: Stop = () => {
        stopRendered();
        stopUpdated();
        stopEdited();
        stopSwiped();
      };
      return stop;
    },
    onChatChanged(listener) {
      return subscribe('CHAT_CHANGED', listener);
    },
    onMoreMessagesLoaded(listener) {
      return subscribe('MORE_MESSAGES_LOADED', () => {
        listener();
      });
    },
  };
}

function normalizeMessageIdArg(value: unknown): number | undefined {
  if (typeof value !== 'number' && typeof value !== 'string') {
    return undefined;
  }

  const messageId = typeof value === 'number' ? value : Number.parseInt(value, 10);
  return Number.isFinite(messageId) ? messageId : undefined;
}
