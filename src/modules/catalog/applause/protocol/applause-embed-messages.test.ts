import { describe, expect, it } from '@jest/globals';
import {
  PUBLISHED_VERSION_KEYS,
  type PublishedVersionKey,
} from '@/modules/catalog/versioning';
import {
  createApplauseEmbedActionMessage,
  createApplauseEmbedErrorMessage,
  createApplauseEmbedReadyMessage,
  createApplauseEmbedStateMessage,
  createApplauseEmbedSurfaceMessage,
  createApplauseHostAnchorMessage,
  createApplauseHostDismissMessage,
  createApplauseHostGestureMessage,
  createApplauseHostReleaseMessage,
  isApplauseEmbedMessage,
  isApplauseHostMessage,
  type ApplauseEmbedAnchor,
  type ApplauseEmbedTarget,
} from './applause-embed-messages';

const channelId = 'channel-1234567890';
const ownerId = 'owner-123456';
const revision = 3;
const anchor: ApplauseEmbedAnchor = { height: 40, left: 20, top: 30, width: 120 };
const target: ApplauseEmbedTarget = {
  characterId: 2,
  label: '为林若悠点赞',
  version: 'v52',
};

function isPublishedHostMessage(value: unknown): boolean {
  return isApplauseHostMessage(
    value,
    (version) => PUBLISHED_VERSION_KEYS.includes(version as PublishedVersionKey),
  );
}

describe('applause embed messages', () => {
  it('creates and validates the host command protocol', () => {
    const start = createApplauseHostGestureMessage(
      channelId,
      ownerId,
      revision,
      anchor,
      {
        kind: 'pointer-start',
        clientX: 50,
        clientY: 60,
        elapsedMs: 0,
        pointerId: 1,
        pointerType: 'mouse',
      },
      target,
    );
    const move = createApplauseHostGestureMessage(
      channelId,
      ownerId,
      revision,
      anchor,
      { kind: 'pointer-move', clientX: 52, clientY: 61, pointerId: 1 },
    );
    const anchorMessage = createApplauseHostAnchorMessage(
      channelId,
      ownerId,
      revision,
      anchor,
    );
    const dismiss = createApplauseHostDismissMessage(channelId, ownerId, revision);
    const release = createApplauseHostReleaseMessage(channelId, ownerId, revision);

    for (const message of [start, move, anchorMessage, dismiss, release]) {
      expect(isPublishedHostMessage(message)).toBe(true);
    }
    expect(start.payload.target).toEqual(target);
    expect(move.payload.target).toBeUndefined();
  });

  it('creates and validates the iframe event protocol', () => {
    const ready = createApplauseEmbedReadyMessage(channelId);
    const state = createApplauseEmbedStateMessage(channelId, ownerId, revision, {
      busy: false,
      disabled: false,
      holdState: 'idle',
    });
    const action = createApplauseEmbedActionMessage(
      channelId,
      ownerId,
      revision,
      2,
      true,
    );
    const surface = createApplauseEmbedSurfaceMessage(
      channelId,
      ownerId,
      revision,
      'feedback',
    );
    const error = createApplauseEmbedErrorMessage(
      channelId,
      ownerId,
      revision,
      '点赞失败',
    );

    for (const message of [ready, state, action, surface, error]) {
      expect(isApplauseEmbedMessage(message)).toBe(true);
    }
    expect(state.payload).toEqual({ busy: false, disabled: false, holdState: 'idle' });
    expect(action.payload).toEqual({ count: 2, continuous: true });
    expect(surface.payload.surface).toBe('feedback');
    expect(error.payload.code).toBe('action-error');
  });

  it('rejects spoofed, stale-shaped, and malformed messages', () => {
    expect(isApplauseEmbedMessage({
      channelId,
      source: 'evil',
      type: 'ready',
      version: 2,
    })).toBe(false);
    expect(isPublishedHostMessage({
      ...createApplauseHostGestureMessage(
        channelId,
        ownerId,
        revision,
        anchor,
        {
          kind: 'pointer-start',
          clientX: 1,
          clientY: 1,
          elapsedMs: 0,
          pointerId: 1,
          pointerType: 'mouse',
        },
        target,
      ),
      extra: true,
    })).toBe(false);
    expect(isPublishedHostMessage(createApplauseHostGestureMessage(
      channelId,
      ownerId,
      revision,
      anchor,
      { kind: 'pointer-end', pointerId: 1 },
      target,
    ))).toBe(false);
    expect(isPublishedHostMessage({
      ...createApplauseHostGestureMessage(
        channelId,
        ownerId,
        revision,
        anchor,
        {
          kind: 'pointer-start',
          clientX: 1,
          clientY: 1,
          elapsedMs: 0,
          pointerId: 1,
          pointerType: 'mouse',
        },
        target,
      ),
      payload: {
        anchor,
        intent: {
          kind: 'pointer-start',
          clientX: 1,
          clientY: 1,
          elapsedMs: -1,
          pointerId: 1,
          pointerType: 'mouse',
        },
        target,
      },
    })).toBe(false);
    expect(isApplauseEmbedMessage({
      ...createApplauseEmbedStateMessage(channelId, ownerId, revision, {
        busy: false,
        disabled: false,
        holdState: 'idle',
      }),
      payload: {
        busy: false,
        count: -1,
        disabled: false,
        holdState: 'idle',
      },
    })).toBe(false);
  });
});
