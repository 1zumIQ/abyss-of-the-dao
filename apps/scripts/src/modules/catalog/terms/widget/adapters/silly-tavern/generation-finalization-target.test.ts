import { describe, expect, it, jest } from '@jest/globals';
import { resolveGenerationFinalizationTarget } from './generation-finalization-target';

describe('generation finalization target resolver', () => {
  it('resolves SillyTavern chat.length as an end-exclusive hint', () => {
    const roots = new Map([[1, 'message-1']]);
    const resolveRoot = jest.fn((messageId: number) => roots.get(messageId));

    expect(resolveGenerationFinalizationTarget({
      signal: { messageIdHint: 2 },
      activeMessageId: 1,
      resolveRoot,
    })).toEqual({
      messageId: 1,
      root: 'message-1',
      source: 'end-exclusive-hint',
    });
    expect(resolveRoot).toHaveBeenNthCalledWith(1, 2);
    expect(resolveRoot).toHaveBeenNthCalledWith(2, 1);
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

  it('prefers a live exact target when an adjacent active id is stale', () => {
    const roots = new Map([
      [1, 'stale-message'],
      [2, 'exact-message'],
    ]);

    expect(resolveGenerationFinalizationTarget({
      signal: { messageIdHint: 2 },
      activeMessageId: 1,
      resolveRoot: (messageId) => roots.get(messageId),
    })).toEqual({
      messageId: 2,
      root: 'exact-message',
      source: 'event-hint',
    });
  });

  it('uses the active stream only when the host hint is absent or invalid', () => {
    const roots = new Map([[3, 'active-message']]);

    expect(resolveGenerationFinalizationTarget({
      signal: {},
      activeMessageId: 3,
      resolveRoot: (messageId) => roots.get(messageId),
    })).toEqual({
      messageId: 3,
      root: 'active-message',
      source: 'active-stream',
    });
  });

  it('does not recover a stale active id after a positive host hint misses', () => {
    const roots = new Map([[1, 'stale-message']]);

    expect(resolveGenerationFinalizationTarget({
      signal: { messageIdHint: 4 },
      activeMessageId: 1,
      resolveRoot: (messageId) => roots.get(messageId),
    })).toBeUndefined();
  });

  it('fails closed when no candidate resolves to a live message root', () => {
    expect(resolveGenerationFinalizationTarget({
      signal: { messageIdHint: 9 },
      activeMessageId: 8,
      resolveRoot: () => undefined,
    })).toBeUndefined();
  });
});
