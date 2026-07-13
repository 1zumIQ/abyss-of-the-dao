import { describe, expect, it } from '@jest/globals';
import {
  createApplauseEmbedActionMessage,
  createApplauseEmbedErrorMessage,
  createApplauseEmbedFeedbackMessage,
  createApplauseEmbedOverlayMessage,
  createApplauseEmbedReadyMessage,
  createApplauseEmbedStateMessage,
  isApplauseEmbedMessage,
} from './applause-embed-messages';

describe('applause embed messages', () => {
  it('creates and validates the headless control protocol', () => {
    const ready = createApplauseEmbedReadyMessage('instance-1');
    const state = createApplauseEmbedStateMessage('instance-1', {
      busy: false,
      count: 64,
      countText: '64',
      disabled: false,
      displayState: 'confirmed',
      holdState: 'idle',
    });
    const action = createApplauseEmbedActionMessage('instance-1', 2, true);
    const feedback = createApplauseEmbedFeedbackMessage('instance-1', {
      badge: { state: 'failed' },
      continuous: false,
      currentText: '+1',
      direction: 'up',
      open: true,
      quota: { limit: 200, remaining: 199, state: 'authoritative' },
      revision: 1,
    });
    const overlay = createApplauseEmbedOverlayMessage('instance-1', true);
    const error = createApplauseEmbedErrorMessage('instance-1', 'missing character');

    for (const message of [ready, state, action, feedback, overlay, error]) {
      expect(isApplauseEmbedMessage(message)).toBe(true);
    }
    expect(state.payload.count).toBe(64);
    expect(action.payload).toEqual({ count: 2, continuous: true });
    expect(feedback.payload.presentation?.currentText).toBe('+1');
  });

  it('rejects spoofed or malformed messages', () => {
    expect(isApplauseEmbedMessage({
      source: 'evil',
      type: 'ready',
      version: 1,
      instanceId: 'instance-1',
    })).toBe(false);
    expect(isApplauseEmbedMessage({
      source: 'daoyuan-applause-embed',
      type: 'state',
      version: 1,
      instanceId: 'instance-1',
      payload: {
        busy: false,
        count: -1,
        countText: '-1',
        disabled: false,
        displayState: 'confirmed',
        holdState: 'idle',
      },
    })).toBe(false);
    expect(isApplauseEmbedMessage({
      source: 'daoyuan-applause-embed',
      type: 'action',
      version: 1,
      instanceId: 'instance-1',
      payload: { count: 0, continuous: false },
    })).toBe(false);
    expect(isApplauseEmbedMessage({
      source: 'daoyuan-applause-embed',
      type: 'feedback',
      version: 1,
      instanceId: 'instance-1',
      payload: {
        presentation: {
          badge: { state: 'ranked', tier: 'rank-admin', rank: 1 },
          continuous: false,
          currentText: '+1',
          direction: 'up',
          open: true,
          quota: { limit: 200, remaining: 201, state: 'authoritative' },
          revision: 1,
        },
      },
    })).toBe(false);
    expect(isApplauseEmbedMessage({
      source: 'daoyuan-applause-embed',
      type: 'error',
      version: 1,
      instanceId: 'instance-1',
      payload: { message: 'x', extra: 'reject' },
    })).toBe(false);
  });
});
