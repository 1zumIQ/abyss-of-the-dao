import { describe, expect, it } from 'vitest';

import { reviewDataInvalidations, reviewDataKeys } from './keys';

describe('Review SWR resource keys', () => {
  it('normalizes pagination into primitive identity segments', () => {
    const query = {
      schemaVersion: 1 as const,
      data: {
        packageType: 'mod' as const,
        lane: 'overdue' as const,
        cursor: {
          submittedAt: '2026-07-24T00:00:00.000Z',
          submissionId: '01984120-276b-7000-8000-000000000001',
        },
        limit: 30,
      },
    };

    expect(reviewDataKeys.queue(query)).toEqual([
      'workshop-data',
      'review',
      'queue',
      'mod',
      'overdue',
      '2026-07-24T00:00:00.000Z',
      '01984120-276b-7000-8000-000000000001',
      30,
    ]);
  });

  it('pins submission projections to their immutable identity', () => {
    expect(reviewDataKeys.submissionEntry('submission', 'entry'))
      .toEqual([
        'workshop-data',
        'review',
        'submission-entry',
        'submission',
        'entry',
      ]);
  });

  it('enumerates exact mutation invalidations without cache predicates', () => {
    expect(reviewDataInvalidations.decisionChanged('submission')).toEqual([
      reviewDataKeys.submission('submission'),
    ]);
    expect(reviewDataInvalidations.publicationRetried('publication'))
      .toEqual([
        reviewDataKeys.publication('publication'),
        ...(['all', 'mod', 'dlc'] as const).map((packageType) => (
          reviewDataKeys.publicationOperations({
            packageType,
            cursor: null,
            limit: 20,
          })
        )),
      ]);
  });

  it.each(['all', 'mod', 'dlc'] as const)(
    'names the %s first page as a page a publication retry reloads',
    (packageType) => {
      expect(reviewDataInvalidations.publicationRetryReloads({ packageType, cursor: null, limit: 20 }))
        .toBe(true);
      expect(reviewDataInvalidations.publicationRetryReloads({
        packageType,
        cursor: {
          updatedAt: '2026-08-20T01:00:00.000Z',
          releasePublicationId: '01890d57-02d8-7cc1-98a1-123456789001',
        },
        limit: 20,
      })).toBe(false);
      expect(reviewDataInvalidations.publicationRetryReloads({ packageType, cursor: null, limit: 30 }))
        .toBe(false);
    },
  );
});
