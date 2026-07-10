import { describe, expect, it, jest } from '@jest/globals';
import { resolveGenerationFinalizationTarget } from './generation-finalization-target';

describe('generation finalization target resolver', () => {
  it('prefers the active stream when SillyTavern emits an end-exclusive chat.length hint', () => {
    const roots = new Map([[1, 'message-1']]);
    const resolveRoot = jest.fn((messageId: number) => roots.get(messageId));

    expect(resolveGenerationFinalizationTarget({
      signal: { messageIdHint: 2 },
      activeMessageId: 1,
      resolveRoot,
    })).toEqual({
      messageId: 1,
      root: 'message-1',
      source: 'active-stream',
    });
    expect(resolveRoot).toHaveBeenCalledTimes(1);
  });

  it('accepts an exact event hint when it resolves to a live message', () => {
    const roots = new Map([[4, 'message-4']]);

    expect(resolveGenerationFinalizationTarget({
      signal: { messageIdHint: 4 },
      resolveRoot: (messageId) => roots.get(messageId),
    })).toEqual({
      messageId: 4,
      root: 'message-4',
      source: 'event-hint',
    });
  });

  it('recovers an end-exclusive hint without relying on latest-root fallback', () => {
    const roots = new Map([[4, 'message-4']]);

    expect(resolveGenerationFinalizationTarget({
      signal: { messageIdHint: 5 },
      resolveRoot: (messageId) => roots.get(messageId),
    })).toEqual({
      messageId: 4,
      root: 'message-4',
      source: 'end-exclusive-hint',
    });
  });

  it('does not let an unrelated stale active id override an exact host target', () => {
    const roots = new Map([
      [1, 'stale-message'],
      [4, 'current-message'],
    ]);

    expect(resolveGenerationFinalizationTarget({
      signal: { messageIdHint: 4 },
      activeMessageId: 1,
      resolveRoot: (messageId) => roots.get(messageId),
    })).toEqual({
      messageId: 4,
      root: 'current-message',
      source: 'event-hint',
    });
  });

  it('fails closed when no candidate resolves to a live message root', () => {
    expect(resolveGenerationFinalizationTarget({
      signal: { messageIdHint: 9 },
      activeMessageId: 8,
      resolveRoot: () => undefined,
    })).toBeUndefined();
  });
});
