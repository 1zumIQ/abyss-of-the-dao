import { describe, expect, it } from 'vitest';

import { encodeCanonicalCursor } from '@/app/workshop/api/_lib/canonical-cursor';
import {
  workshopPublicationOperationsCursorSchema,
} from '@daoyuan/publication/domain/browser-transport';

import { parseWorkshopPublicationOperationsQuery } from './query';

const cursor = {
  updatedAt: '2026-08-20T01:02:03.000Z',
  releasePublicationId: '01890d57-02d8-7cc1-98a1-123456789a01',
} as const;

describe('publication operations query', () => {
  it('round-trips a strict canonical cursor and bounded filter', () => {
    const encoded = encodeCanonicalCursor(cursor, workshopPublicationOperationsCursorSchema);
    const request = new Request(
      `https://daoyuan.example/workshop/api/review/publications?packageType=mod&limit=17&cursor=${encoded}`,
    );
    expect(parseWorkshopPublicationOperationsQuery(request)).toEqual({
      packageType: 'mod',
      cursor,
      limit: 17,
    });
  });

  it.each([
    '?unknown=true',
    '?limit=51',
    '?packageType=mod&packageType=dlc',
    '?cursor=not+base64url',
  ])('rejects non-contract query %s', (search) => {
    expect(parseWorkshopPublicationOperationsQuery(new Request(
      `https://daoyuan.example/workshop/api/review/publications${search}`,
    ))).toBeNull();
  });
});
