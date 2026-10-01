import { describe, expect, it } from 'vitest';

import {
  WORKSHOP_TAVERN_REPORTING_MESSAGE_SOURCE,
  workshopTavernReportingMessageCodec,
} from './workshop-tavern-reporting';
import { workshopTavernFrameMessageCodec, workshopTavernHostMessageCodec } from './workshop-tavern';

const consent = {
  source: WORKSHOP_TAVERN_REPORTING_MESSAGE_SOURCE,
  type: 'consent' as const,
  connectionActionId: 'connect_abcdefgh12345678',
  channelId: 'channel_abcdefgh12345678',
  sessionNonce: 'session_abcdefgh12345678',
  enabled: true,
};

describe('Workshop Tavern reporting consent protocol', () => {
  it.each([true, false])('decodes %s consent without admitting it to the business protocol', (enabled) => {
    const signal = { schemaVersion: 1, data: { ...consent, enabled } };
    expect(workshopTavernReportingMessageCodec.decode(signal).data).toEqual(signal.data);
    expect(workshopTavernFrameMessageCodec.safeDecode(signal).success).toBe(false);
    expect(workshopTavernHostMessageCodec.safeDecode(signal).success).toBe(false);
  });

  it.each([
    { label: 'connection identity', data: { connectionActionId: 'short' } },
    { label: 'channel identity', data: { channelId: 'short' } },
    { label: 'session identity', data: { sessionNonce: 'too short' } },
    { label: 'source', data: { source: 'foreign' } },
    { label: 'message type', data: { type: 'ready' } },
    { label: 'non-boolean consent', data: { enabled: 'true' } },
  ])('rejects an invalid $label in the control message', ({ data }) => {
    expect(workshopTavernReportingMessageCodec.safeDecode({
      schemaVersion: 1,
      data: { ...consent, ...data },
    }).success).toBe(false);
  });
});
