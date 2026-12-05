import { describe, expect, it } from 'vitest';

import { workshopTavernFrameMessageCodec, workshopTavernHostMessageCodec } from './contracts';
import {
  workshopTavernConnectionRequestCodec,
  workshopTavernStartupFailureCodec,
} from './discovery';

const request = {
  schemaVersion: 1,
  data: {
    source: 'daoyuan-workshop-tavern-frame',
    type: 'request-connection',
    documentId: 'document_0123456789abcdef',
  },
} as const;

describe('Workshop Tavern connection discovery', () => {
  it('keeps the requesting document identity', () => {
    const decoded = workshopTavernConnectionRequestCodec.decode(request);
    expect(decoded.data.documentId).toBe(request.data.documentId);
    expect(workshopTavernConnectionRequestCodec.encode(decoded.data)).toEqual(request);
  });

  it.each([
    ['too short', 'doc_1'],
    ['too long', `document_${'a'.repeat(120)}`],
    ['outside the token alphabet', 'document 0123456789'],
    ['not a string', 123_456_789],
  ])('rejects a document identity %s', (_label, documentId) => {
    expect(workshopTavernConnectionRequestCodec.safeDecode({
      ...request,
      data: { ...request.data, documentId },
    }).success).toBe(false);
  });
});

describe('Workshop Tavern startup failure', () => {
  const failure = {
    schemaVersion: 1,
    data: {
      source: 'daoyuan-workshop-tavern-frame',
      type: 'startup-failed',
      reason: 'bridge-unavailable',
    },
  } as const;

  it.each(['bridge-unavailable', 'bridge-activation-failed'] as const)(
    'carries the %s reason outside discovery and the business protocols',
    (reason) => {
      const signal = { ...failure, data: { ...failure.data, reason } };
      expect(workshopTavernStartupFailureCodec.decode(signal).data.reason).toBe(reason);
      expect(workshopTavernConnectionRequestCodec.safeDecode(signal).success).toBe(false);
      expect(workshopTavernFrameMessageCodec.safeDecode(signal).success).toBe(false);
      expect(workshopTavernHostMessageCodec.safeDecode(signal).success).toBe(false);
    },
  );

  it.each([
    ['an unbounded reason', { reason: 'TypeError: Failed to fetch dynamically imported module' }],
    ['a foreign source', { source: 'daoyuan-workshop-tavern-host' }],
  ])('rejects %s', (_label, data) => {
    expect(workshopTavernStartupFailureCodec.safeDecode({
      ...failure,
      data: { ...failure.data, ...data },
    }).success).toBe(false);
  });
});
