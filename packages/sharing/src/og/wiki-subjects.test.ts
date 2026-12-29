import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';
import { wikiEntryCardCodec } from './wiki-subjects';

const card = {
  id: 'workshop:0198c0de-0000-7000-8000-000000000001',
  kind: 'lore', title: 'Lake', summary: 'Frozen lake', category: 'Place', images: [],
} as const;

describe('Wiki entry card RPC', () => {
  it('accepts both a compact card and the full entry from an older Wiki', () => {
    const document = '{"schemaVersion":1,"data":{"id":"workshop:0198c0de-0000-7000-8000-000000000001","kind":"lore","title":"Lake","summary":"Frozen lake","category":"Place","images":[],"aliases":[],"keywords":[],"body":"A lake in winter.","sources":[{"kind":"workshop","releaseId":"0198c0de-0000-7000-8000-0000000000aa","entryId":"0198c0de-0000-7000-8000-000000000001","version":"1.2.0"}]}}';
    const compact = wikiEntryCardCodec.encode({ ...card, images: [] });
    expect(wikiEntryCardCodec.decode(compact).data).toEqual(card);
    expect(decodeFrozenBytes(wikiEntryCardCodec, document)).toEqual(compact);
  });

  it.each([
    { schemaVersion: 0, data: card },
    { schemaVersion: 2, data: card },
    { schemaVersion: 1, data: { ...card, title: '' } },
    { schemaVersion: 1, data: { ...card, kind: 'character' } },
    { schemaVersion: 1, data: { ...card, images: [{ og: { url: 'broken' } }] } },
  ])('rejects an incompatible or incomplete card %#', (wire) => {
    expect(wikiEntryCardCodec.safeDecode(wire).success).toBe(false);
  });
});
