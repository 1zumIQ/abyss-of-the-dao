import { describe, expect, it } from '@jest/globals';
import {
  PUBLISHED_VERSION_KEYS,
  type PublishedVersionKey,
} from '@daoyuan/catalog/versioning';
import {
  DAOYUAN_APPLAUSE_EMBED_LEGACY_MESSAGE_VERSION,
  DAOYUAN_APPLAUSE_EMBED_MESSAGE_VERSION,
  createApplauseEmbedActionMessage,
  createApplauseEmbedErrorMessage,
  createApplauseEmbedReadyMessage,
  createApplauseEmbedStateMessage,
  createApplauseEmbedSurfaceMessage,
  createApplauseHostAnchorMessage,
  createApplauseHostDismissMessage,
  createApplauseHostGestureMessage,
  createApplauseHostReleaseMessage,
  decodeApplauseEmbedMessage,
  decodeApplauseHostMessage,
  encodeApplauseEmbedMessage,
  encodeApplauseHostMessage,
  isApplauseEmbedMessage,
  isApplauseHostMessage,
  type ApplauseEmbedAnchor,
  type ApplauseEmbedTarget,
  type ApplauseHostMessage,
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

function isAllowedVersion(version: string): boolean {
  return PUBLISHED_VERSION_KEYS.includes(version as PublishedVersionKey);
}

function decodeHost(value: unknown): ApplauseHostMessage | null {
  return decodeApplauseHostMessage(value, isAllowedVersion);
}

function legacyMessage<T extends object>(message: T): T & {
  version: typeof DAOYUAN_APPLAUSE_EMBED_LEGACY_MESSAGE_VERSION;
} {
  return {
    ...message,
    version: DAOYUAN_APPLAUSE_EMBED_LEGACY_MESSAGE_VERSION,
  };
}

describe('applause embed messages', () => {
  it('writes only current envelopes and normalizes all host command variants', () => {
    const messages = [
      createApplauseHostGestureMessage(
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
      ),
      createApplauseHostGestureMessage(
        channelId,
        ownerId,
        revision,
        anchor,
        { kind: 'pointer-move', clientX: 52, clientY: 61, pointerId: 1 },
      ),
      createApplauseHostAnchorMessage(channelId, ownerId, revision, anchor),
      createApplauseHostDismissMessage(channelId, ownerId, revision),
      createApplauseHostReleaseMessage(channelId, ownerId, revision),
    ];

    for (const message of messages) {
      const encoded = encodeApplauseHostMessage(message);
      expect(encoded).toEqual({
        schemaVersion: DAOYUAN_APPLAUSE_EMBED_MESSAGE_VERSION,
        data: message,
      });
      expect(decodeHost(encoded)).toEqual(message);
    }
  });

  it('writes only current envelopes and normalizes all iframe event variants', () => {
    const messages = [
      createApplauseEmbedReadyMessage(channelId),
      createApplauseEmbedStateMessage(channelId, ownerId, revision, {
        busy: false,
        disabled: false,
        holdState: 'idle',
      }),
      createApplauseEmbedActionMessage(channelId, ownerId, revision, 2, true),
      createApplauseEmbedSurfaceMessage(channelId, ownerId, revision, 'feedback'),
      createApplauseEmbedErrorMessage(channelId, ownerId, revision, '点赞失败'),
    ];

    for (const message of messages) {
      const encoded = encodeApplauseEmbedMessage(message);
      expect(encoded).toEqual({
        schemaVersion: DAOYUAN_APPLAUSE_EMBED_MESSAGE_VERSION,
        data: message,
      });
      expect(decodeApplauseEmbedMessage(encoded)).toEqual(message);
    }
  });

  it('reads legacy flat v2 messages and strips additive fields while normalizing', () => {
    const hostMessage = createApplauseHostGestureMessage(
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
    const embedMessage = createApplauseEmbedStateMessage(
      channelId,
      ownerId,
      revision,
      { busy: false, disabled: false, holdState: 'idle' },
    );

    expect(decodeHost({
      ...legacyMessage(hostMessage),
      futureRootField: true,
      payload: { ...hostMessage.payload, futurePayloadField: true },
    })).toEqual(hostMessage);
    expect(decodeApplauseEmbedMessage({
      ...legacyMessage(embedMessage),
      futureRootField: true,
      payload: { ...embedMessage.payload, futurePayloadField: true },
    })).toEqual(embedMessage);

    const current = encodeApplauseEmbedMessage(embedMessage);
    expect(decodeApplauseEmbedMessage({
      ...current,
      futureEnvelopeField: true,
      data: { ...current.data, futureDataField: true },
    })).toEqual(embedMessage);
  });

  it('rejects future envelopes, unknown sources, and malformed message invariants', () => {
    const hostStart = createApplauseHostGestureMessage(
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
    );
    const embedState = createApplauseEmbedStateMessage(channelId, ownerId, revision, {
      busy: false,
      disabled: false,
      holdState: 'idle',
    });

    expect(decodeHost({
      schemaVersion: DAOYUAN_APPLAUSE_EMBED_MESSAGE_VERSION + 1,
      data: hostStart,
    })).toBeNull();
    expect(decodeApplauseEmbedMessage({
      schemaVersion: DAOYUAN_APPLAUSE_EMBED_MESSAGE_VERSION + 1,
      data: embedState,
    })).toBeNull();
    expect(isApplauseEmbedMessage({
      ...legacyMessage(createApplauseEmbedReadyMessage(channelId)),
      source: 'evil',
    })).toBe(false);
    expect(isApplauseHostMessage({
      ...legacyMessage(hostStart),
      payload: {
        ...hostStart.payload,
        intent: { ...hostStart.payload.intent, elapsedMs: -1 },
      },
    }, isAllowedVersion)).toBe(false);
    expect(isApplauseHostMessage({
      ...legacyMessage(hostStart),
      payload: {
        anchor,
        intent: { kind: 'pointer-end', pointerId: 1 },
        target,
      },
    }, isAllowedVersion)).toBe(false);
    expect(isApplauseEmbedMessage({
      ...legacyMessage(embedState),
      payload: {
        busy: false,
        disabled: false,
        holdState: 'unknown',
      },
    })).toBe(false);
  });
});
