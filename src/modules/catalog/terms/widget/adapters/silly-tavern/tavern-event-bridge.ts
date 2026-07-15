import type { TavernBridge } from './scan-eligibility';

export type Stop = () => void;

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
  onMoreMessagesLoaded(listener: () => void): Stop;
  dispose(): void;
};

/**
 * Thin Tavern event subscription adapter.
 * Owns event wiring only — no DOM reads and no highlight decisions.
 */
export function createTavernEventBridge(bridge: TavernBridge | undefined): StreamEventBridge {
  const stops = new Set<Stop>();

  const subscribe = (
    eventKey: string,
    listener: (...args: unknown[]) => void,
    priority: 'normal' | 'first' = 'normal',
  ): Stop => {
    const subscribeToEvent = priority === 'first' && typeof bridge?.eventMakeFirst === 'function'
      ? bridge.eventMakeFirst
      : bridge?.eventOn;
    if (typeof subscribeToEvent !== 'function' || !bridge?.tavern_events) {
      return () => {};
    }

    const eventName = bridge.tavern_events[eventKey];
    if (typeof eventName !== 'string') {
      return () => {};
    }

    const result = subscribeToEvent.call(bridge, eventName, listener);
    if (result && typeof result.stop === 'function') {
      const stop = () => {
        if (!stops.delete(stop)) {
          return;
        }
        result.stop?.();
      };
      stops.add(stop);
      return stop;
    }

    return () => {};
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
    onMoreMessagesLoaded(listener) {
      return subscribe('MORE_MESSAGES_LOADED', () => {
        listener();
      });
    },
    dispose() {
      for (const stop of [...stops]) {
        stop();
      }
    },
  };
}

export function normalizeMessageIdArg(value: unknown): number | undefined {
  if (typeof value !== 'number' && typeof value !== 'string') {
    return undefined;
  }

  const messageId = typeof value === 'number' ? value : Number.parseInt(value, 10);
  return Number.isFinite(messageId) ? messageId : undefined;
}
