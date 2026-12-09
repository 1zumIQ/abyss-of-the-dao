import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { WORKSHOP_PACKAGE_TYPES } from '@daoyuan/content/workshop-identity';
import {
  MAX_REVIEW_QUEUE_PAGE_SIZE,
  listReviewDecisionsQuerySchemaV1,
  listReviewQueueQuerySchemaV1,
  reviewQueueLaneSchemaV1,
} from '@daoyuan/review/domain';
import { reviewDecisionsApiPath, reviewQueueApiPath } from '@daoyuan/review/ui/routes';

import { parseWorkshopReviewDecisionsQuery, parseWorkshopReviewQueueQuery } from './query';

const timestampArb = fc.date({
  min: new Date('1970-01-01T00:00:00.000Z'),
  max: new Date('2099-12-31T23:59:59.999Z'),
  noInvalidDate: true,
}).map((date) => date.toISOString());
const packageTypeArb = fc.constantFrom('all' as const, ...WORKSHOP_PACKAGE_TYPES);
const limitArb = fc.integer({ min: 1, max: MAX_REVIEW_QUEUE_PAGE_SIZE });

function apiRequest(path: string): Request {
  return new Request(`https://daoyuan.example${path}`);
}

describe('review desk list queries', () => {
  it('parses every queue page URL the desk builds back to the query it was built from', () => {
    fc.assert(
      fc.property(
        packageTypeArb,
        fc.constantFrom(...reviewQueueLaneSchemaV1.options),
        limitArb,
        fc.option(fc.record({ submittedAt: timestampArb, submissionId: fc.uuid({ version: 7 }) }), { nil: null }),
        (packageType, lane, limit, cursor) => {
          const query = listReviewQueueQuerySchemaV1.parse({
            schemaVersion: 1,
            data: { packageType, lane, limit, cursor },
          });

          expect(parseWorkshopReviewQueueQuery(apiRequest(reviewQueueApiPath(query)))).toEqual(query);
        },
      ),
      { numRuns: 200, seed: 20261215 },
    );
  });

  it('parses every Decided page URL the desk builds back to the query it was built from', () => {
    fc.assert(
      fc.property(
        packageTypeArb,
        limitArb,
        fc.option(fc.record({ decidedAt: timestampArb, decisionId: fc.uuid({ version: 7 }) }), { nil: null }),
        (packageType, limit, cursor) => {
          const query = listReviewDecisionsQuerySchemaV1.parse({
            schemaVersion: 1,
            data: { packageType, limit, cursor },
          });

          expect(parseWorkshopReviewDecisionsQuery(apiRequest(reviewDecisionsApiPath(query)))).toEqual(query);
        },
      ),
      { numRuns: 200, seed: 20261216 },
    );
  });
});
