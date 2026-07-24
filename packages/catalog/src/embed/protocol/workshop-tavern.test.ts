import { describe, expect, it } from 'vitest';

import {
  WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
  WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
  WORKSHOP_TAVERN_PROTOCOL_SCHEMA_VERSION,
  workshopTavernFrameMessageCodec,
  workshopTavernHostMessageCodec,
} from './workshop-tavern';

const channelId = 'channel_0123456789';
const sessionNonce = 'session_0123456789';

describe('Workshop Tavern protocol codecs', () => {
  it('round-trips current declarative messages', () => {
    const encoded = workshopTavernFrameMessageCodec.encode({
      source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
      channelId,
      sessionNonce,
      type: 'capture-snapshot',
      actionId: 'action_0123456789',
    });

    expect(encoded.schemaVersion).toBe(WORKSHOP_TAVERN_PROTOCOL_SCHEMA_VERSION);
    expect(workshopTavernFrameMessageCodec.decode(encoded)).toEqual(encoded);
  });

  it('fails closed on future versions and arbitrary RPC fields', () => {
    expect(workshopTavernFrameMessageCodec.safeDecode({
      schemaVersion: WORKSHOP_TAVERN_PROTOCOL_SCHEMA_VERSION + 1,
      data: {
        source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
        channelId,
        sessionNonce,
        type: 'capture-snapshot',
        actionId: 'action_0123456789',
      },
    }).success).toBe(false);

    expect(workshopTavernFrameMessageCodec.safeDecode({
      schemaVersion: WORKSHOP_TAVERN_PROTOCOL_SCHEMA_VERSION,
      data: {
        source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
        channelId,
        sessionNonce,
        type: 'capture-snapshot',
        actionId: 'action_0123456789',
        javascript: 'alert(1)',
      },
    }).success).toBe(false);
  });

  it('accepts artifact bytes only as bounded transferable arrays', () => {
    const result = workshopTavernFrameMessageCodec.safeDecode({
      schemaVersion: WORKSHOP_TAVERN_PROTOCOL_SCHEMA_VERSION,
      data: {
        source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
        channelId,
        sessionNonce,
        type: 'prepare-apply',
        actionId: 'action_0123456789',
        plan: {},
        artifacts: [{
          release: {},
          releaseDocumentBytes: new ArrayBuffer(4),
          artifactBytes: new ArrayBuffer(4),
        }],
      },
    });

    expect(result.success).toBe(false);
  });

  it('migrates v1 messages and writes only the current envelope', () => {
    const historicalFrame = {
      schemaVersion: 1,
      data: {
        source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
        channelId,
        sessionNonce,
        type: 'capture-snapshot',
        actionId: 'action_0123456789',
      },
    } as const;
    const historicalFailure = {
      schemaVersion: 1,
      data: {
        source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
        channelId,
        sessionNonce,
        type: 'failure',
        actionId: 'action_0123456789',
        code: 'host-incompatible',
        partial: false,
      },
    } as const;

    expect(workshopTavernFrameMessageCodec.decode(historicalFrame))
      .toMatchObject({ schemaVersion: WORKSHOP_TAVERN_PROTOCOL_SCHEMA_VERSION });
    expect(workshopTavernHostMessageCodec.decode(historicalFailure)).toEqual({
      schemaVersion: WORKSHOP_TAVERN_PROTOCOL_SCHEMA_VERSION,
      data: historicalFailure.data,
    });
  });

  it('carries only bounded stage and field diagnostics', () => {
    const encoded = workshopTavernHostMessageCodec.encode({
      source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
      channelId,
      sessionNonce,
      type: 'failure',
      actionId: 'action_0123456789',
      code: 'host-incompatible',
      partial: false,
      diagnostic: {
        stage: 'content-projection',
        field: 'worldbook-entry.strategy.keys-secondary.logic',
      },
    });

    expect(workshopTavernHostMessageCodec.decode(encoded)).toEqual(encoded);
    expect(workshopTavernHostMessageCodec.safeDecode({
      ...encoded,
      data: {
        ...encoded.data,
        diagnostic: {
          stage: 'content-projection',
          field: 'worldbook-entry.strategy.keys-secondary.logic',
          content: 'private worldbook body',
        },
      },
    }).success).toBe(false);
  });
});
