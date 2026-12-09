import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { WORKSHOP_PACKAGE_TYPES } from '@daoyuan/content/workshop-identity';
import { workshopPublicationOperationsQuerySchema } from '@daoyuan/publication/domain/browser-transport';
import { reviewPublicationOperationsApiPath } from '@daoyuan/review/ui/routes';

import { parseWorkshopPublicationOperationsQuery } from './query';

describe('review desk publication task query', () => {
  it('parses every Publishing page URL the desk builds back to the query it was built from', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('all' as const, ...WORKSHOP_PACKAGE_TYPES),
        fc.integer({ min: 1, max: 50 }),
        fc.option(fc.record({
          updatedAt: fc.date({
            min: new Date('1970-01-01T00:00:00.000Z'),
            max: new Date('2099-12-31T23:59:59.999Z'),
            noInvalidDate: true,
          }).map((date) => date.toISOString()),
          releasePublicationId: fc.uuid({ version: 7 }),
        }), { nil: null }),
        (packageType, limit, cursor) => {
          const query = workshopPublicationOperationsQuerySchema.parse({ packageType, limit, cursor });

          expect(parseWorkshopPublicationOperationsQuery(
            new Request(`https://daoyuan.example${reviewPublicationOperationsApiPath(query)}`),
          )).toEqual(query);
        },
      ),
      { numRuns: 200, seed: 20261217 },
    );
  });
});
