import { describe, expect, it } from 'vitest';

import { encodeCanonicalCursor } from '@/app/workshop/api/_lib/canonical-cursor';
import { reviewQueueCursorSchemaV1 } from '@/modules/review/domain';

import { parseWorkshopReviewQueueQuery } from './query';

const submissionId = '01890d57-02d8-7cc1-98a1-123456789a01';
const cursor = {
  submittedAt: '2026-07-19T00:00:00.000Z',
  submissionId,
};

function queueRequest(query = ''): Request {
  return new Request(`https://daoyuan.example/workshop/api/review/submissions${query}`);
}

describe('Workshop review queue query', () => {
  it('projects strict URL parameters into the V1 query envelope', () => {
    expect(parseWorkshopReviewQueueQuery(queueRequest())).toEqual({
      schemaVersion: 1,
      data: { packageType: 'all', cursor: null, limit: 30 },
    });

    const encodedCursor = encodeCanonicalCursor(cursor, reviewQueueCursorSchemaV1);
    expect(parseWorkshopReviewQueueQuery(queueRequest(
      `?schemaVersion=1&packageType=mod&limit=100&cursor=${encodedCursor}`,
    ))).toEqual({
      schemaVersion: 1,
      data: { packageType: 'mod', cursor, limit: 100 },
    });
  });

  it.each([
    '?unknown=value',
    '?packageType=mod&packageType=dlc',
    '?schemaVersion=2',
    '?packageType=MOD',
    '?limit=0',
    '?limit=01',
    '?limit=101',
    '?cursor=',
    '?cursor=not+base64url',
  ])('rejects a non-canonical or unknown query: %s', (query) => {
    expect(parseWorkshopReviewQueueQuery(queueRequest(query))).toBeNull();
  });

  it('rejects a base64url cursor with non-canonical JSON or unknown fields', () => {
    const nonCanonical = Buffer.from(
      JSON.stringify({ submittedAt: cursor.submittedAt, submissionId }),
      'utf8',
    ).toString('base64url');
    const unknownField = Buffer.from(JSON.stringify({ ...cursor, internal: true }), 'utf8')
      .toString('base64url');

    expect(parseWorkshopReviewQueueQuery(
      queueRequest(`?cursor=${nonCanonical}`),
    )).toBeNull();
    expect(parseWorkshopReviewQueueQuery(
      queueRequest(`?cursor=${unknownField}`),
    )).toBeNull();
  });
});
