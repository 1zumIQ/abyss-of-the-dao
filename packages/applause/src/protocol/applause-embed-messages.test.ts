import { describe, expect, it } from 'vitest';
import {
  PUBLISHED_VERSION_KEYS,
  type PublishedVersionKey,
} from '@daoyuan/content/versioning';
import {
  DAOYUAN_APPLAUSE_EMBED_MESSAGE_SOURCE,
  DAOYUAN_APPLAUSE_EMBED_MESSAGE_VERSION,
  createApplauseEmbedMessage,
  createApplauseEmbedReadyMessage,
  createApplauseHostMessage,
  decodeApplauseEmbedMessage,
  decodeApplauseHostMessage,
  encodeApplauseEmbedMessage,
  encodeApplauseHostMessage,
  type ApplauseEmbedAnchor,
  type ApplauseEmbedTarget,
  type ApplauseHostMessage,
} from './applause-embed-messages';

const channelId = 'channel-1234567890';
const ownerId = 'owner-123456';
const revision = 3;
const owner = { channelId, ownerId, revision };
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

// Fixed flat v2 inputs remain independent of the current message creators.
const frozenHostGesture = {
  version: 2,
  channelId: 'channel-1234567890',
  ownerId: 'owner-123456',
  revision: 3,
  source: 'daoyuan-applause-host',
  type: 'gesture',
  payload: {
    anchor: { height: 40, left: 20, top: 30, width: 120 },
    intent: {
      kind: 'pointer-start', clientX: 50, clientY: 60,
      elapsedMs: 0, pointerId: 1, pointerType: 'mouse',
    },
    target: { characterId: 2, label: '为林若悠点赞', version: 'v52' },
  },
};
const frozenEmbedState = {
  version: 2,
  channelId: 'channel-1234567890',
  ownerId: 'owner-123456',
  revision: 3,
  source: 'daoyuan-applause-embed',
  type: 'state',
  payload: { busy: false, disabled: false, holdState: 'idle' },
};

