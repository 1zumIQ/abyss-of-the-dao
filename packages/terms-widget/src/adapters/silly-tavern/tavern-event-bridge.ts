import {
  subscribeHostEvent,
  type HostEventPriority,
  type HostOperationScope,
  type TavernHelperHost,
} from '@daoyuan/tavern-runtime/host-operations';

import { readHostMessageId } from './scan-eligibility';

type Stop = () => void;

const MESSAGE_INVALIDATION_EVENTS = ['CHARACTER_MESSAGE_RENDERED', 'MESSAGE_UPDATED', 'MESSAGE_EDITED', 'MESSAGE_SWIPED'] as const;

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
        listener({ messageIdHint: readHostMessageId(messageId) });
      }, 'first');
    },
    onStopped(listener) {
      return subscribe('GENERATION_STOPPED', () => {
        listener();
      });
    },
    onMessageInvalidated(listener) {
      const stops = MESSAGE_INVALIDATION_EVENTS.map((event) => subscribe(event, (messageId) => {
        const normalized = readHostMessageId(messageId);
        if (normalized !== undefined) listener(normalized);
      }));
      return () => { for (const stop of stops) stop(); };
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
