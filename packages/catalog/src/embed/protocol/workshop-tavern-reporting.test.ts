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
  it('round-trips only a bounded, versioned consent signal', () => {
    const encoded = workshopTavernReportingMessageCodec.encode(consent);
    expect(workshopTavernReportingMessageCodec.decode(encoded).data).toEqual(consent);
    expect(workshopTavernFrameMessageCodec.safeDecode(encoded).success).toBe(false);
    expect(workshopTavernHostMessageCodec.safeDecode(encoded).success).toBe(false);
  });

  it('rejects future versions, malformed identities and unrelated sources', () => {
    const valid = workshopTavernReportingMessageCodec.encode(consent);
    expect(workshopTavernReportingMessageCodec.safeDecode({ ...valid, schemaVersion: 2 }).success).toBe(false);
    expect(workshopTavernReportingMessageCodec.safeDecode({
      ...valid,
      data: { ...consent, sessionNonce: 'too short' },
    }).success).toBe(false);
    expect(workshopTavernReportingMessageCodec.safeDecode({
      ...valid,
      data: { ...consent, source: 'foreign' },
    }).success).toBe(false);
  });
});
