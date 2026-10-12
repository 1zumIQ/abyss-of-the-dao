import { describe, expect, it } from 'vitest';

import {
  workshopDataInvalidations,
  workshopDataKeys,
} from './keys';

describe('Workshop SWR resource keys', () => {
  it('normalizes pagination into primitive identity segments', () => {
    const query = {
      schemaVersion: 1 as const,
      data: {
        packageType: 'mod' as const,
        cursor: {
          submittedAt: '2026-07-24T00:00:00.000Z',
          submissionId: '01984120-276b-7000-8000-000000000001',
        },
        limit: 30,
      },
    };

    expect(workshopDataKeys.reviewQueue(query)).toEqual([
      'workshop-data',
      'review',
      'queue',
      'mod',
      '2026-07-24T00:00:00.000Z',
      '01984120-276b-7000-8000-000000000001',
      30,
    ]);
  });

  it('pins findings and revision projections to their immutable identity', () => {
    expect(workshopDataKeys.validationFindings('draft', 'run', 100)).toEqual([
      'workshop-data',
      'authoring',
      'validation-findings',
      'draft',
      'run',
      100,
    ]);
    expect(workshopDataKeys.draftDiff('draft', 7)).toEqual([
      'workshop-data',
      'authoring',
      'draft-diff',
      'draft',
      7,
    ]);
    expect(workshopDataKeys.reviewSubmissionEntry('submission', 'entry'))
      .toEqual([
        'workshop-data',
        'review',
        'submission-entry',
        'submission',
        'entry',
      ]);
  });

  it('enumerates exact mutation invalidations without cache predicates', () => {
    expect(workshopDataInvalidations.authoringPackageChanged()).toEqual([
      workshopDataKeys.authoringDashboard(),
    ]);
    expect(workshopDataInvalidations.reviewDecisionChanged('submission')).toEqual([
      workshopDataKeys.reviewSubmission('submission'),
    ]);
    expect(workshopDataInvalidations.reviewPublicationRetried('publication'))
      .toEqual([
        workshopDataKeys.reviewPublication('publication'),
        ...(['all', 'dlc', 'mod'] as const).map((packageType) => (
          workshopDataKeys.reviewPublicationOperations({
            packageType,
            cursor: null,
            limit: 20,
          })
        )),
      ]);
    const publisherQueries = {
      punishments: { cursor: null, limit: 50 },
      releases: { cursor: null, limit: 50 },
      roles: { cursor: null, limit: 50 },
    };
    expect(workshopDataInvalidations.administrationPublisherChanged(
      'publisher',
      publisherQueries,
    )).toEqual([
      workshopDataKeys.administrationPublisherDetail(
        'publisher',
        publisherQueries,
      ),
    ]);
    const packagesQuery = {
      packageType: 'all',
      deletion: 'all',
      cursor: null,
      limit: 50,
    };
    expect(workshopDataInvalidations.administrationPackageChanged(packagesQuery))
      .toEqual([workshopDataKeys.administrationPackages(packagesQuery)]);
  });
});