describe('applause embed messages', () => {
  it('writes only current envelopes and normalizes all host command variants', () => {
    const messages = [
      createApplauseHostMessage(owner, {
        type: 'gesture',
        payload: {
          anchor,
          intent: {
            kind: 'pointer-start',
            clientX: 50,
            clientY: 60,
            elapsedMs: 0,
            pointerId: 1,
            pointerType: 'mouse',
          },
          target,
        },
      }),
      createApplauseHostMessage(owner, {
        type: 'gesture',
        payload: {
          anchor,
          intent: { kind: 'pointer-move', clientX: 52, clientY: 61, pointerId: 1 },
        },
      }),
      createApplauseHostMessage(owner, { type: 'anchor', payload: anchor }),
      createApplauseHostMessage(owner, { type: 'dismiss' }),
      createApplauseHostMessage(owner, { type: 'release' }),
    ];

    const moveWithUndefinedTarget = createApplauseHostMessage(owner, {
      type: 'gesture',
      payload: {
        anchor,
        intent: { kind: 'pointer-move', clientX: 52, clientY: 61, pointerId: 1 },
        target: undefined,
      },
    });
    expect(moveWithUndefinedTarget.type === 'gesture'
      && 'target' in moveWithUndefinedTarget.payload).toBe(false);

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
      createApplauseEmbedMessage(owner, {
        type: 'state',
        payload: { busy: false, disabled: false, holdState: 'idle' },
      }),
      createApplauseEmbedMessage(owner, { type: 'action', payload: { count: 2, continuous: true } }),
      createApplauseEmbedMessage(owner, { type: 'surface', payload: { surface: 'feedback' } }),
      createApplauseEmbedMessage(owner, {
        type: 'error',
        payload: { code: 'action-error', message: '点赞失败' },
      }),
      createApplauseEmbedMessage(owner, {
        type: 'error',
        payload: { code: 'applause-unconfirmed', message: 'Applause could not be confirmed', retryable: false },
      }),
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
    expect(decodeHost({
      ...frozenHostGesture,
      futureRootField: true,
      payload: { ...frozenHostGesture.payload, futurePayloadField: true },
    })).toEqual({
      channelId, ownerId, revision,
      source: 'daoyuan-applause-host',
      type: 'gesture',
      payload: frozenHostGesture.payload,
    });
    expect(decodeApplauseEmbedMessage({
      ...frozenEmbedState,
      futureRootField: true,
      payload: { ...frozenEmbedState.payload, futurePayloadField: true },
    })).toEqual({
      channelId, ownerId, revision,
      source: 'daoyuan-applause-embed',
      type: 'state',
      payload: frozenEmbedState.payload,
    });

    const embedMessage = createApplauseEmbedMessage(owner, {
      type: 'state',
      payload: { busy: false, disabled: false, holdState: 'idle' },
    });
    const current = encodeApplauseEmbedMessage(embedMessage);
    expect(decodeApplauseEmbedMessage({
      ...current,
      futureEnvelopeField: true,
      data: { ...current.data, futureDataField: true },
    })).toEqual(embedMessage);
  });

  it('rejects future envelopes, unknown sources, and malformed message invariants', () => {
    expect(decodeHost(frozenEmbedState)).toBeNull();
    expect(decodeApplauseEmbedMessage(frozenHostGesture)).toBeNull();
    expect(decodeHost({
      schemaVersion: DAOYUAN_APPLAUSE_EMBED_MESSAGE_VERSION + 1,
      data: frozenHostGesture,
    })).toBeNull();
    expect(decodeApplauseEmbedMessage({
      schemaVersion: DAOYUAN_APPLAUSE_EMBED_MESSAGE_VERSION + 1,
      data: frozenEmbedState,
    })).toBeNull();
    expect(decodeHost({
      ...frozenHostGesture,
      schemaVersion: DAOYUAN_APPLAUSE_EMBED_MESSAGE_VERSION + 1,
    })).toBeNull();
    expect(decodeApplauseEmbedMessage({
      version: 2,
      channelId,
      source: 'evil',
      type: 'ready',
    })).toBeNull();
    expect(decodeHost({
      ...frozenHostGesture,
      payload: {
        ...frozenHostGesture.payload,
        intent: { ...frozenHostGesture.payload.intent, elapsedMs: -1 },
      },
    })).toBeNull();
    expect(decodeHost({
      ...frozenHostGesture,
      payload: {
        anchor,
        intent: { kind: 'pointer-end', pointerId: 1 },
        target,
      },
    })).toBeNull();
    expect(decodeApplauseEmbedMessage({
      ...frozenEmbedState,
      payload: {
        busy: false,
        disabled: false,
        holdState: 'unknown',
      },
    })).toBeNull();
  });

  it('reads frozen shipped flat v2 and envelope v3 message bytes', () => {
    // Frozen bytes of the shipped flat v2 writers and current v3 envelope
    // writers; each decode normalizes onto the same message body
    // (schema-evolution.md §7.2).
    const frozenHostLegacyBytes = '{"version":2,"channelId":"channel-1234567890","source":"daoyuan-applause-host","type":"anchor","ownerId":"owner-123456","revision":3,"payload":{"height":40,"left":20,"top":30,"width":120}}';
    const frozenEmbedLegacyBytes = '{"version":2,"channelId":"channel-1234567890","source":"daoyuan-applause-embed","type":"ready"}';
    const frozenHostEnvelopeBytes = '{"schemaVersion":3,"data":{"channelId":"channel-1234567890","source":"daoyuan-applause-host","type":"anchor","ownerId":"owner-123456","revision":3,"payload":{"height":40,"left":20,"top":30,"width":120}}}';
    const frozenEmbedEnvelopeBytes = '{"schemaVersion":3,"data":{"channelId":"channel-1234567890","source":"daoyuan-applause-embed","type":"state","ownerId":"owner-123456","revision":3,"payload":{"busy":false,"disabled":false,"holdState":"idle"}}}';
    const anchor = { height: 40, left: 20, top: 30, width: 120 };

    expect(decodeHost(JSON.parse(frozenHostLegacyBytes))).toEqual({
      channelId,
      source: 'daoyuan-applause-host',
      type: 'anchor',
      ownerId,
      revision,
      payload: anchor,
    });
    expect(decodeApplauseEmbedMessage(JSON.parse(frozenEmbedLegacyBytes))).toEqual({
      channelId,
      source: DAOYUAN_APPLAUSE_EMBED_MESSAGE_SOURCE,
      type: 'ready',
    });
    expect(decodeHost(JSON.parse(frozenHostEnvelopeBytes))).toEqual({
      channelId,
      source: 'daoyuan-applause-host',
      type: 'anchor',
      ownerId,
      revision,
      payload: anchor,
    });
    expect(decodeApplauseEmbedMessage(JSON.parse(frozenEmbedEnvelopeBytes))).toEqual({
      channelId,
      source: DAOYUAN_APPLAUSE_EMBED_MESSAGE_SOURCE,
      type: 'state',
      ownerId,
      revision,
      payload: { busy: false, disabled: false, holdState: 'idle' },
    });
  });
});
