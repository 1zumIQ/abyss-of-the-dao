import { describe, expect, it } from 'vitest';

import { workshopTavernConnectionRequestCodec } from './discovery';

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
